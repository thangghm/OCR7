<div align="center">

<img src="imgs/logo-wide.svg" alt="Logo OCR7" width="256">

# OCR7

**Chụp vùng màn hình. Nhận dạng, chỉnh sửa, sao chép và dịch văn bản.**

[English](README.md) · **Tiếng Việt**

[![Phiên bản](https://img.shields.io/badge/version-2.0.0-0ea5e9?style=flat-square)](package.json)
![Node.js](https://img.shields.io/badge/Node.js-24.x-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-34-47848F?style=flat-square&logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-18-149ECA?style=flat-square&logo=react&logoColor=white)
![Nền tảng](https://img.shields.io/badge/Windows_x64_%7C_macOS_arm64-555?style=flat-square)
[![Giấy phép](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)](LICENSE)

</div>

## Mục lục

- [1. Tổng quan các tính năng](#1-tổng-quan-các-tính-năng)
- [2. Sử dụng repository](#2-sử-dụng-repository)
- [3. Cài ứng dụng đã đóng gói](#3-cài-ứng-dụng-đã-đóng-gói)
- [4. Hướng dẫn sử dụng phần mềm](#4-hướng-dẫn-sử-dụng-phần-mềm)
- [5. Hướng dẫn cho nhà phát triển](#5-hướng-dẫn-cho-nhà-phát-triển)
- [6. Giấy phép](#6-giấy-phép)

## 1. ✨ Tổng quan các tính năng

OCR7 là ứng dụng desktop viết bằng Electron và React. Mặc định, ứng dụng đọc chữ cục bộ bằng
Tesseract. Tuỳ chọn, ảnh có thể được gửi tới API OCR hoặc mô hình AI đọc ảnh (OpenAI, Gemini,
Claude, Mistral, DeepSeek và các dịch vụ khác) bằng API key của bạn.

| | |
| --- | --- |
| Phiên bản | 2.0.0 |
| Nền tảng | Windows (x64), macOS (Apple Silicon, arm64) |
| OCR mặc định | Tesseract (`tesseract.js`) |
| OCR tuỳ chọn | Model API: template nhà cung cấp hoặc yêu cầu HTTP tự định nghĩa |
| Dịch | MyMemory (miễn phí) hoặc model API đã lưu |
| Lưu key | Mã hoá bằng hệ điều hành (`safeStorage`) |

> **Lưu ý internet:** lần đầu chạy Tesseract sẽ tải dữ liệu ngôn ngữ từ CDN và cache lại. Model API
> và dịch trực tuyến luôn cần internet.

### ✨ Tính năng nổi bật

| | Tính năng | Chi tiết |
| --- | --- | --- |
| 📸 | Chụp vùng màn hình | Chọn vùng trên mọi màn hình, hỗ trợ nhiều màn hình |
| 🖼️ | Tải ảnh lên | Nhận dạng văn bản từ ảnh có sẵn, mở bằng nút upload hoặc kéo-thả vào cửa sổ |
| 🔤 | OCR cục bộ | Tesseract là engine mặc định, không cần API key |
| 🔌 | Nhà cung cấp OCR | Preset và API JSON, multipart, binary, polling tuỳ chỉnh |
| ✍️ | Sửa kết quả | Tách văn bản OCR gốc, nội dung đã sửa và lỗi |
| 🌐 | Dịch văn bản | MyMemory hoặc model API tương thích đã lưu |
| 🔐 | Bảo vệ secret | Credential được mã hoá bằng Electron `safeStorage` |
| ⛔ | Huỷ tác vụ | Tác vụ dài loại bỏ kết quả cũ sau khi huỷ |
| ⌨️ | Phím tắt chụp | Chọn vùng từ bất kỳ đâu bằng `Ctrl+Alt+Shift+C` (`Cmd+Option+Shift+C` trên macOS); đổi trong Settings |
| 🧹 | Dọn văn bản | Nối các dòng bị ngắt theo bố cục nguồn và sửa khoảng trắng, có hoàn tác |
| 🗣️ | Nhiều ngôn ngữ | Tối đa ba ngôn ngữ OCR cùng lúc, hiển thị dạng viết tắt như `Vi-En-Kr` |
| 🕘 | Lịch sử | Tuỳ chọn: 10 kết quả gần nhất (tối đa 50, chỉnh trong Settings) dạng văn bản, để copy lại hoặc xoá |

```mermaid
flowchart LR
    A[📸 Chụp vùng<br/>hoặc tải ảnh] --> B{Chọn engine}
    B -->|Cục bộ| C[🔤 Tesseract]
    B -->|Cloud| D[🔌 Model API]
    C --> E[✍️ Chỉnh sửa]
    D --> E
    E --> F[📋 Sao chép]
    E --> G[🌐 Dịch]
```

---

## 2. 🚀 Sử dụng repository

### Chuẩn bị môi trường

| Công cụ | Phiên bản | Mục đích |
| --- | --- | --- |
| [Git](https://git-scm.com/downloads) | Mới nhất | Tải và quản lý mã nguồn |
| [Node.js](https://nodejs.org/) | **24.x** | Runtime được cố định trong [`.nvmrc`](.nvmrc) |
| npm | Đi kèm Node.js | Cài package và chạy script |
| Windows x64 hoặc macOS Apple Silicon | — | Nền tảng build được hỗ trợ |

Nên dùng trình quản lý phiên bản Node:

```powershell
# Windows — mở terminal mới sau khi cài nvm-windows
winget install CoreyButler.NVMforWindows
nvm install 24
nvm use 24
```

```bash
# macOS — dùng Homebrew
brew install node@24 git
brew link --force --overwrite node@24
xcode-select --install  # chỉ cần khi đóng gói cho macOS
```

Xác nhận `node --version` trả về `v24.x.x`, sau đó tải, cài và chạy dự án:

```bash
git clone https://github.com/thangghm/OCR7.git
cd OCR7
npm ci
npm run electron:dev
```

> Dùng `npm ci` thay vì `npm install` để cài đúng phiên bản trong `package-lock.json`.

Chạy toàn bộ kiểm tra nhanh trước khi gửi thay đổi:

```bash
npm run check
```

Tạo bộ cài trên đúng hệ điều hành đích:

```bash
npm run build
```

Artifact nằm trong `release/`: bộ cài NSIS `.exe` trên Windows và `.dmg` arm64 trên macOS.

### Danh sách lệnh

| Lệnh | Chức năng |
| --- | --- |
| `npm run electron:dev` | Chạy Vite và Electron ở chế độ phát triển |
| `npm run lint` | Chạy ESLint, không chấp nhận warning |
| `npm run typecheck` | Kiểm tra TypeScript cho renderer và Electron/Vite |
| `npm test` | Chạy test offline bằng Node test runner; API ngoài được mock |
| `npm run build:app` | Build toàn bộ bundle nhưng không tạo bộ cài |
| `npm run check` | Chạy lint, typecheck, test và `build:app` |
| `npm run build` | Typecheck, build bundle và đóng gói nền tảng hiện tại |
| `npm run benchmark:ocr` | Chạy benchmark OCR với 10 vòng |
| `npm run benchmark:capture` | Chạy benchmark capture bằng Electron |
| `npm run test:packaging` | Kiểm tra metadata đóng gói |

### Library, framework và package

`npm ci` cài toàn bộ package bên dưới; không cần cài package JavaScript global.

| Nhóm | Library / framework | Vai trò |
| --- | --- | --- |
| Desktop | Electron 34, `electron-store` | Cửa sổ, capture, tray, IPC và settings |
| Giao diện | React 18, React DOM | UI chính và overlay chọn vùng |
| OCR | `tesseract.js` 7 | OCR cục bộ trong web worker |
| Build | Vite 6, các plugin Electron cho Vite | Build renderer, main và preload |
| Ngôn ngữ | TypeScript 5.7 | Kiểu dữ liệu dùng chung |
| Chất lượng | ESLint 9, TypeScript ESLint | Lint và kiểm tra lỗi |
| Đóng gói | `electron-builder`, `rcedit` | Bộ cài Windows NSIS và macOS DMG |
| Tiện ích | `cross-env`, `concurrently`, `wait-on` | Script phát triển đa nền tảng |
| Test | Node.js test runner | Không cần test framework riêng |

Không cần cài Tesseract vào máy. Lần OCR đầu tải worker, core và dữ liệu ngôn ngữ đã chọn từ
Tesseract CDN rồi cache lại.

---

## 3. Cài ứng dụng đã đóng gói

### Windows

1. Build hoặc lấy tệp `OCR7 Setup 2.0.0.exe` (xem [Sử dụng repository](#2-sử-dụng-repository)).
2. Chạy bộ cài. Ứng dụng được cài theo từng người dùng và tạo shortcut ở Desktop và Start Menu.

Bộ cài chưa được ký số nên Windows SmartScreen có thể cảnh báo. Chọn
**More info → Run anyway**.

### macOS (Apple Silicon)

1. Build hoặc lấy tệp `OCR7-2.0.0-arm64.dmg`.
2. Mở DMG và kéo **OCR7** vào **Applications**.
3. Ứng dụng chưa được ký bằng Apple Developer ID nên lần mở đầu bị chặn. Vào
   **System Settings → Privacy & Security** và chọn **Open Anyway**. Hoặc gỡ cờ quarantine:

```sh
xattr -dr com.apple.quarantine /Applications/OCR7.app
```

4. Ở lần chụp đầu tiên, cho phép **Screen Recording** trong
   **System Settings → Privacy & Security → Screen Recording**, rồi thoát và mở lại OCR7.

Trên macOS, đóng cửa sổ chỉ đưa OCR7 xuống menu bar. Thoát từ biểu tượng menu bar hoặc bằng
**Cmd+Q**. Sau khi cập nhật, macOS có thể hỏi lại quyền Screen Recording và quyền truy cập keychain.

---

## 4. Hướng dẫn sử dụng phần mềm

### Bắt đầu nhanh

1. Bấm nút **chụp** và kéo chọn vùng cần đọc. Hoặc bấm **upload** để mở một ảnh, hoặc kéo-thả tệp ảnh vào cửa sổ.
2. Chọn tối đa ba **ngôn ngữ** và một **model** ở control bar.
3. Chữ hiện ra trong khung kết quả. Chỉnh sửa nếu cần.
4. Bấm **copy**, hoặc bấm **Translate**.

### Cửa sổ chính

| Khu vực | Chức năng |
| --- | --- |
| Header | Nút cửa sổ, **History** (đồng hồ) và **Settings** |
| Control bar | Ngôn ngữ (tối đa ba), model |
| Result area | Văn bản nhận dạng, có thể sửa; nút **dọn văn bản** và copy |
| Action bar | Copy, định dạng chữ hoa/thường, **Translate** |

Văn bản OCR gốc và phần bạn sửa được lưu tách biệt. Copy và định dạng chữ dùng phần đã sửa.

### Settings

| Mục | Tuỳ chọn |
| --- | --- |
| Tab General | **Shortcut**, **Copy text automatically**, **Clean up text automatically**, **Close window after copy**, **Save recent results**, dịch (ngôn ngữ đích, engine, model), **Start with system** |
| Tab Model | Thêm, sửa, xoá model API. Nhãn: **In use**, **No key** |

Xoá model đang chọn sẽ chuyển về Tesseract.

Nút **History** ở header liệt kê các kết quả đã lưu: bấm vào một mục để hiện nó trong khung kết quả, hoặc copy, xoá.

### Phím tắt chụp và chế độ chạy ẩn

Phím tắt chụp cho phép chọn vùng từ bất kỳ ứng dụng nào. Mặc định là `Ctrl+Alt+Shift+C`
(`Cmd+Option+Shift+C` trên macOS). Chọn vùng xong thì cửa sổ luôn mở, dù OCR7 đang ẩn trong tray hay
đang mở, để bạn xem và chỉnh sửa chữ. Huỷ chọn vùng bằng `Esc` thì OCR7 đang ẩn vẫn giữ nguyên trạng thái ẩn.

Để đổi phím, mở **Settings**, bấm vào phím tắt rồi nhấn tổ hợp mới. Cần ít nhất hai phím bổ trợ, và
OCR7 chỉ lưu sau khi hệ điều hành chấp nhận. Nếu ứng dụng khác đã dùng tổ hợp đó, phím cũ vẫn giữ
nguyên. OCR7 không phát hiện được phím mà ứng dụng khác chỉ xử lý khi nó đang được focus.

### Dịch

| Engine | Ghi chú |
| --- | --- |
| MyMemory (mặc định) | Miễn phí, không cần key, khoảng 5.000 ký tự mỗi ngày |
| API model | Dùng model OpenAI, Gemini, Claude, OpenRouter, Groq hoặc DeepSeek đã lưu. Tốn quota của nhà cung cấp đó |

Văn bản chỉ được gửi tới dịch vụ đã chọn khi bạn bấm **Translate**.

### Thêm model API

Mở **Settings → API Models → Add New**. Có hai tab.

#### Providers (khuyến nghị)

1. Chọn nhà cung cấp: OpenAI, Gemini, Claude, Mistral, OpenRouter, Groq, DeepSeek, Google Vision
   hoặc OCR.space.
2. Có thể đổi **Name**.
3. Dán **API key**.
4. Bấm **Test**. Một ảnh nhỏ (`OCR7 TEST 123`) được gửi đi; việc này có thể tốn quota.
5. Bấm **Add Provider**.

#### Advanced cURL (API tự định nghĩa)

Dùng khi dịch vụ không có trong danh sách Providers.

**Bước 1. Cung cấp yêu cầu**

Dán lệnh cURL từ tài liệu của nhà cung cấp rồi bấm **Parse cURL**, hoặc bắt đầu từ một template.
Đặt placeholder ảnh tại vị trí cần nhét ảnh:

| Placeholder | Được thay bằng |
| --- | --- |
| `{{base64}}` | Dữ liệu ảnh Base64, không có tiền tố |
| `{{file}}` hoặc `{{img}}` | Data URL đầy đủ, gồm MIME type |
| `{{mime}}` | Loại ảnh, ví dụ `image/png` |

Ví dụ:

```sh
curl https://api.example.com/v1/ocr \
  -H "Authorization: Bearer YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"image": "{{base64}}"}'
```

Hỗ trợ: một URL, `-X`, `-H`, `-d` / `--data*`, `-u`, `-L`, giá trị trong dấu nháy, nối dòng.
Từ chối: `-F`, `-T`, `-K`, `@file`, `--data-urlencode`, nhiều URL, tuỳ chọn không xác định. Không
có lệnh nào được thực thi và không đọc tệp cục bộ. Để upload tệp, chọn **multipart** ở bước 2.

**Bước 2. Kiểm tra và chỉnh**

| Khối | Cài đặt |
| --- | --- |
| Request | Method và URL. Kiểu key: Bearer, Custom header, Basic hoặc không. Cách gửi ảnh: JSON body, multipart, hoặc raw bytes |
| Response | JSON hoặc plain text. **Path to the text** (đường dẫn dấu chấm, số cho chỉ số danh sách, `*` cho tất cả) |
| Advanced options | Extra headers, extra secrets (`{{secret.NAME}}`), async polling |

Đường dẫn response thường gặp:

| Dịch vụ | Đường dẫn |
| --- | --- |
| OpenAI, Groq | `choices.0.message.content` |
| Claude | `content.*.text` |
| Gemini | `candidates.0.content.parts.*.text` |
| Mistral OCR | `pages.*.markdown` |
| OCR.space | `ParsedResults.*.ParsedText` |

Async polling cần: nguồn URL của job (header hoặc đường dẫn JSON), trường trạng thái, các giá trị
thành công và thất bại, chu kỳ (250–30000 ms) và số lần thử tối đa (1–240). Việc poll giữ cùng
origin với URL gửi job.

**Bước 3. Test và lưu**

Bấm **Test** để thử cấu hình chưa lưu, rồi **Save Model**. Cần có tên và URL.

Giới hạn: ảnh tối đa 20 MB, phản hồi tối đa 10 MB, timeout 60 giây.

Key và secret được hệ điều hành mã hoá và không hiển thị lại; khi sửa model chỉ biết đã lưu key hay
chưa.

### Dữ liệu lưu ở đâu

| Nền tảng | Đường dẫn |
| --- | --- |
| Windows | `%APPDATA%\ocr7-app` |
| macOS | `~/Library/Application Support/ocr7-app` |

Tệp: `config.json` (cài đặt), `api-models.json` (model, key đã mã hoá) và `history.json` (kết quả gần đây dạng văn bản thường, chỉ khi bật lịch sử). Để reset, đóng ứng dụng
và xoá thư mục này.

---

## 5. Hướng dẫn cho nhà phát triển

### Cấu trúc dự án

```

```mermaid
flowchart TB
    UI[React renderer] <-->|bridge có type| PRE[Preload]
    PRE <-->|IPC được validate| MAIN[Electron main]
    UI --> OCR[Tesseract worker]
    MAIN --> CAP[Desktop capture]
    MAIN --> NET[API OCR / dịch]
    MAIN --> STORE[Settings + credential mã hoá]
    SHARED[Contract + validator dùng chung] --- UI
    SHARED --- PRE
    SHARED --- MAIN
```
electron/     tiến trình chính: cửa sổ, capture, IPC, gọi API, lưu model
  services/     APIServiceMain, TranslationServiceMain, ModelRepository...
  ipc/          đăng ký kênh IPC và kiểm tra sender
shared/       mã dùng chung cho main và UI: kiểu dữ liệu, validate, template provider
src/          giao diện React
  components/   Header, ControlBar, ResultArea, ActionBar, SettingsModal...
  features/     state thuần của kết quả OCR và bản dịch
  services/     chạy Tesseract và quản lý job
tests/        Node test runner, mọi lời gọi bên ngoài đều được mock
scripts/      đóng gói, benchmark
imgs/         icon (.ico cho Windows, .icns cho macOS, template menu bar)
```

### Sửa ở đâu

| Tác vụ | Vị trí |
| --- | --- |
| Thêm provider | `shared/providerTemplates.ts` và `tests/providerTemplates.test.mjs` |
| Đổi cách dịch | `shared/translation.ts`, `electron/services/TranslationServiceMain.ts` |
| Thêm thiết lập | `shared/contracts.ts`, `shared/validation.ts`, mặc định trong `electron/main.ts` |
| Thêm kênh IPC | `electron/ipc/registerAppIpc.ts`, `electron/preload.ts` |
| Chỉnh giao diện cài đặt | `src/components/SettingsModal.tsx` |
| Đổi phím tắt chụp | `shared/hotkey.ts`, `electron/services/HotkeyManager.ts` |
| Đổi cách dọn văn bản | `shared/textCleanup.ts` |
| Đổi lịch sử | `shared/history.ts`, `electron/services/HistoryRepository.ts` |

### Quy tắc

- Validate mọi dữ liệu renderer gửi lên trong `shared/validation.ts`.
- Giữ `nodeIntegration` tắt; `contextIsolation` bật; chỉ expose `window.electron`.
- `electron-store` chỉ dùng ở main process.
- Tác vụ chạy lâu (OCR, API, dịch) phải huỷ được và bỏ kết quả cũ.
- Không log ảnh, văn bản OCR, key hay URL đầy đủ.
- Giữ `overlay.html` là input riêng trong `vite.config.ts`.
- Mỗi subscription IPC cần có hàm huỷ (disposer).

### Lệnh

| Lệnh | Mô tả |
| --- | --- |
| `npm run electron:dev` | Chạy ứng dụng ở chế độ phát triển |
| `npm run check` | Lint, typecheck, test, build bundle. Chạy trước khi push |
| `npm test` | Chỉ chạy test |
| `npm run lint` | ESLint, không chấp nhận warning |
| `npm run typecheck` | Kiểm tra TypeScript cho UI và main process |
| `npm run build:app` | Build bundle, không tạo bộ cài |
| `npm run build` | Build bundle và bộ cài cho nền tảng hiện tại |

### Ghi chú macOS

- Khác biệt theo nền tảng nằm trong `electron/main.ts`, sau các kiểm tra `process.platform`. Header
  đọc `window.electron.platform` để ẩn nút cửa sổ riêng của nó trên macOS.
- Trên macOS, overlay chụp là một panel luôn ở trên cùng theo kích thước từng màn hình, không dùng
  fullscreen gốc (vì sẽ tạo một Space riêng cho mỗi màn hình).
- `scripts/afterPack.cjs` ký lại ad hoc ứng dụng đã đóng gói và xác minh chữ ký. Apple Silicon không
  chạy ứng dụng có chữ ký bị vô hiệu hoá sau khi đóng gói.
- Icon: `imgs/icon-macos.svg` là nguồn của `imgs/icon.icns`. Menu bar dùng `imgs/trayTemplate.png`
  và `imgs/trayTemplate@2x.png`.

### Bản build Tauri (thử nghiệm)

Bản build Tauri nằm cạnh bản Electron trên nhánh `tauri-spike`. Nó dùng lại giao diện React và thay
main process của Electron bằng Rust, nên ứng dụng macOS chỉ khoảng 7 MB (DMG 3 MB) thay vì khoảng
120 MB. Bản phát hành chính thức vẫn là bản Electron (bản cuối là v1.3.0) cho tới khi xong kế hoạch bên dưới.

- Chuẩn bị: [Rust](https://rustup.rs) (stable) và các yêu cầu của Tauri cho từng nền tảng: Xcode
  Command Line Tools trên macOS; Microsoft C++ Build Tools và WebView2 trên Windows.
- Lệnh: `npm run tauri:dev` (phát triển), `npm run tauri:build` (ứng dụng và bộ cài trong
  `src-tauri/target/release/bundle/`). Giao diện được build bằng `vite.tauri.config.ts` vào `dist-tauri/`.
- Cấu trúc: `src-tauri/src/main.rs` (cửa sổ, luồng chụp, các command), `hotkey.rs`,
  `native.rs` (dịch vụ của hệ điều hành; trên Windows chụp màn hình bằng GDI). Trên macOS,
  `native/macos.swift` lo chụp màn hình (ScreenCaptureKit), nhận dạng chữ (Apple Vision) và panel overlay.
  `src/platform/tauriBridge.ts` dựng `window.electron` trên Tauri nên giao diện không phải sửa.
- Identifier của ứng dụng là `com.ocr7.desktop` trên cả hai nền tảng: dữ liệu nằm trong `%APPDATA%\com.ocr7.desktop` trên Windows và `~/Library/Application Support/com.ocr7.desktop` trên macOS, khoá bí mật trong kho của hệ điều hành dưới cùng tên. Ứng dụng không đọc dữ liệu từ bản Electron. Mục khởi động cùng hệ thống vẫn giữ tên của bản Electron là `com.ocr7.app`, nên trên Windows nó thay thế mục của bản Electron.

| Hạng mục | macOS | Windows |
| --- | --- | --- |
| Tray, phím tắt chụp, đổi phím tắt | Xong | Xong; bộ cài build được và đã thử trên một máy |
| Chụp vùng trên mọi màn hình, đè lên app fullscreen | Xong | Chạy được ở scale 100% và 150%, và trên hai màn hình khác scale |
| Nhận dạng chữ | Apple Vision | Tesseract trong giao diện, như bản Electron |
| Lịch sử | Xong | Dùng chung code |
| Model API (lưu, khoá bí mật, gọi API) | Build được; khoá lưu trong Keychain; chưa thử trong app | Xong; khoá lưu trong Credential Manager |
| Dịch (MyMemory, model đã lưu) | Build được; chưa thử trong app | Xong |
| Khởi động cùng hệ thống, một instance | Xong; mục đăng nhập là một launch agent | Xong |
| Tự cập nhật | Chưa làm (bản Electron cũng không có) | Chưa làm (bản Electron cũng không có) |
| Nhập settings, lịch sử, model và key từ bản Electron | Chưa chuyển | Chưa chuyển |
| Ký ứng dụng | Chỉ ad hoc | Chưa có |

### Kế hoạch: bỏ bản Electron

Phiên bản 2.0.0 chỉ phát hành bản Tauri. Bản Electron dừng ở v1.3.0 rồi được xoá khỏi repo. Bản
Electron v1.3.0 không có tự cập nhật, nên người dùng tự cài 2.0.0.

**1. Phải xong trước khi phát hành 2.0.0**

- [ ] Windows: build và thử lại ứng dụng sau khi đổi identifier sang `com.ocr7.desktop`.
- [ ] macOS: thử model API và dịch trong ứng dụng.
- [ ] Nhập dữ liệu từ bản Electron ở lần chạy đầu: settings, lịch sử và model trong
  `%APPDATA%\ocr7-app` và `~/Library/Application Support/ocr7-app`. Khoá bí mật ở đó được mã hoá bằng
  `safeStorage` của Electron; cần quyết định giải mã chúng hay nhập model không kèm khoá và hỏi lại.
- [ ] Bộ cài Windows: gỡ hoặc thay bản Electron đã cài, để người dùng không có hai mục OCR7 trong Apps.
- [ ] Ký ứng dụng: Developer ID và notarize trên macOS (thiếu nó thì quyền Screen Recording mất sau mỗi
  lần cập nhật), và chứng chỉ ký code trên Windows nếu cần tránh cảnh báo SmartScreen.
- [ ] CI: `Package Windows` và `Package macOS` build bộ cài Tauri; `Checks` build và test bản Tauri trên
  cả hai nền tảng.

**2. Xoá Electron khỏi repo (sau khi phát hành 2.0.0)**

- [ ] Xoá `electron/`, `vite.config.ts`, `scripts/afterPack.cjs`, `scripts/benchmark-capture.cjs` và các
  test chỉ dành cho `electron/`.
- [ ] `package.json`: bỏ `main`, mục `build`, script `electron:dev` và `benchmark:capture`, và các gói
  Electron (`electron`, `electron-builder`, `electron-store`, `vite-plugin-electron`,
  `vite-plugin-electron-renderer`, `rcedit`, `wait-on`); cho script `build` chạy `tauri build`.
- [ ] Đổi `window.electron` trong giao diện sang tên trung lập, giữ `src/platform/tauriBridge.ts` là bản
  cài đặt duy nhất; giữ `shared/` vì giao diện dùng nó.
- [ ] Viết lại README này cho Tauri: badge, tổng quan, thư viện, cách cài, đường dẫn dữ liệu
  (`com.ocr7.desktop`) và hướng dẫn cho developer.
- [ ] Merge `tauri-spike` vào `main`.

**3. Sau đó**

- [ ] Tự cập nhật bằng plugin updater của Tauri và bản phát hành có ký trên GitHub.
- [ ] Bản macOS universal nếu cần hỗ trợ Mac Intel.

### Tích hợp liên tục

| Workflow | Kích hoạt | Tác dụng |
| --- | --- | --- |
| `Checks` | push, pull request, chạy tay | Lint, typecheck, test và build bundle trên Windows và macOS |
| `Package Windows` | chạy tay | Build bộ cài thành artifact |
| `Package macOS` | chạy tay | Build DMG arm64 thành artifact |

Các workflow đóng gói không bao giờ phát hành release.

### Dữ liệu khi phát triển

Chạy phát triển lưu dữ liệu tách riêng với bản đã cài, nên model thêm lúc phát triển không xuất
hiện trong ứng dụng đã cài.

| Nền tảng | Đường dẫn |
| --- | --- |
| Windows | `%APPDATA%\ocr7-app-dev` |
| macOS | `~/Library/Application Support/ocr7-app-dev` |

---

## 6. Giấy phép

MIT. Xem [LICENSE](LICENSE).
