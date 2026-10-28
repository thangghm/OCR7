//! OCR7 on Tauri: a tray app that lets the user select a screen region, captures it and hands the
//! image to the React UI, which reads the text through the operating system's OCR.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod api;
mod autostart;
mod credentials;
mod extraction;
mod hotkey;
mod models;
mod native;
#[cfg(windows)]
mod overlay_win;
mod store_check;
#[cfg(test)]
mod store_check_tests;
mod translate;

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
#[cfg(not(target_os = "macos"))]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};
use tauri::webview::WebviewBuilder;
use tauri::window::WindowBuilder;
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindow, Window, WindowEvent,
};
use tauri_plugin_global_shortcut::ShortcutState;

use hotkey::{HotkeyStatus, Hotkeys};

const STORE_NAMES: [&str; 2] = ["settings", "history"];
/// Height of the app header (.header in Header.css); the traffic lights sit in its middle.
const HEADER_HEIGHT: f64 = 40.0;
/// The same distance from the left edge as from the top and bottom of the header.
const TRAFFIC_LIGHT_INSET: f64 = 13.0;

struct CaptureSession {
    id: String,
    /// False when the capture started while OCR7 was hidden in the tray: cancelling keeps it hidden.
    restore_main_window: bool,
}

#[derive(Default)]
struct CaptureState {
    session: Mutex<Option<CaptureSession>>,
    counter: Mutex<u64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CaptureSelection {
    session_id: String,
    display_id: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[derive(Serialize, Deserialize)]
struct OcrResult {
    text: String,
    confidence: f64,
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = main_window(app) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn close_overlays(app: &AppHandle) {
    for (label, window) in app.windows() {
        if label.starts_with("overlay-") {
            let _ = window.destroy();
        }
    }
}

fn is_main_window_visible(app: &AppHandle) -> bool {
    main_window(app).is_some_and(|window| {
        window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false)
    })
}

/// Capture problems are always reported in the window.
fn report_capture_problem(app: &AppHandle, message: &str) {
    show_main_window(app);
    let _ = app.emit_to("main", "capture:error", message);
}

fn start_capture(app: &AppHandle) {
    let restore_main_window = is_main_window_visible(app);
    if !native::screen_capture_allowed() {
        native::request_screen_capture();
        report_capture_problem(
            app,
            "Allow OCR7 in System Settings → Privacy & Security → Screen Recording, then reopen OCR7",
        );
        return;
    }

    let state = app.state::<CaptureState>();
    let session_id = {
        let mut counter = state.counter.lock().unwrap();
        *counter += 1;
        format!("capture_{}", *counter)
    };
    *state.session.lock().unwrap() = Some(CaptureSession { id: session_id.clone(), restore_main_window });

    close_overlays(app);
    #[cfg(windows)]
    overlay_win::close();
    if let Some(window) = main_window(app) {
        let _ = window.hide();
    }

    // Windows: native layered windows, so video behind the overlay stays visible. The web view
    // overlay below stays as the fallback if they cannot be created.
    #[cfg(windows)]
    if start_native_overlay(app, &session_id) {
        return;
    }

    for (index, display) in native::displays(app).into_iter().enumerate() {
        if let Err(error) = create_overlay(app, &session_id, index, &display) {
            eprintln!("[Tauri] overlay could not be created: {error}");
            close_overlays(app);
            *state.session.lock().unwrap() = None;
            report_capture_problem(app, &format!("Screen capture could not be started ({error})"));
            return;
        }
    }
}

#[cfg(windows)]
fn start_native_overlay(app: &AppHandle, session_id: &str) -> bool {
    let Some(window) = main_window(app) else { return false };
    let Ok(monitors) = window.available_monitors() else { return false };
    let monitors: Vec<overlay_win::Monitor> = monitors
        .iter()
        .map(|monitor| overlay_win::Monitor {
            left: monitor.position().x,
            top: monitor.position().y,
            width: monitor.size().width as i32,
            height: monitor.size().height as i32,
            scale: monitor.scale_factor(),
        })
        .collect();
    let (handle, session_id) = (app.clone(), session_id.to_string());
    match overlay_win::start(monitors, move |outcome| finish_native_capture(&handle, &session_id, outcome)) {
        Ok(()) => true,
        Err(error) => {
            eprintln!("[Tauri] native overlay could not be created: {error}");
            false
        }
    }
}

/// Runs on the overlay thread once its windows are gone, so the screen can be read right away.
#[cfg(windows)]
fn finish_native_capture(app: &AppHandle, session_id: &str, outcome: overlay_win::Outcome) {
    let session = {
        let state = app.state::<CaptureState>();
        let mut current = state.session.lock().unwrap();
        match current.as_ref() {
            Some(session) if session.id == session_id => current.take(),
            _ => None,
        }
    };
    // None: a newer capture replaced this one.
    let Some(session) = session else { return };
    match outcome {
        overlay_win::Outcome::Cancelled => {
            if session.restore_main_window {
                show_main_window(app);
            }
        }
        overlay_win::Outcome::Region { left, top, width, height } => {
            let started = std::time::Instant::now();
            deliver_capture(app, started, native::capture_physical(left, top, width, height));
        }
    }
}

/// One selection overlay per display. The window becomes a panel before its web view is attached:
/// WebKit observes the window it lives in, and changing the window's class afterwards breaks that.
fn create_overlay(app: &AppHandle, session_id: &str, index: usize, display: &native::Display) -> tauri::Result<()> {
    let label = format!("overlay-{session_id}-{index}");
    let window: Window = WindowBuilder::new(app, &label)
        .title("OCR7 Capture")
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focused(false)
        .visible(false)
        .position(display.x, display.y)
        .inner_size(display.width, display.height)
        .build()?;

    let display_id = display.id;
    let handle = window.clone();
    window.run_on_main_thread(move || native::prepare_overlay(&handle, display_id))?;

    // The overlay page reads its session and display from the query string.
    let script = format!(
        "if (!location.search) history.replaceState(null, '', location.pathname + '?sessionId={session_id}&displayId={display_id}')"
    );
    let webview = WebviewBuilder::new(&label, WebviewUrl::App("overlay.html".into()))
        .initialization_script(&script)
        .transparent(true)
        // The first click starts the selection instead of only focusing the panel.
        .accept_first_mouse(true)
        .auto_resize();
    window.add_child(webview, LogicalPosition::new(0.0, 0.0), LogicalSize::new(display.width, display.height))?;
    let handle = window.clone();
    window.run_on_main_thread(move || native::focus_overlay_under_pointer(&handle))?;
    Ok(())
}

// Overlay creation waits for the main thread, so it runs from a worker thread, never on the main thread.
#[tauri::command]
async fn capture_start(app: AppHandle) {
    start_capture(&app);
}

#[tauri::command]
async fn capture_cancel(app: AppHandle, session_id: String) {
    let state = app.state::<CaptureState>();
    let session = {
        let mut current = state.session.lock().unwrap();
        match current.as_ref() {
            Some(session) if session.id == session_id => current.take(),
            _ => None,
        }
    };
    let Some(session) = session else { return };
    close_overlays(&app);
    if session.restore_main_window {
        show_main_window(&app);
    }
}

#[tauri::command]
async fn capture_region(app: AppHandle, selection: CaptureSelection) -> Result<(), String> {
    let session = {
        let state = app.state::<CaptureState>();
        let mut current = state.session.lock().unwrap();
        match current.as_ref() {
            Some(session) if session.id == selection.session_id => current.take(),
            _ => None,
        }
    };
    if session.is_none() {
        return Ok(());
    }
    let started = std::time::Instant::now();
    close_overlays(&app);
    // Gives the window server time to remove the overlays before the screen is read.
    std::thread::sleep(Duration::from_millis(150));

    let display_id: u32 = selection.display_id.parse().map_err(|_| "display id is invalid".to_string())?;
    let capture_app = app.clone();
    let png = tauri::async_runtime::spawn_blocking(move || {
        native::capture_region(&capture_app, display_id, selection.x, selection.y, selection.width, selection.height)
    })
    .await
    .ok()
    .flatten();
    deliver_capture(&app, started, png);
    Ok(())
}

/// Hands a captured image to the UI, or reports that the capture failed.
fn deliver_capture(app: &AppHandle, started: std::time::Instant, png: Option<Vec<u8>>) {
    let Some(png) = png else {
        report_capture_problem(app, "Screen capture failed");
        return;
    };

    // The window always comes back, whether OCR7 was hidden or open, so the text can be read and edited.
    show_main_window(app);
    let data_url = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(&png));
    let _ = app.emit_to("main", "capture:complete", data_url);
    println!("[Tauri] capture finished in {} ms ({} bytes)", started.elapsed().as_millis(), png.len());
}

/// Maps the Tesseract language string the UI uses ("vie+eng") to Vision identifiers.
fn vision_languages(language: &str) -> String {
    let mut codes: Vec<&str> = language
        .split('+')
        .filter_map(|code| match code {
            "eng" => Some("en-US"),
            "vie" => Some("vi-VT"),
            "chi_sim" => Some("zh-Hans"),
            "chi_tra" => Some("zh-Hant"),
            "jpn" => Some("ja-JP"),
            "kor" => Some("ko-KR"),
            "rus" => Some("ru-RU"),
            "deu" => Some("de-DE"),
            "fra" => Some("fr-FR"),
            "spa" => Some("es-ES"),
            "por" => Some("pt-BR"),
            "ita" => Some("it-IT"),
            "tha" => Some("th-TH"),
            _ => None,
        })
        .collect();
    if codes.is_empty() {
        codes.push("en-US");
    }
    codes.join(",")
}

#[tauri::command]
async fn ocr_recognize(image_data: String, language: String) -> Result<OcrResult, String> {
    let encoded = image_data.split_once(',').map(|(_, data)| data).unwrap_or(&image_data);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .map_err(|_| "The image could not be read".to_string())?;
    let languages = vision_languages(&language);
    let started = std::time::Instant::now();
    let json = tauri::async_runtime::spawn_blocking(move || native::recognize(&bytes, &languages))
        .await
        .ok()
        .flatten()
        .ok_or_else(|| "OCR failed".to_string())?;
    let result: OcrResult = serde_json::from_slice(&json).map_err(|_| "OCR failed".to_string())?;
    println!("[Tauri] OCR finished in {} ms", started.elapsed().as_millis());
    Ok(result)
}

fn store_path(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    if !STORE_NAMES.contains(&name) {
        return Err("Unknown store".into());
    }
    let dir = app.path().app_data_dir().map_err(|error| error.to_string())?;
    Ok(dir.join(format!("{name}.json")))
}

pub(crate) fn read_store(app: &AppHandle, name: &str) -> Value {
    store_path(app, name)
        .ok()
        .and_then(|path| fs::read(path).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or(Value::Null)
}

/// Returns the stored JSON, or null; the UI normalizes it with the code in `shared/`.
#[tauri::command]
fn store_read(app: AppHandle, name: String) -> Result<Value, String> {
    store_path(&app, &name)?;
    Ok(read_store(&app, &name))
}

pub(crate) fn write_store(app: &AppHandle, name: &str, value: &Value) -> Result<(), String> {
    let path = store_path(app, name)?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    }
    let bytes = serde_json::to_vec_pretty(value).map_err(|error| error.to_string())?;
    fs::write(path, bytes).map_err(|error| error.to_string())
}

#[tauri::command]
fn store_write(window: WebviewWindow, app: AppHandle, name: String, value: Value) -> Result<(), String> {
    models::require_main(&window)?;
    store_check::validate(&name, &value)?;
    write_store(&app, &name, &value)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PlatformInfo {
    /// Node-style name, as the UI expects: darwin, win32 or linux.
    platform: &'static str,
    native_ocr: bool,
}

#[tauri::command]
fn platform_info() -> PlatformInfo {
    let platform = match std::env::consts::OS {
        "macos" => "darwin",
        "windows" => "win32",
        other => other,
    };
    PlatformInfo { platform, native_ocr: native::HAS_NATIVE_OCR }
}

#[tauri::command]
fn hotkey_status(app: AppHandle) -> HotkeyStatus {
    hotkey::status(&app)
}

#[tauri::command]
async fn hotkey_set(app: AppHandle, accelerator: String) -> Result<HotkeyStatus, String> {
    hotkey::set(&app, &accelerator)
}

#[tauri::command]
async fn hotkey_set_suspended(app: AppHandle, suspended: bool) {
    hotkey::set_suspended(&app, suspended);
}

#[tauri::command]
fn window_minimize(app: AppHandle) {
    if let Some(window) = main_window(&app) {
        let _ = window.minimize();
    }
}

#[tauri::command]
fn window_hide(app: AppHandle) {
    if let Some(window) = main_window(&app) {
        let _ = window.hide();
    }
}

#[tauri::command]
fn window_toggle_size(app: AppHandle) {
    let Some(window) = main_window(&app) else { return };
    let scale = window.scale_factor().unwrap_or(1.0);
    let height = window.inner_size().map(|size| size.height as f64 / scale).unwrap_or(280.0);
    let _ = window.set_size(LogicalSize::new(450.0, if height <= 300.0 { 500.0 } else { 280.0 }));
}

fn create_tray(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Show OCR7", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &separator, &quit])?;
    // macOS tints the template image to match the menu bar; Windows shows the app icon.
    #[cfg(target_os = "macos")]
    let icon = Image::from_bytes(include_bytes!("../../imgs/trayTemplate@2x.png"))?;
    #[cfg(not(target_os = "macos"))]
    let icon = Image::from_bytes(include_bytes!("../../imgs/tray-windows.png"))?;
    let builder = TrayIconBuilder::with_id("main")
        .icon(icon)
        .icon_as_template(cfg!(target_os = "macos"))
        .tooltip("OCR7")
        .menu(&menu)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main_window(app),
            "quit" => app.exit(0),
            _ => {}
        });
    // On Windows a click shows or hides the window and the menu opens with
    // the right button. On macOS a click on a menu bar item always opens its menu.
    #[cfg(not(target_os = "macos"))]
    let builder = builder.show_menu_on_left_click(false).on_tray_icon_event(|tray, event| {
        if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
            let app = tray.app_handle();
            if is_main_window_visible(app) {
                if let Some(window) = main_window(app) {
                    let _ = window.hide();
                }
            } else {
                show_main_window(app);
            }
        }
    });
    builder.build(app)?;
    Ok(())
}

