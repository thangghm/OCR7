# OCR7

**English** | [Tiếng Việt](README.vi.md)

## Summary

OCR7 is a desktop application for Windows and macOS for extracting text from a selected screen region or an
image file. Recognition runs locally with Tesseract by default. Optionally, images can be sent to
an OCR API or a vision-capable AI model (OpenAI, Gemini, Claude, Mistral, DeepSeek and others)
using a user-supplied API key. Recognized text can be edited, copied and translated.

| Item | Detail |
| --- | --- |
| Platform | Windows; macOS on Apple Silicon (arm64) |
| Stack | Electron, React, Vite, TypeScript |
| Default OCR engine | Tesseract (`tesseract.js`, runs in a web worker) |
| Optional OCR engines | Custom API models: provider templates or a user-defined HTTP request |
| Translation | MyMemory (default) or a saved API model |
| Credential storage | Encrypted with the operating system's `safeStorage` |
| License | MIT |

This document has two parts:

| Part | Audience | Contents |
| --- | --- | --- |
| [Part 1: User guide](#part-1-user-guide) | People using the application | Interface, basic workflow, settings, adding an API model, translation, data location |
| [Part 2: Developer guide](#part-2-developer-guide) | People modifying the code | Setup, project layout, change locations, development rules, commands, CI |

---

## Part 1: User guide

### Requirements

- Windows, or macOS on an Apple Silicon Mac.
- Internet access on the first Tesseract run. Worker, core and language data are downloaded from a
  CDN and cached after a successful download. Fully offline first use is not supported.
- Internet access whenever an API model or an online translation engine is used.

### Installing on macOS

The macOS build is distributed as `OCR7-<version>-arm64.dmg`. It is not signed with an Apple
Developer ID, so Gatekeeper blocks the first launch.

1. Open the DMG and drag **OCR7** to **Applications**.
2. Open OCR7. When macOS reports that it cannot verify the app, close the dialog, open
   **System Settings → Privacy & Security**, and select **Open Anyway** next to the OCR7 message.
   Alternatively, run `xattr -dr com.apple.quarantine /Applications/OCR7.app` in Terminal.
3. The first capture asks for **Screen Recording** permission. Enable OCR7 in
   **System Settings → Privacy & Security → Screen Recording**, then quit and reopen OCR7. Until the
   permission is granted, capture shows an error and opens that settings page instead.

On macOS the window uses the native close and minimize buttons at the top left. Closing the window
keeps OCR7 running in the menu bar; quit from the menu bar icon or with **Cmd+Q**.

Each new unsigned build has a different code identity. After installing an update, macOS may ask
again for Screen Recording permission and for access to the OCR7 key in the keychain.

### Interface overview

| Area | Purpose |
| --- | --- |
| Header | Window controls and access to **Settings**. |
| Control bar | Capture and image upload buttons, language selector, model selector. |
| Result area | Recognized text. The text is editable. |
| Action bar | Copy, case formatting and **Translate**. |
| Settings dialog | General options, translation engine, and API model management. |

### Basic workflow

1. Select the capture button and drag over the screen region to read. Alternatively, use the
   upload button to open an image file.
2. Select a recognition language and a model in the control bar. The model list contains the
   built-in Tesseract engine and any API models that have been added.
3. The recognized text appears in the result area. Edit it if needed, then copy it.
4. Select **Translate** to translate the text. The target language and engine are configured in
   **Settings**.

Raw OCR output and user edits are kept separately. Case formatting and the copied text are derived
from the edited text.

### Settings dialog

| Section | Options |
| --- | --- |
| General | **Start with system** launches the app at sign-in. **Close window after copy** hides the window after text is copied. |
| Translation | Target language, engine (MyMemory or API model) and, for the API model engine, the model to use. |
| API Models | List of saved models, with add, edit and delete actions. Each entry shows its endpoint host, an **In use** badge when selected, and a **No key** badge when no credential is stored. |

Deleting the model that is currently selected switches the app back to Tesseract.

### Adding an API model

Open **Settings → API Models → Add New**. The form has two tabs: **Providers** and
**Advanced cURL**. Use **Providers** when the service is listed; use **Advanced cURL** for any
other HTTP API.

#### Providers tab

1. Select a provider: OpenAI, Gemini, Claude, Mistral, OpenRouter, Groq, DeepSeek, Google Vision
   or OCR.space.
2. Optionally change the **Name**. It defaults to the provider name.
3. Enter the API key.
4. Select **Test**. The app sends a small generated image containing `OCR7 TEST 123` to the
   provider and reports the duration and recognized text. The request may count against the
   provider's usage.
5. Select **Add Provider**.

The request format, endpoint and model are defined by the provider template and are shown read-only
in the provider panel.

#### Advanced cURL tab

Use this tab to connect an OCR API that has no template. The form has two steps.

##### Step 1: provide a request

Either:

- paste a cURL command from the provider's documentation and select **Parse cURL**, or
- select one of the listed templates (for example a multipart upload) as a starting point.

Place an image placeholder in the request body where the image data belongs:

| Placeholder | Replaced with |
| --- | --- |
| `{{base64}}` | Image bytes encoded as Base64, without a prefix. |
| `{{file}}` or `{{img}}` | Complete data URL, including the MIME type. |
| `{{mime}}` | Image MIME type, for example `image/png`. |

Placeholders are case-insensitive. A **Model name** is required before the model can be saved.

Supported cURL syntax:

- one HTTP or HTTPS URL, given directly or with `--url`
- method (`-X`, `--request`), headers (`-H`), inline data (`-d`, `--data`, `--data-raw`,
  `--data-binary`), Basic credentials (`-u`), and `-L`
- quoted values and backslash line continuation

Not supported, and rejected with an error: `-F`/`--form`, `-T`, `-K`, `@file` values,
`--data-urlencode`, multiple URLs and unknown options. The importer never reads local files or
executes the command. For file uploads, use the multipart option described below.

##### Step 2: review the parsed request

After parsing, the form shows a **Request ready** state with the following sections. **Start over**
returns to step 1.

**1. Request**

| Field | Description |
| --- | --- |
| Method and URL | HTTP method (GET, POST, PUT, PATCH, DELETE) and endpoint URL. |
| API key | Authorization type: **Bearer token**, **Custom header** (with header name, e.g. `x-api-key`), **Basic auth**, or **No key**. For Basic auth, enable *Value is already Base64 encoded* if the value is pre-encoded. An existing stored key can be kept, replaced or removed. |
| How the image is sent | **Inside a JSON body** sends the body template with the placeholder substituted. **As an uploaded file (multipart form)** sends the image in the named file field, plus optional text fields. **As raw image bytes** sends the image as the whole request body. |

**2. Response**

| Field | Description |
| --- | --- |
| What the API returns | **JSON** (select the field containing the text) or **Plain text**. |
| Path to the text | Dot-separated path into the JSON response. Use a number for a list index and `*` for all items. Leave empty to auto-detect. |

Common paths:

| Service | Path |
| --- | --- |
| OpenAI, Groq | `choices.0.message.content` |
| Claude | `content.*.text` |
| Gemini | `candidates.0.content.parts.*.text` |
| Mistral OCR | `pages.*.markdown` |
| OCR.space | `ParsedResults.*.ParsedText` |

**3. Advanced options** (collapsed section)

| Option | Description |
| --- | --- |
| Extra headers | Additional request headers. Values may reference secrets as `{{secret.NAME}}`. |
| Extra secrets | Named credentials stored encrypted, referenced as `{{secret.NAME}}` in the URL, headers or body. Each has a name, a label and an encoding (**Raw**, **Bearer** or **Basic**). |
| Result delivery | **Instant**: the response contains the text. **Async**: submit a job, then poll until it completes. |

Async options:

| Field | Description |
| --- | --- |
| Job URL source | Take the polling URL from a response header or from a JSON path in the response body, and the header name or path. |
| Status field | JSON path of the job status. |
| Done / Failed values | Comma-separated status values treated as success or failure. |
| Interval and attempts | Polling interval (250–30000 ms) and maximum attempts (1–240). |

Polling stays on the same origin as the submit URL.

##### Test and save

- **Test** runs the current, unsaved configuration with a synthetic image. The result is shown on
  the button and below it. It is hidden automatically when the configuration changes afterwards.
- **Save Model** requires a model name and a URL. When editing an existing model, the button reads
  **Update Model**.

Limits: images up to 20 MB, responses up to 10 MB, 60-second timeout including reading the
response body.

Example: a JSON API

```sh
curl https://api.example.com/v1/ocr \
  -H "Authorization: Bearer YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"image": "{{base64}}"}'
```

After parsing, set **Path to the text** to the field that holds the recognized text, run **Test**,
then save.

#### Credential handling

API keys and extra secrets are encrypted with the operating system's `safeStorage`. They are not
returned to the user interface; editing a model shows only whether a key is stored.

### Translation

| Engine | Notes |
| --- | --- |
| MyMemory (default) | No key required. Limited to roughly 5,000 characters per day. |
| API model | Uses a saved OpenAI, Gemini, Claude, OpenRouter, Groq or DeepSeek model. Consumes that provider's quota. |

OCR text is sent to the selected service only when **Translate** is used.

### Data location

Installed app data is stored in `%APPDATA%\ocr7-app` on Windows and in
`~/Library/Application Support/ocr7-app` on macOS. It contains `config.json` (settings) and
`api-models.json` (models, with encrypted credentials). To reset, close the app and delete the
folder.

---

## Part 2: Developer guide

### Development setup

Requirements: Windows or macOS, and Node.js 24.x (pinned in `.nvmrc`). macOS packaging requires an
Apple Silicon Mac with the Xcode command line tools (`codesign`).

```sh
git clone https://github.com/thangghm/OCR7.git
cd OCR7
git checkout V1.2
npm ci
npm run electron:dev
```

The Electron app starts together with the Vite dev server.

### Project layout

```
electron/   main process: windows, capture, IPC, API calls, model storage
  services/   APIServiceMain, TranslationServiceMain, ModelRepository...
  ipc/        IPC channel registration and sender checks
shared/     logic shared by main and UI (types, validation, provider templates)
src/        React UI
  components/ Header, ControlBar, ResultArea, ActionBar, SettingsModal...
  features/   pure state for OCR results and translations
  services/   Tesseract runner and job management
tests/      Node test runner; all external calls mocked
scripts/    packaging and benchmarks
```

### Common change locations

| Task | Location |
| --- | --- |
| Add a provider to the Providers tab | `shared/providerTemplates.ts` and `tests/providerTemplates.test.mjs` |
| Change translation languages or behavior | `shared/translation.ts`, `electron/services/TranslationServiceMain.ts` |
| Add a setting | `shared/contracts.ts`, `shared/validation.ts`, defaults in `electron/main.ts` |
| Add an IPC channel | `electron/ipc/registerAppIpc.ts` and `electron/preload.ts` |
| Change the settings UI | `src/components/SettingsModal.tsx` |

### Development rules

- All data sent from the renderer to the main process is validated in `shared/validation.ts`.
- `nodeIntegration` stays disabled. `contextIsolation` is enabled and only `window.electron` is exposed.
- `electron-store` is used in the main process only.
- Long-running work (OCR, API calls, translation) must be cancellable and must discard stale
  results when a newer job starts.
- Images, OCR text, keys and full URLs are not logged.
- `overlay.html` is a separate input in `vite.config.ts` (capture selection window) and must remain.

### Commands

| Command | Description |
| --- | --- |
| `npm run electron:dev` | Run the app in development mode |
| `npm run check` | Lint, typecheck, tests and bundle build; run before pushing |
| `npm test` | Tests only |
| `npm run lint` | ESLint, zero warnings allowed |
| `npm run typecheck` | TypeScript check for the UI and main process |
| `npm run build:app` | Build bundles without an installer |
| `npm run build` | Build and create the installer for the current platform in `release/`: the NSIS installer on Windows, the arm64 DMG on macOS |

### Continuous integration

The `Checks` GitHub Actions workflow runs the same steps as `npm run check` on Windows and macOS.
`Package Windows` and `Package macOS` are triggered manually and only produce an installer artifact;
they do not publish a release. GitHub only offers a manually triggered workflow once its file exists
on the default branch, so `Package macOS` becomes available after this branch is merged into `main`.

### macOS notes

- Platform differences live in `electron/main.ts` behind `process.platform` checks, and the header
  reads `window.electron.platform` to hide its own window buttons. Windows behavior is unchanged.
- The capture overlay does not use native fullscreen on macOS, because that would open a separate
  Space per display. It is sized to the display bounds as an always-on-top panel instead.
- `scripts/afterPack.cjs` re-signs the packaged app ad hoc and verifies the signature. Apple Silicon
  does not launch an app whose signature was invalidated by packaging.
- Icon sources: `imgs/icon-macos.svg` is the artwork for `imgs/icon.icns`. The menu bar uses
  `imgs/trayTemplate.png` and `imgs/trayTemplate@2x.png`, which macOS tints to match the menu bar.

### Development data location

A development run stores data in `%APPDATA%\ocr7-app-dev` (macOS:
`~/Library/Application Support/ocr7-app-dev`), separate from the installed app, so
models added during development do not appear in the installed application.

---

## License

MIT. See [LICENSE](LICENSE).
