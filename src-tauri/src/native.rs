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

/// Windows screen capture with GDI: reads physical pixels of the virtual desktop, so a region is
/// converted from the logical units of its display using that display's own scale factor.
#[cfg(windows)]
mod gdi {
    use std::ffi::c_void;

    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits, ReleaseDC,
        SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, CAPTUREBLT, DIB_RGB_COLORS, SRCCOPY,
    };

    /// A region in logical units relative to its display, as a rectangle of virtual-desktop pixels
    /// (left, top, width, height) clipped to the display. None when nothing is left.
    pub fn physical_rect(
        origin: (i32, i32),
        size: (u32, u32),
        scale: f64,
        region: (f64, f64, f64, f64),
    ) -> Option<(i32, i32, i32, i32)> {
        let (x, y, width, height) = region;
        let left = ((x * scale).round() as i64).clamp(0, size.0 as i64);
        let top = ((y * scale).round() as i64).clamp(0, size.1 as i64);
        let right = (((x + width) * scale).round() as i64).clamp(left, size.0 as i64);
        let bottom = (((y + height) * scale).round() as i64).clamp(top, size.1 as i64);
        if right - left < 1 || bottom - top < 1 {
            return None;
        }
        Some((origin.0 + left as i32, origin.1 + top as i32, (right - left) as i32, (bottom - top) as i32))
    }

    /// PNG bytes of a rectangle of the virtual desktop.
    pub fn capture_png(left: i32, top: i32, width: i32, height: i32) -> Option<Vec<u8>> {
        let mut bgra = vec![0u8; width as usize * height as usize * 4];
        let copied = unsafe {
            let screen = GetDC(None);
            if screen.is_invalid() {
                return None;
            }
            let memory = CreateCompatibleDC(Some(screen));
            let bitmap = CreateCompatibleBitmap(screen, width, height);
            let previous = SelectObject(memory, bitmap.into());
            // CAPTUREBLT includes layered windows, which is what most overlays and tooltips are.
            let blitted = BitBlt(memory, 0, 0, width, height, Some(screen), left, top, SRCCOPY | CAPTUREBLT).is_ok();
            let mut info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: width,
                    // Negative: rows run from the top.
                    biHeight: -height,
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let rows = GetDIBits(memory, bitmap, 0, height as u32, Some(bgra.as_mut_ptr() as *mut c_void), &mut info, DIB_RGB_COLORS);
            SelectObject(memory, previous);
            let _ = DeleteObject(bitmap.into());
            let _ = DeleteDC(memory);
            ReleaseDC(None, screen);
            blitted && rows == height
        };
        if !copied {
            return None;
        }

        // GDI leaves the alpha byte at zero.
        for pixel in bgra.chunks_exact_mut(4) {
            pixel.swap(0, 2);
            pixel[3] = 255;
        }
        let mut bytes = Vec::new();
        let mut encoder = png::Encoder::new(&mut bytes, width as u32, height as u32);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.write_header().ok()?.write_image_data(&bgra).ok()?;
        Some(bytes)
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn converts_logical_region_with_the_display_scale() {
            // A 150% display whose origin is right of the primary one.
            let rect = physical_rect((1920, 0), (2880, 1620), 1.5, (100.0, 40.0, 200.0, 100.0));
            assert_eq!(rect, Some((1920 + 150, 60, 300, 150)));
        }

        #[test]
        fn clips_to_the_display_and_rejects_empty_regions() {
            assert_eq!(physical_rect((0, 0), (1000, 500), 1.0, (900.0, 400.0, 400.0, 400.0)), Some((900, 400, 100, 100)));
            assert_eq!(physical_rect((0, 0), (1000, 500), 1.0, (-50.0, -50.0, 100.0, 100.0)), Some((0, 0, 50, 50)));
            assert_eq!(physical_rect((0, 0), (1000, 500), 1.0, (1000.0, 0.0, 10.0, 10.0)), None);
            assert_eq!(physical_rect((0, 0), (1000, 500), 1.0, (10.0, 10.0, 0.0, 10.0)), None);
        }

        #[test]
        fn captures_the_screen_as_a_png() {
            let bytes = capture_png(0, 0, 64, 48).expect("the desktop can be read");            assert_eq!(&bytes[..8], &[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]);
            let decoder = png::Decoder::new(std::io::Cursor::new(&bytes));
            let reader = decoder.read_info().unwrap();
            assert_eq!((reader.info().width, reader.info().height), (64, 48));
        }
    }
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
    pub fn capture_region(_app: &tauri::AppHandle, display_id: u32, x: f64, y: f64, width: f64, height: f64) -> Option<Vec<u8>> {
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

    /// PNG bytes of a display region given in logical units relative to the display.
    /// Only Windows can capture so far; elsewhere capture reports a failure.
    #[cfg(windows)]
    pub fn capture_region(app: &tauri::AppHandle, display_id: u32, x: f64, y: f64, width: f64, height: f64) -> Option<Vec<u8>> {
        let window = app.get_webview_window("main")?;
        let monitors = window.available_monitors().ok()?;
        let monitor = monitors.get(display_id as usize)?;
        let scale = monitor.scale_factor();
        let origin = monitor.position();
        let size = monitor.size();
        let (left, top, width, height) = super::gdi::physical_rect(
            (origin.x, origin.y),
            (size.width, size.height),
            scale,
            (x, y, width, height),
        )?;
        super::gdi::capture_png(left, top, width, height)
    }

    /// PNG bytes of a rectangle in physical pixels of the virtual desktop.
    #[cfg(windows)]
    pub fn capture_physical(left: i32, top: i32, width: i32, height: i32) -> Option<Vec<u8>> {
        super::gdi::capture_png(left, top, width, height)
    }

    #[cfg(not(windows))]
    pub fn capture_region(_app: &tauri::AppHandle, _display_id: u32, _x: f64, _y: f64, _width: f64, _height: f64) -> Option<Vec<u8>> {
        None
    }

    pub fn recognize(_image: &[u8], _languages: &str) -> Option<Vec<u8>> {
        None
    }

    pub fn prepare_overlay(_window: &Window, _display_id: u32) {}

    /// Overlays are created hidden: every one is shown, and the one under the pointer takes the keyboard.
    pub fn focus_overlay_under_pointer(window: &Window) {
        let _ = window.show();
        let _ = window.set_always_on_top(true);
        let under_pointer = match (window.cursor_position(), window.outer_position(), window.outer_size()) {
            (Ok(cursor), Ok(position), Ok(size)) => {
                cursor.x >= position.x as f64
                    && cursor.x < (position.x + size.width as i32) as f64
                    && cursor.y >= position.y as f64
                    && cursor.y < (position.y + size.height as i32) as f64
            }
            _ => true,
        };
        if under_pointer {
            let _ = window.set_focus();
        }
    }

    pub fn center_traffic_lights(_window: &WebviewWindow, _header_height: f64, _left_inset: f64) {}
}
