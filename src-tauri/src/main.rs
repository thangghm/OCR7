//! OCR7 on Tauri: a tray app that lets the user select a screen region, captures it and hands the
//! image to the React UI, which reads the text through the operating system's OCR.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod hotkey;
mod native;
mod toast;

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
use tauri::webview::WebviewBuilder;
use tauri::window::WindowBuilder;
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindow, Window, WindowEvent,
};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::ShortcutState;

use hotkey::{HotkeyStatus, Hotkeys};
use toast::{ToastKind, Toaster};

const STORE_NAMES: [&str; 2] = ["settings", "history"];
/// Height of the app header (.header in Header.css); the traffic lights sit in its middle.
const HEADER_HEIGHT: f64 = 40.0;
/// The same distance from the left edge as from the top and bottom of the header.
const TRAFFIC_LIGHT_INSET: f64 = 13.0;

struct CaptureSession {
    id: String,
    /// False when the capture started while OCR7 was hidden in the tray.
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

#[derive(Serialize)]
struct AutoCopyResult {
    copied: bool,
    length: usize,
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

/// The window shows capture problems when it was open; a hidden OCR7 uses a corner notice instead.
fn report_capture_problem(app: &AppHandle, restore_main_window: bool, message: &str, kind: ToastKind) {
    if restore_main_window {
        show_main_window(app);
        let _ = app.emit_to("main", "capture:error", message);
    } else {
        toast::show(app, kind, None);
    }
}

fn start_capture(app: &AppHandle) {
    let restore_main_window = is_main_window_visible(app);
    if !native::screen_capture_allowed() {
        native::request_screen_capture();
        report_capture_problem(
            app,
            restore_main_window,
            "Allow OCR7 in System Settings → Privacy & Security → Screen Recording, then reopen OCR7",
            ToastKind::Permission,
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
    // A hidden OCR7 answers right away: the notice stays through selecting, grabbing and reading.
    if !restore_main_window {
        toast::show(app, ToastKind::Selecting, None);
    }
    if let Some(window) = main_window(app) {
        let _ = window.hide();
    }

    for (index, display) in native::displays(app).into_iter().enumerate() {
        if let Err(error) = create_overlay(app, &session_id, index, &display) {
            eprintln!("[Tauri] overlay could not be created: {error}");
            close_overlays(app);
            *state.session.lock().unwrap() = None;
            report_capture_problem(
                app,
                restore_main_window,
                &format!("Screen capture could not be started ({error})"),
                ToastKind::CaptureFailed,
            );
            return;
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

    // The overlay page reads its session and display from the query string, as in the Electron build.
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
    toast::dismiss_pending(&app);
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
    let Some(session) = session else { return Ok(()) };
    let started = std::time::Instant::now();
    // The notice would otherwise sit in the corner of the picture.
    if !session.restore_main_window {
        toast::conceal(&app);
    }
    close_overlays(&app);
    // Gives the window server time to remove the overlays before the screen is read.
    std::thread::sleep(Duration::from_millis(150));

    let display_id: u32 = selection.display_id.parse().map_err(|_| "display id is invalid".to_string())?;
    let png = tauri::async_runtime::spawn_blocking(move || {
        native::capture_region(display_id, selection.x, selection.y, selection.width, selection.height)
    })
    .await
    .ok()
    .flatten();
    let Some(png) = png else {
        report_capture_problem(&app, session.restore_main_window, "Screen capture failed", ToastKind::CaptureFailed);
        return Ok(());
    };

    // The window comes back if it was open, and also while automatic copy is off: a hidden OCR7
    // would otherwise recognize the text where nobody can see it.
    let auto_copy = read_store(&app, "settings").get("autoCopy").and_then(Value::as_bool).unwrap_or(false);
    if session.restore_main_window || !auto_copy {
        show_main_window(&app);
        toast::dismiss_pending(&app);
    } else if !is_main_window_visible(&app) {
        toast::show(&app, ToastKind::Working, None);
    }
    let data_url = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(&png));
    let _ = app.emit_to("main", "capture:complete", data_url);
    println!("[Tauri] capture finished in {} ms ({} bytes)", started.elapsed().as_millis(), png.len());
    Ok(())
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

/// Returns the stored JSON, or null; the UI normalizes it with the same code as the Electron build.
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
fn store_write(app: AppHandle, name: String, value: Value) -> Result<(), String> {
    write_store(&app, &name, &value)
}

/// Copies recognized text; while OCR7 is hidden the corner notice is the only sign that it worked.
#[tauri::command]
async fn clipboard_auto_copy(app: AppHandle, text: String) -> Result<AutoCopyResult, String> {
    let hidden = !is_main_window_visible(&app);
    if text.trim().is_empty() {
        if hidden {
            toast::show(&app, ToastKind::Empty, None);
        }
        return Ok(AutoCopyResult { copied: false, length: 0 });
    }
    app.clipboard().write_text(text.clone()).map_err(|error| error.to_string())?;
    // The UI counts UTF-16 units, like JavaScript string lengths.
    let length = text.encode_utf16().count();
    if hidden {
        toast::show(&app, ToastKind::Copied, Some(length));
    }
    Ok(AutoCopyResult { copied: true, length })
}

#[tauri::command]
async fn notify_progress(app: AppHandle, percent: f64) {
    toast::progress(&app, percent.clamp(0.0, 100.0).round() as u8);
}

#[tauri::command]
async fn notify_ocr_failed(app: AppHandle) {
    if !is_main_window_visible(&app) {
        toast::show(&app, ToastKind::OcrFailed, None);
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PlatformInfo {
    /// Node-style name, as the UI expects from the Electron build: darwin, win32 or linux.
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
    let icon = Image::from_bytes(include_bytes!("../../imgs/icon.ico"))?;
    TrayIconBuilder::with_id("main")
        .icon(icon)
        .icon_as_template(cfg!(target_os = "macos"))
        .tooltip("OCR7")
        .menu(&menu)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main_window(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .manage(CaptureState::default())
        .manage(Hotkeys::default())
        .manage(Toaster::default())
        .plugin(tauri_plugin_clipboard_manager::init())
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
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the main window hides OCR7 in the tray, as in the Electron build.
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
            clipboard_auto_copy,
            notify_progress,
            notify_ocr_failed,
            hotkey_status,
            hotkey_set,
            hotkey_set_suspended,
            window_minimize,
            window_hide,
            window_toggle_size,
        ])
        .run(tauri::generate_context!())
        .expect("error while running OCR7");
}
