//! Windows region-selection overlay: one layered, topmost, click-through-free native window per
//! monitor. A web view cannot do this job: a transparent WebView2 window blacks out GPU-rendered
//! video (Chrome, Edge) behind it, while a per-pixel-alpha layered window composes cleanly.
//!
//! The overlay runs on its own thread with its own message loop. When the selection ends it destroys
//! its windows first and only then reports the outcome, so the dim layer never reaches the capture.
use std::cell::RefCell;
use std::ffi::c_void;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{mpsc, Once};

use windows::core::w;
use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, SIZE, WPARAM};
use windows::Win32::Graphics::Dwm::DwmFlush;
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, ReleaseDC, SelectObject, AC_SRC_ALPHA,
    AC_SRC_OVER, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, BLENDFUNCTION, DIB_RGB_COLORS, HBITMAP, HDC,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::GetCurrentThreadId;
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, ReleaseCapture, SetCapture, VK_ESCAPE};
use windows::Win32::UI::WindowsAndMessaging::*;

/// A monitor in physical pixels of the virtual desktop.
pub struct Monitor {
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
    pub scale: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Outcome {
    Cancelled,
    /// The selection in physical pixels of the virtual desktop, inside one monitor.
    Region { left: i32, top: i32, width: i32, height: i32 },
}

// Premultiplied BGRA, the format UpdateLayeredWindow expects.
const DIM: u32 = 0x4000_0000; // black at 25%
const DIM_OUTSIDE: u32 = 0x7300_0000; // black at 45% around the selection
const BORDER: u32 = 0xCCCC_CCCC; // white at 80%
const CROSSHAIR: u32 = 0x9999_9999; // white at 60%
const DASH: i32 = 4;
const TIMER_ESCAPE: usize = 1;

#[derive(Clone, Copy, Debug, PartialEq)]
struct Rect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

fn normalize(a: (i32, i32), b: (i32, i32)) -> Rect {
    Rect { left: a.0.min(b.0), top: a.1.min(b.1), right: a.0.max(b.0), bottom: a.1.max(b.1) }
}

/// Draws the whole overlay into a premultiplied BGRA buffer: the dim layer, a clear hole with a
/// dashed border for the selection, and the crosshair lines through the pointer.
fn paint(buffer: &mut [u32], width: i32, height: i32, selection: Option<Rect>, cursor: Option<(i32, i32)>) {
    let selection = selection.filter(|rect| rect.right > rect.left && rect.bottom > rect.top);
    buffer.fill(if selection.is_some() { DIM_OUTSIDE } else { DIM });
    let at = |x: i32, y: i32| (y * width + x) as usize;

    if let Some(rect) = selection {
        let (left, right) = (rect.left.clamp(0, width), rect.right.clamp(0, width));
        let (top, bottom) = (rect.top.clamp(0, height), rect.bottom.clamp(0, height));
        for y in top..bottom {
            buffer[at(left, y)..at(right, y)].fill(0);
        }
        for x in left..right {
            if ((x - rect.left) / DASH) % 2 == 0 {
                if (0..height).contains(&rect.top) {
                    buffer[at(x, rect.top)] = BORDER;
                }
                if (0..height).contains(&(rect.bottom - 1)) {
                    buffer[at(x, rect.bottom - 1)] = BORDER;
                }
            }
        }
        for y in top..bottom {
            if ((y - rect.top) / DASH) % 2 == 0 {
                if (0..width).contains(&rect.left) {
                    buffer[at(rect.left, y)] = BORDER;
                }
                if (0..width).contains(&(rect.right - 1)) {
                    buffer[at(rect.right - 1, y)] = BORDER;
                }
            }
        }
    }

    if let Some((x, y)) = cursor.filter(|&(x, y)| (0..width).contains(&x) && (0..height).contains(&y)) {
        buffer[at(0, y)..at(width, y)].fill(CROSSHAIR);
        for row in 0..height {
            buffer[at(x, row)] = CROSSHAIR;
        }
    }
}

struct Surface {
    hwnd: HWND,
    left: i32,
    top: i32,
    width: i32,
    height: i32,
    scale: f64,
    memory: HDC,
    bitmap: HBITMAP,
    bits: *mut u32,
}

#[derive(Clone, Copy)]
struct Drag {
    surface: usize,
    start: (i32, i32),
    current: (i32, i32),
}

struct State {
    surfaces: Vec<Surface>,
    screen: HDC,
    drag: Option<Drag>,
    /// The surface under the pointer and the pointer in its client pixels.
    cursor: Option<(usize, i32, i32)>,
    dirty: Vec<bool>,
    escape_down: bool,
    outcome: Option<Outcome>,
}

thread_local! {
    static STATE: RefCell<Option<State>> = const { RefCell::new(None) };
}

/// The overlay thread of the capture in progress, 0 when none.
static ACTIVE_THREAD: AtomicU32 = AtomicU32::new(0);
static REGISTER: Once = Once::new();

/// Ends the overlay in progress, if any; its outcome is Cancelled.
pub fn close() {
    let thread = ACTIVE_THREAD.swap(0, Ordering::SeqCst);
    if thread != 0 {
        unsafe {
            let _ = PostThreadMessageW(thread, WM_QUIT, WPARAM(0), LPARAM(0));
        }
    }
}

/// Opens an overlay on every monitor and returns once it is on screen. `on_done` runs on the overlay
/// thread after its windows are gone.
pub fn start(monitors: Vec<Monitor>, on_done: impl FnOnce(Outcome) + Send + 'static) -> Result<(), String> {
    close();
    let (ready_tx, ready_rx) = mpsc::channel();
    std::thread::spawn(move || run(monitors, on_done, ready_tx));
    ready_rx.recv().map_err(|_| "the overlay thread stopped".to_string())?
}

fn run(monitors: Vec<Monitor>, on_done: impl FnOnce(Outcome), ready: mpsc::Sender<Result<(), String>>) {
    let state = match unsafe { create_surfaces(&monitors) } {
        Ok(state) => state,
        Err(error) => {
            let _ = ready.send(Err(error));
            return;
        }
    };
    let thread = unsafe { GetCurrentThreadId() };
    ACTIVE_THREAD.store(thread, Ordering::SeqCst);
    STATE.with(|cell| *cell.borrow_mut() = Some(state));

    unsafe {
        STATE.with(|cell| {
            if let Some(state) = cell.borrow().as_ref() {
                for index in 0..state.surfaces.len() {
                    render(state, index);
                    let _ = ShowWindow(state.surfaces[index].hwnd, SW_SHOWNOACTIVATE);
                }
                SetTimer(Some(state.surfaces[0].hwnd), TIMER_ESCAPE, 30, None);
            }
        });
    }
    let _ = ready.send(Ok(()));

    unsafe {
        let mut message = MSG::default();
        'messages: while GetMessageW(&mut message, None, 0, 0).as_bool() {
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
            // Mouse moves arrive faster than a frame can be drawn: take all that is waiting, then draw once.
            while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                if message.message == WM_QUIT {
                    break 'messages;
                }
                let _ = TranslateMessage(&message);
                DispatchMessageW(&message);
            }
            STATE.with(|cell| {
                if let Some(state) = cell.borrow_mut().as_mut() {
                    for index in 0..state.surfaces.len() {
                        if std::mem::take(&mut state.dirty[index]) {
                            render(state, index);
                        }
                    }
                }
            });
        }
    }

    let _ = ACTIVE_THREAD.compare_exchange(thread, 0, Ordering::SeqCst, Ordering::SeqCst);
    // Taken out first: destroying a window sends messages back to the window procedure.
    let state = STATE.with(|cell| cell.borrow_mut().take());
    let mut outcome = Outcome::Cancelled;
    if let Some(state) = state {
        outcome = state.outcome.unwrap_or(Outcome::Cancelled);
        unsafe {
            let _ = ReleaseCapture();
            for surface in &state.surfaces {
                let _ = DestroyWindow(surface.hwnd);
                let _ = DeleteDC(surface.memory);
                let _ = DeleteObject(surface.bitmap.into());
            }
            ReleaseDC(None, state.screen);
            // Lets the compositor drop the dim layer before the screen is read.
            let _ = DwmFlush();
        }
        std::thread::sleep(std::time::Duration::from_millis(30));
    }
    on_done(outcome);
}

