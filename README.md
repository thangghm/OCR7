<div align="center">

<img src="imgs/logo-wide.svg" alt="OCR7 logo" width="256">

# OCR7

**Capture a region. Extract text. Edit, copy, and translate.**

**English** · [Tiếng Việt](README.vi.md)

[![Version](https://img.shields.io/badge/version-2.0.0-0ea5e9?style=flat-square)](package.json)
![Node.js](https://img.shields.io/badge/Node.js-24.x-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-34-47848F?style=flat-square&logo=electron&logoColor=white)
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

OCR7 is a desktop app built with Electron and React. It reads text locally with Tesseract by
default. Optionally, it sends images to an OCR API or a vision AI model (OpenAI, Gemini, Claude,
Mistral, DeepSeek and others) with your own API key.

| | |
| --- | --- |
| Version | 2.0.0 |
| Platforms | Windows (x64), macOS (Apple Silicon, arm64) |
| Default OCR | Tesseract (`tesseract.js`) |
| Optional OCR | API models: provider templates or a custom HTTP request |
| Translation | MyMemory (free) or a saved API model |
| Key storage | Encrypted with the OS (`safeStorage`) |

> **Internet note:** the first Tesseract run downloads language data from a CDN and caches it.
> API models and online translation always need internet.

### ✨ Highlights

| | Feature | Details |
| --- | --- | --- |
| 📸 | Region capture | Select an area on any display, including multi-monitor layouts |
| 🖼️ | Image upload | Recognize text from an existing image, opened or dragged onto the window |
| 🔤 | Local OCR | Tesseract is the default engine; no API key required |
| 🔌 | OCR providers | Presets plus custom JSON, multipart, binary and polling APIs |
| ✍️ | Editable results | Raw OCR, user edits and errors stay separate |
| 🌐 | Translation | MyMemory or a compatible saved API model |
| 🔐 | Protected secrets | Credentials are encrypted with Electron `safeStorage` |
| ⛔ | Cancellation | Long-running jobs reject stale results |
| ⌨️ | Capture shortcut | Select a region from anywhere with `Ctrl+Alt+Shift+C` (`Cmd+Option+Shift+C` on macOS); change it in Settings |
| 🧹 | Text cleanup | Joins lines broken by the source layout and fixes spacing, with undo |
| 🗣️ | Several languages | Up to three OCR languages at once, shown as short tags such as `Vi-En-Kr` |
| 🕘 | History | Optional: the last 10 results (up to 50, set in Settings) as plain text, to copy again or delete |

```mermaid
flowchart LR
    A[📸 Capture region<br/>or upload image] --> B{Choose engine}
    B -->|Local| C[🔤 Tesseract]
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
| Windows x64 or macOS Apple Silicon | — | Supported build targets |

Recommended environment setup:

```powershell
# Windows — reopen the terminal after installing nvm-windows
winget install CoreyButler.NVMforWindows
nvm install 24
nvm use 24
```

```bash
# macOS — with Homebrew
brew install node@24 git
brew link --force --overwrite node@24
xcode-select --install  # required only for macOS packaging
```

Confirm that `node --version` prints `v24.x.x`, then clone, install, and run:

```bash
git clone https://github.com/thangghm/OCR7.git
cd OCR7
npm ci
npm run electron:dev
```

> Use `npm ci`, not `npm install`, for a reproducible install from `package-lock.json`.

Before submitting a change, run the complete fast check:

```bash
npm run check
```

Build the installer on its target operating system:

```bash
npm run build
```

Artifacts are written to `release/`: an NSIS `.exe` on Windows and an arm64 `.dmg` on macOS.

### Commands

| Command | Description |
| --- | --- |
| `npm run electron:dev` | Run Vite and Electron in development mode |
| `npm run lint` | Run ESLint with zero warnings allowed |
| `npm run typecheck` | Check the renderer and Electron/Vite TypeScript projects |
| `npm test` | Run mocked, offline tests with Node's test runner |
| `npm run build:app` | Build all app bundles without creating an installer |
| `npm run check` | Run lint, typecheck, tests and `build:app` |
| `npm run build` | Typecheck, bundle and package the current platform |
| `npm run benchmark:ocr` | Run the OCR benchmark (10 iterations) |
| `npm run benchmark:capture` | Run the Electron capture benchmark |
| `npm run test:packaging` | Validate packaging metadata |

### Libraries and frameworks

`npm ci` installs everything below; no JavaScript package needs to be installed globally.

| Area | Package | Role |
| --- | --- | --- |
| Desktop | Electron 34, `electron-store` | Windows, capture, tray, IPC and settings |
| UI | React 18, React DOM | Main interface and capture overlay |
| OCR | `tesseract.js` 7 | Local OCR in a web worker |
| Build | Vite 6, Vite Electron plugins | Renderer, main and preload bundles |
| Language | TypeScript 5.7 | Shared static types |
| Quality | ESLint 9, TypeScript ESLint | Linting and correctness checks |
| Packaging | `electron-builder`, `rcedit` | Windows NSIS and macOS DMG artifacts |
| Utilities | `cross-env`, `concurrently`, `wait-on` | Cross-platform development scripts |
| Tests | Node.js test runner | Tests without a separate runner dependency |

No local Tesseract installation is needed. The first OCR run downloads its worker, core and selected
language data from the Tesseract CDN, then caches them.

---

## 3. Install the packaged app

### Windows

1. Build or obtain `OCR7 Setup 2.0.0.exe` (see [Use this repository](#2-use-this-repository)).
2. Run the installer. It installs per user and creates Desktop and Start Menu shortcuts.

The installer is not code-signed, so Windows SmartScreen may show a warning. Choose
**More info → Run anyway**.

### macOS (Apple Silicon)

1. Build or obtain `OCR7-2.0.0-arm64.dmg`.
2. Open the DMG and drag **OCR7** to **Applications**.
3. The app is not signed with an Apple Developer ID, so the first launch is blocked. Open
   **System Settings → Privacy & Security** and select **Open Anyway**. Or remove the quarantine
   flag:

```sh
xattr -dr com.apple.quarantine /Applications/OCR7.app
```

4. On the first capture, allow **Screen Recording** in
   **System Settings → Privacy & Security → Screen Recording**, then quit and reopen OCR7.

On macOS, closing the window keeps OCR7 in the menu bar. Quit from the menu bar icon or with
**Cmd+Q**. After an update, macOS may ask for Screen Recording permission and keychain access again.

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

Deleting the selected model switches back to Tesseract.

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

Keys and secrets are encrypted by the OS and never shown again; editing a model only shows whether a
key is stored.

### Where data is stored

| Platform | Path |
| --- | --- |
| Windows | `%APPDATA%\ocr7-app` |
| macOS | `~/Library/Application Support/ocr7-app` |

Files: `config.json` (settings), `api-models.json` (models, encrypted keys) and `history.json` (recent results as plain text, only when history is on). To reset, close the
app and delete the folder.

---

## 5. Developer guide

### Project layout

```

```mermaid
flowchart TB
    UI[React renderer] <-->|typed bridge| PRE[Preload]
    PRE <-->|validated IPC| MAIN[Electron main]
    UI --> OCR[Tesseract worker]
    MAIN --> CAP[Desktop capture]
    MAIN --> NET[OCR / translation APIs]
    MAIN --> STORE[Settings + encrypted credentials]
    SHARED[Shared contracts + validators] --- UI
    SHARED --- PRE
    SHARED --- MAIN
```
electron/     main process: windows, capture, IPC, API calls, model storage
  services/     APIServiceMain, TranslationServiceMain, ModelRepository...
  ipc/          IPC channel registration and sender checks
shared/       code shared by main and UI: types, validation, provider templates
src/          React UI
  components/   Header, ControlBar, ResultArea, ActionBar, SettingsModal...
  features/     pure state for OCR results and translations
  services/     Tesseract runner and job management
tests/        Node test runner, all external calls mocked
scripts/      packaging and benchmarks
imgs/         icons (Windows .ico, macOS .icns, menu bar templates)
```

### Where to change things

| Task | Location |
| --- | --- |
| Add a provider | `shared/providerTemplates.ts` and `tests/providerTemplates.test.mjs` |
| Change translation | `shared/translation.ts`, `electron/services/TranslationServiceMain.ts` |
| Add a setting | `shared/contracts.ts`, `shared/validation.ts`, defaults in `electron/main.ts` |
| Add an IPC channel | `electron/ipc/registerAppIpc.ts`, `electron/preload.ts` |
| Change the settings UI | `src/components/SettingsModal.tsx` |
| Change the capture shortcut | `shared/hotkey.ts`, `electron/services/HotkeyManager.ts` |
| Change text cleanup | `shared/textCleanup.ts` |
| Change the history | `shared/history.ts`, `electron/services/HistoryRepository.ts` |

### Rules

- Validate everything the renderer sends in `shared/validation.ts`.
- Keep `nodeIntegration` off; `contextIsolation` on; expose only `window.electron`.
- `electron-store` is main process only.
- Long jobs (OCR, API, translation) must be cancellable and must drop stale results.
- Never log images, OCR text, keys or full URLs.
- Keep `overlay.html` as a separate input in `vite.config.ts`.
- Every IPC subscription needs a disposer.

### Commands

| Command | Description |
| --- | --- |
| `npm run electron:dev` | Run the app in development |
| `npm run check` | Lint, typecheck, tests, bundle build. Run before pushing |
| `npm test` | Tests only |
| `npm run lint` | ESLint, zero warnings |
| `npm run typecheck` | TypeScript check for UI and main process |
| `npm run build:app` | Build bundles, no installer |
| `npm run build` | Build bundles and the installer for the current platform |

### macOS notes

- Platform differences live in `electron/main.ts` behind `process.platform` checks. The header
  reads `window.electron.platform` to hide its own window buttons on macOS.
- On macOS the capture overlay is an always-on-top panel sized to each display, not native
  fullscreen (which would create a Space per display).
- `scripts/afterPack.cjs` re-signs the packaged app ad hoc and verifies it. Apple Silicon will not
  launch an app whose signature was invalidated by packaging.
- Icons: `imgs/icon-macos.svg` is the source of `imgs/icon.icns`. The menu bar uses
  `imgs/trayTemplate.png` and `imgs/trayTemplate@2x.png`.

### Tauri build (experimental)

A Tauri build lives next to the Electron one on the `tauri-spike` branch. It reuses the React UI
and replaces the Electron main process with Rust, so the macOS app is about 7 MB (a 3 MB DMG) instead
of about 120 MB. The Electron build (last release v1.3.0) is still the released app until the plan
below is done.

- Setup: [Rust](https://rustup.rs) (stable) and the Tauri prerequisites for your platform: Xcode
  Command Line Tools on macOS; Microsoft C++ Build Tools and WebView2 on Windows.
- Commands: `npm run tauri:dev` (development), `npm run tauri:build` (app and installer in
  `src-tauri/target/release/bundle/`). The UI is built with `vite.tauri.config.ts` into `dist-tauri/`.
- Layout: `src-tauri/src/main.rs` (windows, capture flow, commands), `hotkey.rs`,
  `native.rs` (operating-system services; Windows screen capture uses GDI). On macOS
  `native/macos.swift` does screen capture (ScreenCaptureKit), text recognition (Apple Vision) and
  the overlay panels.
  `src/platform/tauriBridge.ts` implements `window.electron` on top of Tauri, so the UI is unchanged.
- The app identifier is `com.ocr7.desktop` on both platforms: data lives in `%APPDATA%\com.ocr7.desktop` on Windows and `~/Library/Application Support/com.ocr7.desktop` on macOS, and credentials in the system store under the same name. It does not read data from the Electron app. The start-with-system entry keeps the Electron build's name, `com.ocr7.app`, so on Windows it replaces the Electron entry.

| Area | macOS | Windows |
| --- | --- | --- |
| Tray, capture shortcut, shortcut changes | Done | Done; the installer builds and was tried on one machine |
| Region capture on every display, over fullscreen apps | Done | Works at 100% and 150% scaling and on two displays with different scaling |
| Text recognition | Apple Vision | Tesseract in the UI, as in the Electron build |
| History | Done | Shared code |
| API models (saving, credentials, calling) | Builds; credentials are stored in the Keychain; not yet tried in the app | Done; credentials in Credential Manager |
| Translation (MyMemory, saved model) | Builds; not yet tried in the app | Done |
| Start with system, single instance | Done; the sign-in entry is a launch agent | Done |
| Auto-update | Not built (the Electron build has none either) | Not built (the Electron build has none either) |
| Importing settings, history, models and keys from the Electron app | Not ported | Not ported |
| Signing | Ad hoc only | None |

### Plan: retire the Electron build

Version 2.0.0 ships only the Tauri build. The Electron build stays at v1.3.0 and is then removed from
the repository. Electron v1.3.0 has no auto-update, so its users install 2.0.0 by hand.

**1. Must be done before 2.0.0 is released**

- [ ] Windows: build and try the app again after the identifier change to `com.ocr7.desktop`.
- [ ] macOS: try API models and translation in the app.
- [ ] Import from the Electron app on first start: settings, history and models from
  `%APPDATA%\ocr7-app` and `~/Library/Application Support/ocr7-app`. Credentials there are encrypted with
  Electron `safeStorage`; decide whether to decrypt them or to import models without keys and ask for
  them again.
- [ ] Windows installer: remove or replace the Electron install so the user does not end up with two
  OCR7 entries in Apps.
- [ ] Signing: Developer ID and notarization on macOS (without it the Screen Recording permission is
  lost after every update), and a code-signing certificate on Windows if SmartScreen warnings matter.
- [ ] CI: `Package Windows` and `Package macOS` build the Tauri installers; `Checks` builds and tests
  the Tauri app on both platforms.

**2. Remove Electron from the repository (after 2.0.0 is released)**

- [ ] Delete `electron/`, `vite.config.ts`, `scripts/afterPack.cjs`, `scripts/benchmark-capture.cjs`
  and the tests that only cover `electron/`.
- [ ] `package.json`: remove `main`, the `build` section, the `electron:dev` and `benchmark:capture`
  scripts, and the Electron packages (`electron`, `electron-builder`, `electron-store`,
  `vite-plugin-electron`, `vite-plugin-electron-renderer`, `rcedit`, `wait-on`); point the `build`
  script at `tauri build`.
- [ ] Rename `window.electron` in the UI to a neutral name and keep `src/platform/tauriBridge.ts` as
  the only implementation; keep `shared/`, which the UI uses.
- [ ] Rewrite this README for Tauri: badges, overview, libraries, install steps, data paths
  (`com.ocr7.desktop`) and the developer guide.
- [ ] Merge `tauri-spike` into `main`.

**3. After that**

- [ ] Auto-update with the Tauri updater plugin and signed releases on GitHub.
- [ ] A universal macOS build if Intel Macs should be supported.

### Continuous integration

| Workflow | Trigger | What it does |
| --- | --- | --- |
| `Checks` | push, pull request, manual | Lint, typecheck, tests and bundle build on Windows and macOS |
| `Package Windows` | manual | Builds the installer as an artifact |
| `Package macOS` | manual | Builds the arm64 DMG as an artifact |

Packaging workflows never publish a release.

### Development data

A development run stores data separately from the installed app, so models added while developing
do not appear in the installed app.

| Platform | Path |
| --- | --- |
| Windows | `%APPDATA%\ocr7-app-dev` |
| macOS | `~/Library/Application Support/ocr7-app-dev` |

---

## 6. License

MIT. See [LICENSE](LICENSE).
