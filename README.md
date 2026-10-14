<div align="center">

# OCR7

Capture a screen region, extract the text, edit it, copy it, translate it.

**English** · [Tiếng Việt](README.vi.md)

![Version](https://img.shields.io/badge/version-1.2.5-blue)
![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20(Apple%20Silicon)-lightgrey)
![License](https://img.shields.io/badge/license-MIT-green)

</div>

## Contents

- [Overview](#overview)
- [1. Install](#1-install)
- [2. Use the app](#2-use-the-app)
- [3. Use this repository](#3-use-this-repository)
- [4. Developer guide](#4-developer-guide)
- [License](#license)

## Overview

OCR7 is a desktop app built with Electron and React. It reads text locally with Tesseract by
default. Optionally, it sends images to an OCR API or a vision AI model (OpenAI, Gemini, Claude,
Mistral, DeepSeek and others) with your own API key.

| | |
| --- | --- |
| Version | 1.2.5 |
| Platforms | Windows (x64), macOS (Apple Silicon, arm64) |
| Default OCR | Tesseract (`tesseract.js`) |
| Optional OCR | API models: provider templates or a custom HTTP request |
| Translation | MyMemory (free) or a saved API model |
| Key storage | Encrypted with the OS (`safeStorage`) |

> **Internet note:** the first Tesseract run downloads language data from a CDN and caches it.
> API models and online translation always need internet.

---

## 1. Install

### Windows

1. Build or obtain `OCR7 Setup 1.2.5.exe` (see [Build an installer](#build-an-installer)).
2. Run the installer. It installs per user and creates Desktop and Start Menu shortcuts.

The installer is not code-signed, so Windows SmartScreen may show a warning. Choose
**More info → Run anyway**.

### macOS (Apple Silicon)

1. Build or obtain `OCR7-1.2.5-arm64.dmg`.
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

## 2. Use the app

### Quick start

1. Click the **capture** button and drag over the area to read. Or click **upload** to open an image.
2. Choose a **language** and a **model** in the control bar.
3. The text appears in the result area. Edit it if needed.
4. Click **copy**, or click **Translate**.

### Main window

| Area | What it does |
| --- | --- |
| Header | Window buttons and **Settings** |
| Control bar | Capture, upload, language, model |
| Result area | Editable recognized text |
| Action bar | Copy, case formatting, **Translate** |

Raw OCR text and your edits are kept separate. Copy and case formatting use the edited text.

### Settings

| Section | Options |
| --- | --- |
| General | **Start with system**, **Close window after copy** |
| Translation | Target language, engine (MyMemory or API model), model |
| API Models | Add, edit, delete models. Badges: **In use**, **No key** |

Deleting the selected model switches back to Tesseract.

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

Files: `config.json` (settings) and `api-models.json` (models, encrypted keys). To reset, close the
app and delete the folder.

---

## 3. Use this repository

### Requirements

- Git
- Node.js 24.x (version pinned in `.nvmrc`)
- Windows, or an Apple Silicon Mac (Xcode command line tools are needed to package for macOS)

### Get the code

```sh
git clone https://github.com/thangghm/OCR7.git
```

```sh
cd OCR7
```

### Install dependencies

```sh
npm ci
```

### Run in development

```sh
npm run electron:dev
```

### Run the checks

```sh
npm run check
```

### Build an installer

```sh
npm run build
```

The output goes to `release/`: the NSIS installer on Windows, the arm64 DMG on macOS. Each platform
builds its own installer.

### Branches

| Branch | Purpose |
| --- | --- |
| `main` | Default branch. Windows and macOS code, version 1.2.5 |
| `V1.2`, `V1.2-macos` | Earlier working branches, already merged into `main` |

---

## 4. Developer guide

### Project layout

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

## License

MIT. See [LICENSE](LICENSE).