unsafe fn create_surfaces(monitors: &[Monitor]) -> Result<State, String> {
    let instance = GetModuleHandleW(None).map_err(|error| error.to_string())?;
    REGISTER.call_once(|| {
        let class = WNDCLASSW {
            lpfnWndProc: Some(window_proc),
            hInstance: instance.into(),
            lpszClassName: w!("OCR7CaptureOverlay"),
            ..Default::default()
        };
        RegisterClassW(&class);
    });

    let screen = GetDC(None);
    let mut surfaces: Vec<Surface> = Vec::new();
    for monitor in monitors {
        let hwnd = CreateWindowExW(
            WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
            w!("OCR7CaptureOverlay"),
            w!("OCR7 Capture"),
            WS_POPUP,
            monitor.left,
            monitor.top,
            monitor.width,
            monitor.height,
            None,
            None,
            Some(instance.into()),
            None,
        )
        .map_err(|error| error.to_string())?;

        let memory = CreateCompatibleDC(Some(screen));
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: monitor.width,
                // Negative: rows run from the top.
                biHeight: -monitor.height,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut bits: *mut c_void = std::ptr::null_mut();
        let bitmap = CreateDIBSection(Some(memory), &info, DIB_RGB_COLORS, &mut bits, None, 0)
            .map_err(|error| error.to_string())?;
        SelectObject(memory, bitmap.into());
        surfaces.push(Surface {
            hwnd,
            left: monitor.left,
            top: monitor.top,
            width: monitor.width,
            height: monitor.height,
            scale: monitor.scale,
            memory,
            bitmap,
            bits: bits as *mut u32,
        });
    }
    if surfaces.is_empty() {
        ReleaseDC(None, screen);
        return Err("no monitor".to_string());
    }

    let dirty = vec![false; surfaces.len()];
    let escape_down = GetAsyncKeyState(VK_ESCAPE.0 as i32) as u16 & 0x8000 != 0;
    Ok(State { surfaces, screen, drag: None, cursor: None, dirty, escape_down, outcome: None })
}