fn main() {
    let context = tauri::generate_context!();
    tauri::Builder::default()
        // Registered first: a second launch shows the running window and exits.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main_window(app)))
        .manage(CaptureState::default())
        .manage(Hotkeys::default())
        .manage(models::Models::default())
        .manage(api::ApiJobs::default())
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .app_name(context.config().identifier.clone())
                .arg(autostart::AUTOSTART_ARG)
                .build(),
        )
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        let app = app.clone();
                        tauri::async_runtime::spawn(async move { start_capture(&app) });
                    }
                })
                .build(),
        )
        .setup(|app| {
            let window = main_window(app.handle()).expect("the main window is configured");
            native::center_traffic_lights(&window, HEADER_HEIGHT, TRAFFIC_LIGHT_INSET);
            create_tray(app.handle())?;
            hotkey::init(app.handle());
            // The sign-in list follows the saved setting. A start by the system stays in the tray.
            let enabled = read_store(app.handle(), "settings").get("startWithSystem").and_then(Value::as_bool).unwrap_or(false);
            let _ = autostart::apply(app.handle(), enabled);
            if !autostart::started_by_system() {
                let _ = window.show();
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the main window hides OCR7 in the tray.
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            platform_info,
            capture_start,
            capture_cancel,
            capture_region,
            ocr_recognize,
            store_read,
            store_write,
            autostart::autostart_apply,
            models::models_list,
            models::models_get,
            models::models_add,
            models::models_update,
            models::models_delete,
            api::api_call,
            api::api_test,
            api::api_cancel,
            translate::translate_call,
            translate::translate_cancel,
            hotkey_status,
            hotkey_set,
            hotkey_set_suspended,
            window_minimize,
            window_hide,
            window_toggle_size,
        ])
        .run(context)
        .expect("error while running OCR7");
}
