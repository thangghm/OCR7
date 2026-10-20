// macOS services for the Tauri build, exported with a C ABI: screen-recording permission, display
// geometry, region capture through ScreenCaptureKit, text recognition through Vision, and raising
// the selection overlays above the menu bar. Buffers returned here are released with ocr7_free.
import AppKit
import CoreGraphics
import Foundation
import ScreenCaptureKit
import Vision
import WebKit

private func copyOut(_ data: Data, _ outLength: UnsafeMutablePointer<Int>) -> UnsafeMutablePointer<UInt8>? {
    let buffer = UnsafeMutablePointer<UInt8>.allocate(capacity: max(data.count, 1))
    data.copyBytes(to: buffer, count: data.count)
    outLength.pointee = data.count
    return buffer
}

private func copyOutJSON(_ object: Any, _ outLength: UnsafeMutablePointer<Int>) -> UnsafeMutablePointer<UInt8>? {
    guard let data = try? JSONSerialization.data(withJSONObject: object) else { return nil }
    return copyOut(data, outLength)
}

private func displayID(of screen: NSScreen) -> UInt32? {
    (screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value
}

@_cdecl("ocr7_free")
public func ocr7Free(_ pointer: UnsafeMutablePointer<UInt8>?) {
    pointer?.deallocate()
}

@_cdecl("ocr7_screen_capture_allowed")
public func ocr7ScreenCaptureAllowed() -> Bool {
    CGPreflightScreenCaptureAccess()
}

/// Shows the system prompt the first time; afterwards macOS only answers with the stored decision.
@_cdecl("ocr7_request_screen_capture")
public func ocr7RequestScreenCapture() -> Bool {
    CGRequestScreenCaptureAccess()
}

/// The displays as JSON, in points with a top-left origin on the primary display (the space window
/// positions use): [{ "id", "x", "y", "width", "height", "scale" }].
@_cdecl("ocr7_displays")
public func ocr7Displays(_ outLength: UnsafeMutablePointer<Int>) -> UnsafeMutablePointer<UInt8>? {
    let primaryHeight = NSScreen.screens.first?.frame.height ?? 0
    let displays: [[String: Any]] = NSScreen.screens.compactMap { screen in
        guard let id = displayID(of: screen) else { return nil }
        let frame = screen.frame
        return [
            "id": id,
            "x": frame.origin.x,
            "y": primaryHeight - frame.origin.y - frame.height,
            "width": frame.width,
            "height": frame.height,
            "scale": screen.backingScaleFactor,
        ]
    }
    return copyOutJSON(displays, outLength)
}

/// Captures a region of one display as PNG. The rectangle is in points, relative to the display's
/// top-left corner, and is captured at the display's full pixel density.
@_cdecl("ocr7_capture_region")
public func ocr7CaptureRegion(
    _ displayId: UInt32, _ x: Double, _ y: Double, _ width: Double, _ height: Double,
    _ outLength: UnsafeMutablePointer<Int>
) -> UnsafeMutablePointer<UInt8>? {
    let done = DispatchSemaphore(value: 0)
    var image: CGImage?
    Task.detached {
        defer { done.signal() }
        guard let content = try? await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true),
              let display = content.displays.first(where: { $0.displayID == displayId }) else { return }
        let filter = SCContentFilter(display: display, excludingWindows: [])
        let scale = CGFloat(filter.pointPixelScale)
        let configuration = SCStreamConfiguration()
        configuration.sourceRect = CGRect(x: x, y: y, width: width, height: height)
        configuration.width = max(1, Int((width * scale).rounded()))
        configuration.height = max(1, Int((height * scale).rounded()))
        configuration.showsCursor = false
        configuration.captureResolution = .best
        image = try? await SCScreenshotManager.captureImage(contentFilter: filter, configuration: configuration)
    }
    done.wait()
    guard let image,
          let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { return nil }
    return copyOut(png, outLength)
}