unsafe fn render(state: &State, index: usize) {
    let surface = &state.surfaces[index];
    let buffer = std::slice::from_raw_parts_mut(surface.bits, (surface.width * surface.height) as usize);
    let selection = state.drag.filter(|drag| drag.surface == index).map(|drag| normalize(drag.start, drag.current));
    let cursor = state.cursor.filter(|cursor| cursor.0 == index).map(|cursor| (cursor.1, cursor.2));
    paint(buffer, surface.width, surface.height, selection, cursor);

    let blend = BLENDFUNCTION {
        BlendOp: AC_SRC_OVER as u8,
        SourceConstantAlpha: 255,
        AlphaFormat: AC_SRC_ALPHA as u8,
        ..Default::default()
    };
    let _ = UpdateLayeredWindow(
        surface.hwnd,
        Some(state.screen),
        Some(&POINT { x: surface.left, y: surface.top }),
        Some(&SIZE { cx: surface.width, cy: surface.height }),
        Some(surface.memory),
        Some(&POINT { x: 0, y: 0 }),
        COLORREF(0),
        Some(&blend),
        ULW_ALPHA,
    );
}

fn point_of(lparam: LPARAM) -> (i32, i32) {
    ((lparam.0 & 0xFFFF) as i16 as i32, ((lparam.0 >> 16) & 0xFFFF) as i16 as i32)
}

