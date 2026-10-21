<div align="center">

<img src="imgs/logo-wide.svg" alt="OCR7 logo" width="256">

# OCR7

**Capture a region. Extract text. Edit, copy, and translate.**

**English** · [Tiếng Việt](README.vi.md)

[![Version](https://img.shields.io/badge/version-2.0.0-0ea5e9?style=flat-square)](package.json)
![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-stable-B7410E?style=flat-square&logo=rust&logoColor=white)
![React](https://img.shields.io/badge/React-18-149ECA?style=flat-square&logo=react&logoColor=white)
![Platform](https://img.shields.io/badge/Windows_x64_%7C_macOS_arm64-555?style=flat-square)
[![License](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)](LICENSE)

</div>

## Contents

- [1. Overview and features](#1-overview-and-features)
- [2. Use this repository](#2-use-this-repository)
- [3. Install the packaged app](#3-install-the-packaged-app)
- [4. Use the app](#4-use-the-app)
- [5. Developer guide](#5-developer-guide)
- [6. License](#6-license)

## 1. ✨ Overview and features

OCR7 is a free desktop app built with Tauri, Rust and React. It reads text on your computer: with
Apple Vision on macOS and with Tesseract on Windows. Optionally, it sends images to an OCR API or a
vision AI model (OpenAI, Gemini, Claude, Mistral, DeepSeek and others) with your own API key. The
macOS app is about 7 MB and the Windows installer about 3 MB.

| | |
| --- | --- |
| Version | 2.0.0 |
| Platforms | Windows (x64), macOS 14 or later (Apple Silicon, arm64) |
| Built-in OCR | Apple Vision on macOS, Tesseract (`tesseract.js`) on Windows |
| Optional OCR | API models: provider templates or a custom HTTP request |
| Translation | MyMemory (free) or a saved API model |
| Key storage | The system credential store: Keychain on macOS, Credential Manager on Windows |

> **Internet note:** on Windows, the first Tesseract run downloads language data from a CDN and
> caches it. Apple Vision on macOS works offline. API models and online translation always need
> internet.

### ✨ Highlights

| | Feature | Details |
| --- | --- | --- |
| 📸 | Region capture | Select an area on any display, including multi-monitor layouts and fullscreen apps |
| 🖼️ | Image upload | Recognize text from an existing image, opened or dragged onto the window |
| 🔤 | Built-in OCR | Apple Vision or Tesseract; no API key required |
| 🔌 | OCR providers | Presets plus custom JSON, multipart, binary and polling APIs |
| ✍️ | Editable results | Raw OCR, user edits and errors stay separate |
| 🌐 | Translation | MyMemory or a compatible saved API model |
| 🔐 | Protected secrets | Keys stay in the system credential store and never reach the page |
| ⛔ | Cancellation | Long-running jobs reject stale results |
| ⌨️ | Capture shortcut | Select a region from anywhere with `Ctrl+Alt+Shift+C` (`Cmd+Option+Shift+C` on macOS); change it in Settings |
| 🧹 | Text cleanup | Joins lines broken by the source layout and fixes spacing, with undo |
| 🗣️ | Several languages | Up to three OCR languages at once, shown as short tags such as `Vi-En-Kr` |
| 🕘 | History | Optional: the last 10 results (up to 50, set in Settings) as plain text, to copy again or delete |

```mermaid
flowchart LR
    A[📸 Capture region<br/>or upload image] --> B{Choose engine}
    B -->|Built-in| C[🔤 Apple Vision / Tesseract]
    B -->|Cloud| D[🔌 API model]
    C --> E[✍️ Edit result]
    D --> E
    E --> F[📋 Copy]
    E --> G[🌐 Translate]
```

---

## 2. 🚀 Use this repository

### Prerequisites

| Tool | Version | Purpose |
| --- | --- | --- |
| [Git](https://git-scm.com/downloads) | Current | Clone and manage the repository |
| [Node.js](https://nodejs.org/) | **24.x** | Runtime pinned in [`.nvmrc`](.nvmrc) |
| npm | Bundled with Node.js | Install packages and run scripts |
| [Rust](https://rustup.rs) | stable | Builds the app |
| Platform tools | — | macOS: Xcode Command Line Tools. Windows: Microsoft C++ Build Tools and WebView2 (included in Windows 11) |
| Windows x64 or macOS Apple Silicon | — | Supported build targets |

Recommended environment setup:

```powershell
# Windows — reopen the terminal after installing
winget install CoreyButler.NVMforWindows
winget install Rustlang.Rustup
winget install Microsoft.VisualStudio.2022.BuildTools  # select "Desktop development with C++"
nvm install 24
nvm use 24
```

```bash
# macOS — with Homebrew
brew install node@24 git rustup
brew link --force --overwrite node@24
rustup default stable
xcode-select --install
```

Confirm that `node --version` prints `v24.x.x` and `cargo --version` works, then clone, install, and
run:

```bash
git clone https://github.com/thangghm/OCR7.git
cd OCR7
npm ci
npm run dev
```

> Use `npm ci`, not `npm install`, for a reproducible install from `package-lock.json`.

Before submitting a change, run the fast check and the Rust tests:

```bash
npm run check
cargo test --manifest-path src-tauri/Cargo.toml
```

Build the app and its installer on its target operating system:

```bash
npm run build
```

Artifacts are written to `src-tauri/target/release/bundle/`: an NSIS `.exe` in `nsis/` on Windows,
and `OCR7.app` in `macos/` and an arm64 `.dmg` in `dmg/` on macOS.

### Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Run the app in development (`tauri dev`) |
| `npm run lint` | Run ESLint with zero warnings allowed |
| `npm run typecheck` | Check the UI, shared code and Vite config with TypeScript |
| `npm test` | Run mocked, offline tests with Node's test runner |
| `npm run check` | Run lint, typecheck, tests and the UI build |
| `npm run build` | Build the app and the installer for the current platform (`tauri build`) |
| `npm run tauri:vite` | Serve only the UI in a browser, without the app around it |
| `npm run tauri:vite:build` | Build only the UI into `dist-tauri/` |
| `npm run benchmark:ocr` | Run the Tesseract benchmark (10 iterations) |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Run the Rust tests |

`npm run tauri:dev` and `npm run tauri:build` are the same as `npm run dev` and `npm run build`.

### Libraries and frameworks

`npm ci` installs the JavaScript packages; Cargo downloads the Rust crates on the first build.

| Area | Package | Role |
| --- | --- | --- |
| Desktop | Tauri 2, `tauri-plugin-global-shortcut`, `-autostart`, `-single-instance` | Windows, tray, capture shortcut, start with system, one running copy |
| Native, macOS | Swift: ScreenCaptureKit, Vision, AppKit | Screen capture, text recognition, overlay panels |
| Native, Windows | GDI (`windows` crate) | Screen capture |
| Network | `reqwest` (rustls), `tokio` | API models and translation |
| Credentials | `keyring` | Keychain and Credential Manager |
| UI | React 18, React DOM | Main interface and capture overlay |
| OCR, Windows | `tesseract.js` 7 | Text recognition in a web worker |
| Build | Vite 6 | UI bundle |
| Language | TypeScript 5.7, Rust | UI and shared code; the app core |
| Quality | ESLint 9, TypeScript ESLint | Linting and correctness checks |
| Tests | Node.js test runner, `cargo test` | Tests without a separate runner dependency |

No local Tesseract installation is needed. On Windows the first OCR run downloads its worker, core
and selected language data from the Tesseract CDN, then caches them.

---

## 3. Install the packaged app

OCR7 is free and is not code-signed, so both systems warn on the first launch. The steps below get
past the warnings.

### Windows

1. Build or obtain `OCR7_2.0.0_x64-setup.exe` (see [Use this repository](#2-use-this-repository)).
2. Run the installer. It installs for the current user and adds OCR7 to the Start menu.

Windows SmartScreen may show a warning. Choose **More info → Run anyway**.

### macOS (Apple Silicon, macOS 14 or later)

1. Build or obtain `OCR7_2.0.0_aarch64.dmg`.
2. Open the DMG and drag **OCR7** to **Applications**.
3. The app is not signed with an Apple Developer ID, so the first launch is blocked. Open
   **System Settings → Privacy & Security** and select **Open Anyway**. Or remove the quarantine
   flag:

```sh
xattr -dr com.apple.quarantine /Applications/OCR7.app
```

4. On the first capture, allow **Screen Recording** in
   **System Settings → Privacy & Security → Screen & System Audio Recording**, then quit and reopen
   OCR7.

On macOS, closing the window keeps OCR7 in the menu bar. Quit from the menu bar icon or with
**Cmd+Q**. After an update, macOS may ask for Screen Recording permission and keychain access again.
Because the app is unsigned, macOS treats each update as a new app: if Screen Recording is on but
capture still fails, quit OCR7, remove **OCR7** from the Screen Recording list with **−** (or run
`tccutil reset ScreenCapture com.ocr7.desktop`), then open OCR7 and allow it again.

---

## 4. Use the app

### Quick start

1. Click the **capture** button and drag over the area to read. Or click **upload** to open an image, or drag an image file onto the window.
2. Choose up to three **languages** and a **model** in the control bar.
3. The text appears in the result area. Edit it if needed.
4. Click **copy**, or click **Translate**.

### Main window

| Area | What it does |
| --- | --- |
| Header | Window buttons, **History** (clock) and **Settings** |
| Control bar | Languages (up to three), model |
| Result area | Editable recognized text, **clean up** and copy buttons |
| Action bar | Copy, case formatting, **Translate** |

Raw OCR text and your edits are kept separate. Copy and case formatting use the edited text.

### Settings

| Section | Options |
| --- | --- |
| General tab | **Shortcut**, **Copy text automatically**, **Clean up text automatically**, **Close window after copy**, **Save recent results**, translation (target language, engine, model), **Start with system** |
| Model tab | Add, edit, delete API models. Badges: **In use**, **No key** |

Deleting the selected model switches back to the built-in OCR (Apple Vision or Tesseract).

The **History** button in the header lists the saved results: click one to show it in the result box, or copy or delete it.

### Capture shortcut and hidden mode

The capture shortcut selects a region from any application. The default is `Ctrl+Alt+Shift+C`
(`Cmd+Option+Shift+C` on macOS). Once the region is selected, the window always opens, whether OCR7
was hidden in the tray or already open, so the text can be read and edited. Cancelling the selection
with `Esc` keeps a hidden OCR7 hidden.

To change the shortcut, open **Settings**, click the shortcut and press the new combination. It needs
at least two modifier keys, and OCR7 saves it only after the operating system accepts it. If another
application already uses the combination, the previous shortcut stays active. OCR7 cannot detect a
shortcut that another application only handles while it is focused.

### Translation

| Engine | Notes |
| --- | --- |
| MyMemory (default) | Free, no key, about 5,000 characters per day |
| API model | Uses a saved OpenAI, Gemini, Claude, OpenRouter, Groq or DeepSeek model. Uses that provider's quota |

Text is sent to the chosen service only when you click **Translate**.

### Add an API model

Open **Settings → API Models → Add New**. Two tabs are available.

#### Providers (recommended)

1. Pick a provider: OpenAI, Gemini, Claude, Mistral, OpenRouter, Groq, DeepSeek, Google Vision or
   OCR.space.
2. Optionally change the **Name**.
3. Paste the **API key**.
4. Click **Test**. A small image (`OCR7 TEST 123`) is sent; this may use your quota.
5. Click **Add Provider**.

#### Advanced cURL (custom APIs)

Use this when the service is not in the Providers list.

**Step 1. Provide a request**

Paste a cURL command from the provider's docs and click **Parse cURL**, or start from a template.
Put an image placeholder where the image belongs:

| Placeholder | Becomes |
| --- | --- |
| `{{base64}}` | Image bytes as Base64, no prefix |
| `{{file}}` or `{{img}}` | Full data URL with MIME type |
| `{{mime}}` | Image type, e.g. `image/png` |

Example:

```sh
curl https://api.example.com/v1/ocr \
  -H "Authorization: Bearer YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"image": "{{base64}}"}'
```

Supported: one URL, `-X`, `-H`, `-d` / `--data*`, `-u`, `-L`, quoted values, line continuation.
Rejected: `-F`, `-T`, `-K`, `@file`, `--data-urlencode`, multiple URLs, unknown options. Nothing is
executed and no local file is read. For file upload, choose **multipart** in step 2.

**Step 2. Review and adjust**

| Block | Settings |
| --- | --- |
| Request | Method and URL. Key type: Bearer, Custom header, Basic, or none. Image delivery: JSON body, multipart file, or raw bytes |
| Response | JSON or plain text. **Path to the text** (dot path, number for list index, `*` for all) |
| Advanced options | Extra headers, extra secrets (`{{secret.NAME}}`), async polling |

Common response paths:

| Service | Path |
| --- | --- |
| OpenAI, Groq | `choices.0.message.content` |
| Claude | `content.*.text` |
| Gemini | `candidates.0.content.parts.*.text` |
| Mistral OCR | `pages.*.markdown` |
| OCR.space | `ParsedResults.*.ParsedText` |

Async polling needs: where the job URL comes from (header or JSON path), the status field, the
success and failure values, interval (250–30000 ms) and max attempts (1–240). Polling stays on the
same origin as the submit URL.

**Step 3. Test and save**

Click **Test** to try the unsaved configuration, then **Save Model**. A name and URL are required.

Limits: image up to 20 MB, response up to 10 MB, 60-second timeout.

Keys and secrets are kept in the system credential store and never shown again; editing a model only
shows whether a key is stored.

### Where data is stored

| Platform | Path |
| --- | --- |
| Windows | `%APPDATA%\com.ocr7.desktop` |
| macOS | `~/Library/Application Support/com.ocr7.desktop` |

Files: `settings.json` (settings), `models.json` (models, without keys) and `history.json` (recent
results as plain text, only when history is on). Keys and secrets are in the system credential store
under the name `com.ocr7.desktop`. To reset, quit the app, delete the folder and remove the
`com.ocr7.desktop` entries in Keychain Access or Credential Manager.

A development run (`npm run dev`) uses the same folder and credentials as the installed app.

---

## 5. Developer guide

### Project layout

```mermaid
flowchart TB
    UI[React UI] <-->|window.ocr7| BRIDGE[tauriBridge.ts]
    BRIDGE <-->|commands and events| CORE[Rust core]
    UI --> OCR[Tesseract worker, Windows]
    CORE --> NATIVE[Native services]
    NATIVE --> MAC[macOS: ScreenCaptureKit, Vision, panels]
    NATIVE --> WIN[Windows: GDI capture]
    CORE --> NET[OCR and translation APIs]
    CORE --> STORE[JSON stores + system credential store]
    SHARED[shared/: contracts, validation, templates] --- UI
```

```
src/            React UI
  platform/       tauriBridge.ts: window.ocr7 on top of Tauri commands and events
  components/     Header, ControlBar, ResultArea, ActionBar, SettingsModal...
  features/       pure state for OCR results and translations
  services/       OCR runner (Apple Vision through Rust, or Tesseract) and job management
  overlay/        the capture overlay page
shared/         TypeScript used by the UI: types, validation, settings, history, provider templates
src-tauri/      the app core in Rust
  src/main.rs     windows, tray, capture flow, stores, command registration
  src/api.rs      API model requests; extraction.rs reads the text from responses
  src/models.rs   saved models; credentials.rs keeps their keys in the system store
  src/translate.rs  MyMemory and API model translation
  src/hotkey.rs, autostart.rs, store_check.rs, native.rs
  native/macos.swift  ScreenCaptureKit, Vision, overlay panels, window buttons
  capabilities/   what the pages may call
tests/          Node test runner, all external calls mocked
scripts/        benchmarks and contrast checks
imgs/           icons (Windows .ico, macOS .icns, menu bar templates)
```

### Where to change things

| Task | Location |
| --- | --- |
| Add a provider | `shared/providerTemplates.ts` and `tests/providerTemplates.test.mjs` |
| Change translation | `shared/translation.ts`, `src-tauri/src/translate.rs` (a Rust test checks that both list the same languages) |
| Add a setting | `shared/contracts.ts`, `shared/settings.ts`, `shared/validation.ts`, `src-tauri/src/store_check.rs` |
| Add a platform call | `PlatformAPI` in `shared/contracts.ts`, `src/platform/tauriBridge.ts`, a `#[tauri::command]` registered in `src-tauri/src/main.rs` |
| Change the settings UI | `src/components/SettingsModal.tsx` |
| Change the capture shortcut | `shared/hotkey.ts`, `src-tauri/src/hotkey.rs` |
| Change text cleanup | `shared/textCleanup.ts` |
| Change the history | `shared/history.ts`, `src/platform/tauriBridge.ts`, `src-tauri/src/store_check.rs` |
| Change capture or OCR on macOS | `src-tauri/native/macos.swift`, `src-tauri/src/native.rs` |

### Rules

- The page is not trusted: Rust checks every input again, even when the UI already validated it in
  `shared/validation.ts`.
- Model and API commands accept only the main window; the capture overlays may not call them.
- Credentials stay in Rust and the system credential store; they are never sent to the page.
- Keep the content security policy in `tauri.conf.json` tight; add a source only when a feature
  needs it.
- Long jobs (OCR, API, translation) must be cancellable and must drop stale results.
- Never log images, OCR text, keys or full URLs.
- Keep `overlay.html` as a separate input in `vite.tauri.config.ts`.
- Every event subscription needs a disposer.

### Platform notes

| Area | macOS | Windows |
| --- | --- | --- |
| Text recognition | Apple Vision, through Rust | Tesseract in the UI |
| Screen capture | ScreenCaptureKit; needs Screen Recording permission | GDI; works across displays with different scaling |
| Capture overlay | A panel per display that also appears over fullscreen apps | A window per display |
| Window buttons | System buttons, centred by `native/macos.swift` | Drawn by the header |
| Tray | Menu bar icon (`imgs/trayTemplate@2x.png`); a click opens the menu | `imgs/tray-windows.png`; a click shows or hides the window, the right button opens the menu |
| Start with system | Launch agent `com.ocr7.desktop` | Registry entry `com.ocr7.desktop` |
| Credentials | Keychain | Credential Manager |
| Signing | Ad hoc only | None |

- The header reads `window.ocr7.platform` to hide its own window buttons on macOS.
- On macOS the overlay window becomes a panel before its web view is attached; changing it afterwards
  crashes.
- Icons: `imgs/icon-macos.svg` is the source of `imgs/icon.icns`, which `src-tauri/icons/icon.icns`
  copies; the Windows build embeds `imgs/icon.ico`.

### Continuous integration

| Workflow | Trigger | What it does |
| --- | --- | --- |
| `Checks` | push, pull request (`main`, `tauri-spike`), manual | Lint, typecheck, JS tests, the UI build and Rust tests on Windows and macOS |
| `Package Windows` | manual | Builds the NSIS installer as an artifact |
| `Package macOS` | manual | Builds the arm64 DMG as an artifact |

Packaging workflows never publish a release.

### Roadmap

- Auto-update with the Tauri updater plugin and releases on GitHub.
- A universal macOS build if Intel Macs should be supported.

Up to v1.3.0, OCR7 was built with Electron. Version 2.0.0 replaced it with Tauri and does not read
data from the Electron build.

---

## 6. License

MIT. See [LICENSE](LICENSE).