/// Recognizes the text of a PNG or JPEG. `languages` is a comma-separated list of Vision language
/// identifiers in priority order. Returns JSON: { "text", "confidence" } with confidence 0-100.
@_cdecl("ocr7_recognize")
public func ocr7Recognize(
    _ bytes: UnsafePointer<UInt8>, _ length: Int, _ languages: UnsafePointer<CChar>,
    _ outLength: UnsafeMutablePointer<Int>
) -> UnsafeMutablePointer<UInt8>? {
    let data = Data(bytes: bytes, count: length)
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { return nil }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    request.recognitionLanguages = String(cString: languages).split(separator: ",").map(String.init)
    do {
        try VNImageRequestHandler(cgImage: image).perform([request])
    } catch {
        return nil
    }
    let candidates = (request.results ?? []).compactMap { $0.topCandidates(1).first }
    let text = candidates.map(\.string).joined(separator: "\n")
    let confidence = candidates.isEmpty ? 0 : candidates.map { Double($0.confidence) }.reduce(0, +) / Double(candidates.count) * 100
    return copyOutJSON(["text": text, "confidence": confidence], outLength)
}

/// A panel that takes the keyboard (for Esc) without activating OCR7, which would switch away from
/// the Space of a fullscreen app.
private final class OverlayPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    /// Esc cancels the selection even when the page is not the first responder.
    override func sendEvent(_ event: NSEvent) {
        if event.type == .keyDown && event.keyCode == escapeKeyCode, let webView = overlayWebView(in: self) {
            webView.evaluateJavaScript("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))")
            return
        }
        super.sendEvent(event)
    }
}

private let escapeKeyCode: UInt16 = 53

/// WebKit only follows the mouse in an active app, and the overlay never activates OCR7. This
/// tracking area works regardless and hands mouse moves and cursor updates to the web view, so the
/// crosshair follows the pointer before the first click.
private final class MouseForwarder: NSResponder {
    private weak var host: NSView?

    init(host: NSView) {
        self.host = host
        super.init()
    }

    required init?(coder: NSCoder) { nil }

    override func mouseEntered(with event: NSEvent) {
        if let window = host?.window { focusOverlay(window) }
    }

    override func mouseMoved(with event: NSEvent) {
        guard let window = host?.window else { return }
        // Only the key overlay gets mouse moves into its page, so the one under the pointer must be key.
        if !window.isKeyWindow { focusOverlay(window) }
        overlayWebView(in: window)?.mouseMoved(with: event)
    }

    override func cursorUpdate(with event: NSEvent) {
        guard let window = host?.window else { return }
        overlayWebView(in: window)?.cursorUpdate(with: event)
    }
}

/// The page's web view (Tauri uses a WKWebView subclass, so the class name alone does not match).
private func overlayWebView(in window: NSWindow) -> WKWebView? {
    var pending = window.contentView.map { [$0] } ?? []
    while !pending.isEmpty {
        let view = pending.removeFirst()
        if let webView = view as? WKWebView { return webView }
        pending.append(contentsOf: view.subviews)
    }
    return nil
}

/// Makes the overlay key and its page the first responder, so Esc reaches the page.
private func focusOverlay(_ window: NSWindow) {
    window.makeKey()
    if let webView = overlayWebView(in: window), window.firstResponder !== webView {
        window.makeFirstResponder(webView)
    }
}

/// Called once the page is attached: the overlay under the pointer takes the keyboard.
@_cdecl("ocr7_focus_overlay_under_pointer")
public func ocr7FocusOverlayUnderPointer(_ windowPointer: UnsafeMutableRawPointer) {
    let window = Unmanaged<NSWindow>.fromOpaque(windowPointer).takeUnretainedValue()
    if window.frame.contains(NSEvent.mouseLocation) { focusOverlay(window) }
}

private var mouseForwarderKey: UInt8 = 0

/// Turns a webview window into a selection overlay for one display: above the menu bar and other
/// apps' fullscreen windows, on every Space, covering the whole display. Must run on the main thread.
@_cdecl("ocr7_prepare_overlay")
public func ocr7PrepareOverlay(_ windowPointer: UnsafeMutableRawPointer, _ displayId: UInt32) {
    let window = Unmanaged<NSWindow>.fromOpaque(windowPointer).takeUnretainedValue()
    // Only a panel may appear over another app's fullscreen window, as with Electron's `type: 'panel'`.
    object_setClass(window, OverlayPanel.self)
    window.styleMask.insert(.nonactivatingPanel)
    (window as? NSPanel)?.becomesKeyOnlyIfNeeded = false
    window.level = .screenSaver
    window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
    window.hasShadow = false
    // Setting the frame directly skips the constraint that keeps windows below the menu bar.
    if let screen = NSScreen.screens.first(where: { displayID(of: $0) == displayId }) {
        window.setFrame(screen.frame, display: true)
    }
    window.acceptsMouseMovedEvents = true
    if let content = window.contentView {
        let forwarder = MouseForwarder(host: content)
        content.addTrackingArea(NSTrackingArea(
            rect: .zero,
            options: [.mouseMoved, .mouseEnteredAndExited, .cursorUpdate, .activeAlways, .inVisibleRect],
            owner: forwarder,
            userInfo: nil
        ))
        // A tracking area does not keep its owner alive; the window does.
        objc_setAssociatedObject(window, &mouseForwarderKey, forwarder, .OBJC_ASSOCIATION_RETAIN)
    }
    window.orderFrontRegardless()
}