unsafe extern "system" fn window_proc(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if message == WM_SETCURSOR {
        // The crosshair lines replace the pointer.
        SetCursor(None);
        return LRESULT(1);
    }
    let handled = STATE.with(|cell| {
        let mut slot = cell.try_borrow_mut().ok()?;
        let state = slot.as_mut()?;
        let index = state.surfaces.iter().position(|surface| surface.hwnd == hwnd)?;
        let (width, height) = (state.surfaces[index].width, state.surfaces[index].height);
        let clamped = |(x, y): (i32, i32)| (x.clamp(0, width - 1), y.clamp(0, height - 1));

        match message {
            WM_MOUSEMOVE => {
                let (x, y) = clamped(point_of(lparam));
                if let Some(previous) = state.cursor.filter(|cursor| cursor.0 != index) {
                    state.dirty[previous.0] = true;
                }
                state.cursor = Some((index, x, y));
                state.dirty[index] = true;
                if let Some(drag) = state.drag.as_mut() {
                    drag.current = (x, y);
                    state.dirty[drag.surface] = true;
                }
            }
            WM_LBUTTONDOWN => {
                let point = clamped(point_of(lparam));
                state.drag = Some(Drag { surface: index, start: point, current: point });
                let _ = SetCapture(hwnd);
            }
            WM_LBUTTONUP => {
                if let Some(drag) = state.drag.take() {
                    let surface = &state.surfaces[drag.surface];
                    let rect = normalize(drag.start, drag.current);
                    let minimum = (10.0 * surface.scale).ceil() as i32;
                    state.outcome = Some(if rect.right - rect.left > minimum && rect.bottom - rect.top > minimum {
                        Outcome::Region {
                            left: surface.left + rect.left,
                            top: surface.top + rect.top,
                            width: rect.right - rect.left,
                            height: rect.bottom - rect.top,
                        }
                    } else {
                        Outcome::Cancelled
                    });
                    let _ = ReleaseCapture();
                    PostQuitMessage(0);
                }
            }
            WM_RBUTTONDOWN => PostQuitMessage(0),
            WM_KEYDOWN if wparam.0 == VK_ESCAPE.0 as usize => PostQuitMessage(0),
            WM_TIMER if wparam.0 == TIMER_ESCAPE => {
                // The windows never take keyboard focus, so Escape is read from the keyboard state.
                let down = GetAsyncKeyState(VK_ESCAPE.0 as i32) as u16 & 0x8000 != 0;
                if down && !state.escape_down {
                    PostQuitMessage(0);
                }
                state.escape_down = down;
            }
            _ => return None,
        }
        Some(LRESULT(0))
    });
    handled.unwrap_or_else(|| DefWindowProcW(hwnd, message, wparam, lparam))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_a_drag_in_any_direction() {
        assert_eq!(normalize((50, 40), (10, 90)), Rect { left: 10, top: 40, right: 50, bottom: 90 });
    }

    #[test]
    fn without_a_selection_the_screen_is_uniformly_dim() {
        let mut buffer = vec![0u32; 20 * 10];
        paint(&mut buffer, 20, 10, None, None);
        assert!(buffer.iter().all(|&pixel| pixel == DIM));
    }

    #[test]
    fn the_selection_is_a_clear_hole_in_a_darker_layer() {
        let mut buffer = vec![0u32; 40 * 40];
        paint(&mut buffer, 40, 40, Some(Rect { left: 10, top: 10, right: 30, bottom: 30 }), None);
        assert_eq!(buffer[5 * 40 + 5], DIM_OUTSIDE);
        assert_eq!(buffer[20 * 40 + 20], 0);
        // The first dash of the border sits on the top-left corner.
        assert_eq!(buffer[10 * 40 + 10], BORDER);
    }

    #[test]
    fn the_crosshair_crosses_at_the_pointer_and_ignores_one_outside() {
        let mut buffer = vec![0u32; 20 * 10];
        paint(&mut buffer, 20, 10, None, Some((7, 3)));
        assert_eq!(buffer[3 * 20], CROSSHAIR);
        assert_eq!(buffer[3 * 20 + 19], CROSSHAIR);
        assert_eq!(buffer[7], CROSSHAIR);
        assert_eq!(buffer[9 * 20 + 7], CROSSHAIR);
        assert_eq!(buffer[0], DIM);

        paint(&mut buffer, 20, 10, None, Some((-1, 3)));
        assert!(buffer.iter().all(|&pixel| pixel == DIM));
    }

    #[test]
    fn an_empty_selection_draws_nothing_special() {
        let mut buffer = vec![0u32; 20 * 10];
        paint(&mut buffer, 20, 10, Some(Rect { left: 5, top: 5, right: 5, bottom: 5 }), None);
        assert!(buffer.iter().all(|&pixel| pixel == DIM));
    }
}
