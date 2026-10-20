//! Operating-system services behind one interface. macOS uses the Swift code in
//! native/macos.swift. Other platforms are not implemented yet: they build and run, capture
//! reports that it is unavailable, and the UI reads text with Tesseract instead of a native OCR.
//! Functions that take a window must be called on the main thread.
use serde::Deserialize;

/// A display in points, top-left origin on the primary display.
#[derive(Deserialize)]
pub struct Display {
    pub id: u32,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[cfg(target_os = "macos")]
pub use macos::*;
#[cfg(not(target_os = "macos"))]
pub use other::*;

#[cfg(target_os = "macos")]
mod macos {
    use std::ffi::{c_char, c_void, CString};

    use tauri::{WebviewWindow, Window};

    use super::Display;

    extern "C" {
        fn ocr7_free(pointer: *mut u8);
        fn ocr7_screen_capture_allowed() -> bool;
        fn ocr7_request_screen_capture() -> bool;
        fn ocr7_displays(out_length: *mut isize) -> *mut u8;
        fn ocr7_capture_region(display_id: u32, x: f64, y: f64, width: f64, height: f64, out_length: *mut isize) -> *mut u8;
        fn ocr7_recognize(bytes: *const u8, length: isize, languages: *const c_char, out_length: *mut isize) -> *mut u8;
        fn ocr7_prepare_overlay(window: *mut c_void, display_id: u32);
        fn ocr7_focus_overlay_under_pointer(window: *mut c_void);
        fn ocr7_prepare_toast(window: *mut c_void, width: f64, height: f64, margin: f64);
        fn ocr7_show_toast(window: *mut c_void);
        fn ocr7_center_traffic_lights(window: *mut c_void, header_height: f64, left_inset: f64);
    }

    const SCREEN_RECORDING_SETTINGS_URL: &str =
        "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture";

    /// Apple Vision reads the text; the UI does not need Tesseract.
    pub const HAS_NATIVE_OCR: bool = true;

    /// Copies a buffer returned by Swift and releases it.
    fn take(pointer: *mut u8, length: isize) -> Option<Vec<u8>> {
        if pointer.is_null() {
            return None;
        }
        let bytes = unsafe { std::slice::from_raw_parts(pointer, length.max(0) as usize).to_vec() };
        unsafe { ocr7_free(pointer) };
        Some(bytes)
    }

    pub fn screen_capture_allowed() -> bool {
        unsafe { ocr7_screen_capture_allowed() }
    }

    /// Shows the system prompt the first time; afterwards opens the Screen Recording settings.
    pub fn request_screen_capture() {
        if !unsafe { ocr7_request_screen_capture() } {
            let _ = std::process::Command::new("open").arg(SCREEN_RECORDING_SETTINGS_URL).spawn();
        }
    }

    pub fn displays(_app: &tauri::AppHandle) -> Vec<Display> {
        let mut length = 0;
        let json = take(unsafe { ocr7_displays(&mut length) }, length);
        json.and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
    }

    /// PNG bytes of a display region given in points relative to the display.
    pub fn capture_region(display_id: u32, x: f64, y: f64, width: f64, height: f64) -> Option<Vec<u8>> {
        let mut length = 0;
        take(unsafe { ocr7_capture_region(display_id, x, y, width, height, &mut length) }, length)
    }

    /// The recognition result as JSON bytes: { "text", "confidence" }.
    pub fn recognize(image: &[u8], languages: &str) -> Option<Vec<u8>> {
        let languages = CString::new(languages).ok()?;
        let mut length = 0;
        take(
            unsafe { ocr7_recognize(image.as_ptr(), image.len() as isize, languages.as_ptr(), &mut length) },
            length,
        )
    }

    /// Before the page is attached: a panel above the menu bar and fullscreen apps, on every Space.
    pub fn prepare_overlay(window: &Window, display_id: u32) {
        if let Ok(pointer) = window.ns_window() {
            unsafe { ocr7_prepare_overlay(pointer, display_id) }
        }
    }

    /// After the page is attached: the overlay under the pointer takes the keyboard.
    pub fn focus_overlay_under_pointer(window: &Window) {
        if let Ok(pointer) = window.ns_window() {
            unsafe { ocr7_focus_overlay_under_pointer(pointer) }
        }
    }

    /// Before the notice's page is attached.
    pub fn prepare_toast(window: &Window, width: f64, height: f64, margin: f64) {
        if let Ok(pointer) = window.ns_window() {
            unsafe { ocr7_prepare_toast(pointer, width, height, margin) }
        }
    }

    pub fn show_toast(window: &Window) {
        if let Ok(pointer) = window.ns_window() {
            unsafe { ocr7_show_toast(pointer) }
        }
    }

    pub fn center_traffic_lights(window: &WebviewWindow, header_height: f64, left_inset: f64) {
        if let Ok(pointer) = window.ns_window() {
            unsafe { ocr7_center_traffic_lights(pointer, header_height, left_inset) }
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod other {
    use tauri::{Manager, WebviewWindow, Window};

    use super::Display;

    /// No native OCR yet: the UI keeps using Tesseract.
    pub const HAS_NATIVE_OCR: bool = false;

    pub fn screen_capture_allowed() -> bool {
        true
    }

    pub fn request_screen_capture() {}

    /// The monitors Tauri reports, in logical units; the id is the monitor's position in the list.
    pub fn displays(app: &tauri::AppHandle) -> Vec<Display> {
        let Some(window) = app.get_webview_window("main") else { return Vec::new() };
        window
            .available_monitors()
            .unwrap_or_default()
            .iter()
            .enumerate()
            .map(|(index, monitor)| {
                let scale = monitor.scale_factor();
                let position = monitor.position().to_logical::<f64>(scale);
                let size = monitor.size().to_logical::<f64>(scale);
                Display { id: index as u32, x: position.x, y: position.y, width: size.width, height: size.height }
            })
            .collect()
    }

    /// Not implemented yet on this platform; capture reports a failure.
    pub fn capture_region(_display_id: u32, _x: f64, _y: f64, _width: f64, _height: f64) -> Option<Vec<u8>> {
        None
    }

    pub fn recognize(_image: &[u8], _languages: &str) -> Option<Vec<u8>> {
        None
    }

    pub fn prepare_overlay(_window: &Window, _display_id: u32) {}

    pub fn focus_overlay_under_pointer(window: &Window) {
        let _ = window.set_focus();
    }

    pub fn prepare_toast(_window: &Window, _width: f64, _height: f64, _margin: f64) {}

    pub fn show_toast(window: &Window) {
        let _ = window.show();
    }

    pub fn center_traffic_lights(_window: &WebviewWindow, _header_height: f64, _left_inset: f64) {}
}