/// A notice panel: never key, never main, and transparent to the mouse.
private final class ToastPanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

/// Turns a webview window into the corner notice, placed in the top-right corner of the work area
/// of the display the pointer is on, above other apps' fullscreen windows. Main thread only.
@_cdecl("ocr7_prepare_toast")
public func ocr7PrepareToast(_ windowPointer: UnsafeMutableRawPointer, _ width: Double, _ height: Double, _ margin: Double) {
    let window = Unmanaged<NSWindow>.fromOpaque(windowPointer).takeUnretainedValue()
    object_setClass(window, ToastPanel.self)
    window.styleMask.insert(.nonactivatingPanel)
    window.level = .screenSaver
    window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
    window.ignoresMouseEvents = true
    window.hasShadow = false
    let pointer = NSEvent.mouseLocation
    if let screen = NSScreen.screens.first(where: { NSMouseInRect(pointer, $0.frame, false) }) ?? NSScreen.main {
        // The visible frame leaves out the menu bar and the Dock.
        let area = screen.visibleFrame
        window.setFrame(NSRect(x: area.maxX - width - margin, y: area.maxY - height - margin, width: width, height: height), display: true)
    }
    window.orderFrontRegardless()
}

/// Brings back a notice that was hidden while the screen was read. Main thread only.
@_cdecl("ocr7_show_toast")
public func ocr7ShowToast(_ windowPointer: UnsafeMutableRawPointer) {
    Unmanaged<NSWindow>.fromOpaque(windowPointer).takeUnretainedValue().orderFrontRegardless()
}

/// Places the traffic-light buttons in the vertical middle of a custom header of `headerHeight`
/// points, `leftInset` points from the left edge.
private func layoutTrafficLights(_ window: NSWindow, _ headerHeight: CGFloat, _ leftInset: CGFloat) {
    guard let close = window.standardWindowButton(.closeButton),
          let minimize = window.standardWindowButton(.miniaturizeButton),
          let zoom = window.standardWindowButton(.zoomButton),
          let titleBar = close.superview,
          let container = titleBar.superview else { return }
    // The title bar area is made as tall as the header, so the buttons can sit in its middle.
    var frame = container.frame
    frame.size.height = headerHeight
    frame.origin.y = window.frame.height - headerHeight
    container.frame = frame
    titleBar.frame = container.bounds
    let spacing = minimize.frame.minX - close.frame.minX
    for (index, button) in [close, minimize, zoom].enumerated() {
        button.setFrameOrigin(NSPoint(
            x: leftInset + CGFloat(index) * spacing,
            y: ((headerHeight - button.frame.height) / 2).rounded()
        ))
    }
}

/// Keeps the traffic lights centered in the header. AppKit puts them back in their default place
/// whenever it lays out the title bar again, so the layout is reapplied after those events.
@_cdecl("ocr7_center_traffic_lights")
public func ocr7CenterTrafficLights(_ windowPointer: UnsafeMutableRawPointer, _ headerHeight: Double, _ leftInset: Double) {
    let window = Unmanaged<NSWindow>.fromOpaque(windowPointer).takeUnretainedValue()
    let apply: (Notification?) -> Void = { [weak window] _ in
        guard let window else { return }
        layoutTrafficLights(window, headerHeight, leftInset)
    }
    apply(nil)
    let events: [Notification.Name] = [
        NSWindow.didResizeNotification,
        NSWindow.didBecomeKeyNotification,
        NSWindow.didResignKeyNotification,
        NSWindow.didExitFullScreenNotification,
        NSWindow.didChangeOcclusionStateNotification,
        NSWindow.didChangeBackingPropertiesNotification,
    ]
    for name in events {
        NotificationCenter.default.addObserver(forName: name, object: window, queue: .main, using: apply)
    }
}
