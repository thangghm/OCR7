//! The global capture shortcut, with the same rules as the Electron build's HotkeyManager: the saved
//! shortcut stays the desired one even when another app owns it, a rejected change restores the
//! previous shortcut, and recording a new combination pauses delivery for at most 30 seconds.
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::GlobalShortcutExt;

pub const DEFAULT_HOTKEY: &str = "CommandOrControl+Alt+Shift+C";
const SUSPEND_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Default)]
pub struct Hotkeys {
    state: Mutex<HotkeyState>,
}

#[derive(Default)]
struct HotkeyState {
    /// The shortcut the user chose; empty when turned off.
    desired: String,
    /// Whether the operating system currently delivers it to OCR7.
    active: bool,
    suspended: bool,
    suspend_generation: u64,
}

#[derive(Serialize)]
pub struct HotkeyStatus {
    accelerator: String,
    registered: bool,
}

fn status_of(state: &HotkeyState) -> HotkeyStatus {
    HotkeyStatus { accelerator: state.desired.clone(), registered: state.active }
}

fn try_register(app: &AppHandle, accelerator: &str) -> bool {
    app.global_shortcut().register(accelerator).is_ok()
}

fn unregister(app: &AppHandle, accelerator: &str) {
    let _ = app.global_shortcut().unregister(accelerator);
}

/// The shortcut is saved only after the operating system accepted it.
fn save(app: &AppHandle, accelerator: &str) {
    let mut settings = match crate::read_store(app, "settings") {
        Value::Object(map) => map,
        _ => Default::default(),
    };
    settings.insert("captureHotkey".into(), Value::String(accelerator.into()));
    let _ = crate::write_store(app, "settings", &Value::Object(settings));
}

/// Registers the saved shortcut at startup; a store without one gets the default.
pub fn init(app: &AppHandle) {
    let saved = match crate::read_store(app, "settings").get("captureHotkey") {
        Some(Value::String(accelerator)) => accelerator.clone(),
        _ => DEFAULT_HOTKEY.to_string(),
    };
    let hotkeys = app.state::<Hotkeys>();
    let mut state = hotkeys.state.lock().unwrap();
    state.active = !saved.is_empty() && try_register(app, &saved);
    state.desired = saved;
}

pub fn status(app: &AppHandle) -> HotkeyStatus {
    status_of(&app.state::<Hotkeys>().state.lock().unwrap())
}

/// Replaces the shortcut. `accelerator` was already checked by the UI with the shared hotkey rules.
pub fn set(app: &AppHandle, accelerator: &str) -> Result<HotkeyStatus, String> {
    let hotkeys = app.state::<Hotkeys>();
    let mut state = hotkeys.state.lock().unwrap();
    state.suspended = false;
    state.suspend_generation += 1;
    let previous = state.desired.clone();
    if state.active && !previous.is_empty() {
        unregister(app, &previous);
    }
    state.active = false;

    if accelerator.is_empty() {
        state.desired.clear();
        save(app, "");
        return Ok(status_of(&state));
    }
    if try_register(app, accelerator) {
        state.desired = accelerator.to_string();
        state.active = true;
        save(app, accelerator);
        return Ok(status_of(&state));
    }
    if !previous.is_empty() {
        state.active = try_register(app, &previous);
    }
    Err("Another application is already using this shortcut".into())
}

/// Pauses delivery while the user records a new combination, so pressing the old one does not trigger it.
pub fn set_suspended(app: &AppHandle, suspended: bool) {
    let hotkeys = app.state::<Hotkeys>();
    let mut state = hotkeys.state.lock().unwrap();
    if suspended {
        if !state.suspended {
            state.suspended = true;
            if state.active && !state.desired.is_empty() {
                unregister(app, &state.desired);
            }
            state.active = false;
        }
        // A suspension that is never lifted (for example a closed Settings dialog) ends by itself.
        state.suspend_generation += 1;
        let generation = state.suspend_generation;
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(SUSPEND_TIMEOUT);
            let expired = app.state::<Hotkeys>().state.lock().unwrap().suspend_generation == generation;
            if expired {
                set_suspended(&app, false);
            }
        });
        return;
    }
    if !state.suspended {
        return;
    }
    state.suspended = false;
    state.suspend_generation += 1;
    if !state.desired.is_empty() {
        let desired = state.desired.clone();
        state.active = try_register(app, &desired);
    }
}
