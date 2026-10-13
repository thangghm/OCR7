# OCR7

**English** | [Tiếng Việt](README.vi.md)

Grab a region of your screen, pull the text out, tweak it, copy it. Translate it too if you like.

OCR7 is a Windows desktop app built with Electron and React. Out of the box it reads text with
Tesseract running inside the app. When you want better accuracy you can plug in an OCR API or an
AI vision model (OpenAI, Gemini, Claude, Mistral, DeepSeek...) using your own key.

## Run it in two minutes

You need Windows and Node.js 24 (the `.nvmrc` file pins it; `nvm use` works).

```sh
git clone https://github.com/thangghm/OCR7.git
cd OCR7
git checkout V1.2
npm ci
npm run electron:dev
```

The app starts together with Vite, so edits show up right away.

> The first Tesseract run needs internet: it downloads language data from a CDN and caches it
> afterwards. Don't promise users fully offline use yet.

## Using the app

1. Click the capture button (blue crop icon) and drag over the area to read, or click the upload
   button to open an image.
2. Pick a language and a model in the top bar (Tesseract, or an API model you added).
3. The text lands in the result box. Edit it if needed, then hit copy.
4. Press **Translate** to translate it. Change the target language and engine in **Settings**.

### Adding an API model

Go to **Settings → Add New**. Two ways:

- **Providers**: choose OpenAI, Gemini, Claude, Mistral, OpenRouter, Groq, DeepSeek, Google
  Vision or OCR.space, paste the API key and you're done. Hit **Test** before saving.
- **Advanced cURL**: paste the cURL example from a provider's docs and the app picks up the URL,
  headers and key. Put `{{base64}}` or `{{file}}` where the image should go.

API keys are encrypted with the OS `safeStorage` and are never sent back to the UI.

### Translation

- **MyMemory** (default): free, no key, roughly 5,000 characters per day.
- **API model**: translate with an OpenAI/Gemini/Claude/OpenRouter/Groq/DeepSeek model you already
  added. Better quality, but it uses that provider's quota.

OCR text is sent to the service you picked, and only when you press Translate.

## Where things live

```
electron/   main process: windows, capture, IPC, API calls, model storage
  services/   APIServiceMain, TranslationServiceMain, ModelRepository...
  ipc/        IPC channel registration and sender checks
shared/     logic shared by main and UI (types, validation, provider templates)
src/        React UI
  components/ Header, ControlBar, ResultArea, ActionBar, SettingsModal...
  features/   pure state for OCR results and translations
  services/   Tesseract runner and job management
tests/      Node test runner; everything mocked, no real API calls
scripts/    packaging and benchmarks
```

Places you'll touch most:

| I want to... | Edit |
| --- | --- |
| Add a provider to the Providers tab | `shared/providerTemplates.ts` (plus a test in `tests/providerTemplates.test.mjs`) |
| Change translation languages or behavior | `shared/translation.ts`, `electron/services/TranslationServiceMain.ts` |
| Add a new setting | `shared/contracts.ts`, `shared/validation.ts`, defaults in `electron/main.ts` |
| Add a new IPC channel | `electron/ipc/registerAppIpc.ts` and `electron/preload.ts` |
| Tweak the settings UI | `src/components/SettingsModal.tsx` |

## A few house rules

- Everything the renderer sends to main must be validated in `shared/validation.ts`. Never trust the UI.
- Keep `nodeIntegration` off. The app uses `contextIsolation` and only exposes `window.electron`.
- `electron-store` is main-process only.
- Long-running work (OCR, API calls, translation) must be cancellable and must drop stale results
  when a newer job starts.
- Never log images, OCR text, keys or full URLs.
- `overlay.html` is a separate input in `vite.config.ts` (the capture selection window). Don't remove it.

## Handy commands

| Command | What it does |
| --- | --- |
| `npm run electron:dev` | Run the app in dev mode |
| `npm run check` | Lint, typecheck, tests and bundle build. Run this before pushing |
| `npm test` | Tests only |
| `npm run lint` | ESLint, zero warnings allowed |
| `npm run typecheck` | TypeScript check for the UI and main process |
| `npm run build:app` | Build the bundles, no installer |
| `npm run build` | Build and create the Windows installer in `release/` |

The `Checks` GitHub Actions workflow runs the same steps as `npm run check`. `Package Windows` is
manual and only produces an installer artifact; it never publishes a release.

## Where data is stored

- Installed app: `%APPDATA%\ocr7-app`
- Dev run: `%APPDATA%\ocr7-app-dev` (kept separate, so models you add while developing don't leak into the installed app)

Inside you'll find `config.json` (settings) and `api-models.json` (models, with encrypted keys).
To reset, close the app and delete the matching folder.

## License

MIT. See [LICENSE](LICENSE).
