<div align="center">

<img src="imgs/logo-wide.svg" alt="OCR7 logo" width="256">

# OCR7

Copy text from anywhere on the screen.

**English** · [Tiếng Việt](README.vi.md)

[![Version](https://img.shields.io/badge/version-2.0.1-0ea5e9?style=flat-square)](https://github.com/thangghm/OCR7/releases/latest)
![Platform](https://img.shields.io/badge/Windows_x64_%7C_macOS_arm64-555?style=flat-square)
[![License](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)](LICENSE)

</div>

## About

OCR7 is a small desktop tool for people who often need text that they cannot select: a scanned
document, a screenshot in a chat, a slide in a video call, an error dialog, a label in an image. Press
a shortcut, drag over the area, and the text is ready to paste.

It suits office work, study and research, translation, and support or development work where text has
to be moved from one place to another quickly. It runs in the background, opens when the shortcut is
pressed, and stays out of the way otherwise.

Text is recognized on the computer: with Apple Vision on macOS and with Tesseract on Windows. For
harder material, such as handwriting or complex layouts, OCR7 can send the image to an OCR service or
an AI model with your own API key. Recognized text can also be translated.

OCR7 is free and open source.

## Install

Download the installer for your system from the
[latest release](https://github.com/thangghm/OCR7/releases/latest).

| System | File |
| --- | --- |
| Windows 10 or 11, 64-bit | `OCR7_2.0.1_x64-setup.exe` |
| macOS 14 or later, Apple Silicon | `OCR7_2.0.1_aarch64.dmg` |

OCR7 is not code-signed, so Windows and macOS warn about it the first time it runs. The steps below
are needed once.

### Windows

1. Run `OCR7_2.0.1_x64-setup.exe`.
2. If SmartScreen shows **Windows protected your PC**, choose **More info**, then **Run anyway**.
3. The installer installs OCR7 for the current user and adds it to the Start menu.

### macOS

1. Open `OCR7_2.0.1_aarch64.dmg` and drag **OCR7** to **Applications**.
2. Open OCR7. macOS blocks it because it is not from an identified developer.
3. Open **System Settings → Privacy & Security**, scroll to the message about OCR7 and choose
   **Open Anyway**. Alternatively, run:

   ```sh
   xattr -dr com.apple.quarantine /Applications/OCR7.app
   ```

4. On the first capture, macOS asks for screen recording permission. Turn on OCR7 in
   **System Settings → Privacy & Security → Screen & System Audio Recording**, then quit OCR7 and
   open it again.

After an update, macOS may treat OCR7 as a new app. If capture stops working although the permission
is on, quit OCR7, remove it from the Screen & System Audio Recording list with **−**, open it again
and allow it once more. The same reset can be done with
`tccutil reset ScreenCapture com.ocr7.desktop`.

## Use

1. Press `Ctrl+Alt+Shift+C` on Windows or `Cmd+Option+Shift+C` on macOS, or click the capture
   button.
2. Drag over the text. Press `Esc` to cancel.
3. The text appears in the OCR7 window. Edit it if needed, then copy or translate it.

An image file can also be opened with the upload button or dropped onto the window.

Settings cover the shortcut, the recognition languages (up to three at a time, from English,
Vietnamese, Chinese, Japanese, Korean, Russian, German, French and Spanish), automatic copy, text
cleanup, history and starting with the system. Closing the window keeps OCR7 running in the tray or
menu bar; quit it from there.

### API models

To use an OCR service or an AI model, open **Settings → Model → Add New**. Templates are available for
OpenAI, Gemini, Claude, Mistral, OpenRouter, Groq, DeepSeek, Google Cloud Vision and OCR.space: paste
the API key, choose **Test**, then save. Other services can be added from a cURL command, with
`{{base64}}`, `{{file}}` or `{{mime}}` where the image belongs and the path to the text in the
response. Requests are limited to a 20 MB image, a 10 MB response and 60 seconds.

### Privacy

- Built-in recognition works without sending the image anywhere. On Windows, the first run downloads
  Tesseract language data and caches it.
- An image is sent to an API model only when that model is selected. Text is sent for translation
  only when **Translate** is chosen. MyMemory, the default translation service, is free and allows
  about 5,000 characters per day.
- API keys are kept in Keychain on macOS and in Credential Manager on Windows.
- Settings, models and the optional history are stored in `%APPDATA%\com.ocr7.desktop` on Windows
  and `~/Library/Application Support/com.ocr7.desktop` on macOS. Deleting that folder resets OCR7.

## Development

OCR7 is a [Tauri](https://tauri.app) app. The interface is React and TypeScript; the core is Rust,
with Swift for screen capture and Apple Vision on macOS. On Windows the region selection is drawn by
native layered windows (`src-tauri/src/overlay_win.rs`) rather than a web view, because a transparent
web view blacks out GPU-rendered video behind it. The interface talks to the core only through
`src/platform/tauriBridge.ts`, and the core checks every request again and keeps API keys away from
the interface.

Requirements: Node.js 24 (see `.nvmrc`), Rust stable, and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system (Xcode Command Line
Tools on macOS; Microsoft C++ Build Tools and WebView2 on Windows).

```bash
npm ci
npm run dev        # run the app in development
npm run check      # lint, typecheck, tests and the interface build
cargo test --manifest-path src-tauri/Cargo.toml
npm run build      # app and installer in src-tauri/target/release/bundle/
```

A development run uses the same data folder and stored keys as the installed app.

Continuous integration runs the checks and the Rust tests on Windows and macOS for every push to
`main`. The `Package Windows` and `Package macOS` workflows build installers on request.

## License

MIT. See [LICENSE](LICENSE).
