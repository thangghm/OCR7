//! Starting OCR7 when the user signs in. The system starts it with `--autostarted`, and then the
//! window stays hidden in the tray, where the capture shortcut already works.
use tauri::{AppHandle, WebviewWindow};
use tauri_plugin_autostart::ManagerExt;

use crate::models::require_main;

/// The argument the system adds when it starts OCR7 at sign-in.
pub const AUTOSTART_ARG: &str = "--autostarted";
/// The sign-in entry's name. On Windows the Electron build named its entry after its app user model ID,
/// so using the same name replaces that entry instead of starting both apps at sign-in.
pub const ENTRY_NAME: &str = "com.ocr7.app";
const FAILED: &str = "Could not change the start-with-system setting";

pub fn started_by_system() -> bool {
    std::env::args().any(|argument| argument == AUTOSTART_ARG)
}

/// Makes the system's sign-in list match `enabled`. It is only touched when it differs, because
/// macOS can refuse the request for an unsigned app.
pub fn apply(app: &AppHandle, enabled: bool) -> Result<(), String> {
    // A development run would put the debug executable in the user's sign-in list.
    if cfg!(debug_assertions) {
        eprintln!("[Autostart] apply: skipped in development");
        return Ok(());
    }
    let launcher = app.autolaunch();
    if launcher.is_enabled().map_err(|_| FAILED.to_string())? == enabled {
        return Ok(());
    }
    let changed = if enabled { launcher.enable() } else { launcher.disable() };
    changed.map_err(|_| FAILED.to_string())?;
    eprintln!("[Autostart] apply: {}", if enabled { "enabled" } else { "disabled" });
    Ok(())
}

#[tauri::command]
pub async fn autostart_apply(window: WebviewWindow, app: AppHandle, enabled: bool) -> Result<(), String> {
    require_main(&window)?;
    apply(&app, enabled)
}
