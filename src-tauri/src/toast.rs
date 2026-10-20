//! The small corner notice shown while OCR7 runs hidden in the tray, rendered by toast.html like in
//! the Electron build. It only ever carries a fixed kind and a number (see shared/toast.ts), never
//! recognized text, and it never takes focus or mouse input.
use std::sync::Mutex;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::webview::WebviewBuilder;
use tauri::window::WindowBuilder;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewUrl};

use crate::native;

const LABEL: &str = "toast";
const WIDTH: f64 = 290.0;
const HEIGHT: f64 = 36.0;
const MARGIN: f64 = 16.0;
const VISIBLE: Duration = Duration::from_millis(2200);
/// A pending notice that never gets an answer still goes away.
const PENDING_LIMIT: Duration = Duration::from_secs(5 * 60);

#[derive(Clone, Copy, PartialEq)]
pub enum ToastKind {
    Selecting,
    Working,
    Copied,
    Empty,
    OcrFailed,
    CaptureFailed,
    Permission,
}

impl ToastKind {
    fn name(self) -> &'static str {
        match self {
            Self::Selecting => "selecting",
            Self::Working => "working",
            Self::Copied => "copied",
            Self::Empty => "empty",
            Self::OcrFailed => "ocr-failed",
            Self::CaptureFailed => "capture-failed",
            Self::Permission => "permission",
        }
    }

    /// Kinds that stay on screen until the next update instead of fading out by themselves.
    fn is_pending(self) -> bool {
        matches!(self, Self::Selecting | Self::Working)
    }
}

#[derive(Default)]
pub struct Toaster {
    state: Mutex<ToastState>,
}

#[derive(Default)]
struct ToastState {
    kind: Option<ToastKind>,
    /// Bumped by every show and close, so a timer only closes the notice it was armed for.
    generation: u64,
}

fn payload(kind: ToastKind, count: Option<usize>, percent: Option<u8>) -> Value {
    match kind {
        ToastKind::Copied => json!({ "kind": kind.name(), "count": count.unwrap_or(0) }),
        ToastKind::Working => json!({ "kind": kind.name(), "percent": percent.unwrap_or(0).min(100) }),
        _ => json!({ "kind": kind.name() }),
    }
}

fn query(payload: &Value) -> String {
    let mut query = format!("kind={}", payload["kind"].as_str().unwrap_or_default());
    for key in ["count", "percent"] {
        if let Some(number) = payload[key].as_u64() {
            query.push_str(&format!("&{key}={number}"));
        }
    }
    query
}

fn apply(app: &AppHandle, payload: &Value) {
    if let Some(webview) = app.get_webview(LABEL) {
        let _ = webview.eval(format!("window.__setToast && window.__setToast({payload})"));
    }
}

fn open(app: &AppHandle, payload: &Value) -> tauri::Result<()> {
    let window = WindowBuilder::new(app, LABEL)
        .title("OCR7")
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focused(false)
        .visible(false)
        .inner_size(WIDTH, HEIGHT)
        .build()?;
    let handle = window.clone();
    window.run_on_main_thread(move || native::prepare_toast(&handle, WIDTH, HEIGHT, MARGIN))?;
    // The page shows the notice from its query string, as in the Electron build.
    let script = format!(
        "if (!location.search) history.replaceState(null, '', location.pathname + '?{}')",
        query(payload)
    );
    let webview = WebviewBuilder::new(LABEL, WebviewUrl::App("toast.html".into()))
        .initialization_script(&script)
        .transparent(true)
        .auto_resize();
    window.add_child(webview, LogicalPosition::new(0.0, 0.0), LogicalSize::new(WIDTH, HEIGHT))?;
    Ok(())
}

fn close_if_current(app: &AppHandle, generation: Option<u64>) {
    let toaster = app.state::<Toaster>();
    let mut state = toaster.state.lock().unwrap();
    if generation.is_some_and(|generation| generation != state.generation) {
        return;
    }
    state.kind = None;
    state.generation += 1;
    if let Some(window) = app.get_window(LABEL) {
        let _ = window.destroy();
    }
}

/// Shows a notice, reusing the window that is already open so the corner does not flicker.
pub fn show(app: &AppHandle, kind: ToastKind, count: Option<usize>) {
    let payload = payload(kind, count, None);
    let generation = {
        let toaster = app.state::<Toaster>();
        let mut state = toaster.state.lock().unwrap();
        state.kind = Some(kind);
        state.generation += 1;
        state.generation
    };
    if let Some(window) = app.get_window(LABEL) {
        apply(app, &payload);
        let handle = window.clone();
        let _ = window.run_on_main_thread(move || native::show_toast(&handle));
    } else if let Err(error) = open(app, &payload) {
        eprintln!("[Tauri] notice could not be shown: {error}");
    }

    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(if kind.is_pending() { PENDING_LIMIT } else { VISIBLE });
        close_if_current(&app, Some(generation));
    });
}

/// Moves the bar of a "working" notice; ignored when the notice is something else.
pub fn progress(app: &AppHandle, percent: u8) {
    let working = app.state::<Toaster>().state.lock().unwrap().kind == Some(ToastKind::Working);
    if working {
        apply(app, &payload(ToastKind::Working, None, Some(percent)));
    }
}

/// Hides the notice while the screen is read, so it is not part of the picture; the next show brings it back.
pub fn conceal(app: &AppHandle) {
    if let Some(window) = app.get_window(LABEL) {
        let _ = window.hide();
    }
}

/// Closes a notice that is still waiting for an outcome; finished notices fade out by themselves.
pub fn dismiss_pending(app: &AppHandle) {
    let pending = app.state::<Toaster>().state.lock().unwrap().kind.is_some_and(ToastKind::is_pending);
    if pending {
        close_if_current(app, None);
    }
}
