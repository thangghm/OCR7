<div align="center">

<img src="imgs/logo-wide.svg" alt="Logo OCR7" width="256">

# OCR7

**Chụp vùng màn hình. Nhận dạng, chỉnh sửa, sao chép và dịch văn bản.**

[English](README.md) · **Tiếng Việt**

[![Phiên bản](https://img.shields.io/badge/version-2.0.0-0ea5e9?style=flat-square)](package.json)
![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-stable-B7410E?style=flat-square&logo=rust&logoColor=white)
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

OCR7 là ứng dụng desktop miễn phí viết bằng Tauri, Rust và React. Ứng dụng đọc chữ ngay trên máy:
bằng Apple Vision trên macOS và bằng Tesseract trên Windows. Tuỳ chọn, ảnh có thể được gửi tới API
OCR hoặc mô hình AI đọc ảnh (OpenAI, Gemini, Claude, Mistral, DeepSeek và các dịch vụ khác) bằng API
key của bạn. Ứng dụng macOS khoảng 7 MB, bộ cài Windows khoảng 3 MB.

| | |
| --- | --- |
| Phiên bản | 2.0.0 |
| Nền tảng | Windows (x64), macOS 14 trở lên (Apple Silicon, arm64) |
| OCR có sẵn | Apple Vision trên macOS, Tesseract (`tesseract.js`) trên Windows |
| OCR tuỳ chọn | Model API: template nhà cung cấp hoặc yêu cầu HTTP tự định nghĩa |
| Dịch | MyMemory (miễn phí) hoặc model API đã lưu |
| Lưu key | Kho bí mật của hệ điều hành: Keychain trên macOS, Credential Manager trên Windows |

> **Lưu ý internet:** trên Windows, lần đầu chạy Tesseract sẽ tải dữ liệu ngôn ngữ từ CDN và cache
> lại. Apple Vision trên macOS chạy không cần mạng. Model API và dịch trực tuyến luôn cần internet.

### ✨ Tính năng nổi bật

| | Tính năng | Chi tiết |
| --- | --- | --- |
| 📸 | Chụp vùng màn hình | Chọn vùng trên mọi màn hình, hỗ trợ nhiều màn hình và app đang fullscreen |
| 🖼️ | Tải ảnh lên | Nhận dạng văn bản từ ảnh có sẵn, mở bằng nút upload hoặc kéo-thả vào cửa sổ |
| 🔤 | OCR có sẵn | Apple Vision hoặc Tesseract, không cần API key |
| 🔌 | Nhà cung cấp OCR | Preset và API JSON, multipart, binary, polling tuỳ chỉnh |
| ✍️ | Sửa kết quả | Tách văn bản OCR gốc, nội dung đã sửa và lỗi |
| 🌐 | Dịch văn bản | MyMemory hoặc model API tương thích đã lưu |
| 🔐 | Bảo vệ secret | Key nằm trong kho bí mật của hệ điều hành và không bao giờ được gửi tới giao diện |
| ⛔ | Huỷ tác vụ | Tác vụ dài loại bỏ kết quả cũ sau khi huỷ |
| ⌨️ | Phím tắt chụp | Chọn vùng từ bất kỳ đâu bằng `Ctrl+Alt+Shift+C` (`Cmd+Option+Shift+C` trên macOS); đổi trong Settings |
| 🧹 | Dọn văn bản | Nối các dòng bị ngắt theo bố cục nguồn và sửa khoảng trắng, có hoàn tác |
| 🗣️ | Nhiều ngôn ngữ | Tối đa ba ngôn ngữ OCR cùng lúc, hiển thị dạng viết tắt như `Vi-En-Kr` |
| 🕘 | Lịch sử | Tuỳ chọn: 10 kết quả gần nhất (tối đa 50, chỉnh trong Settings) dạng văn bản, để copy lại hoặc xoá |

```mermaid
flowchart LR
    A[📸 Chụp vùng<br/>hoặc tải ảnh] --> B{Chọn engine}
    B -->|Có sẵn| C[🔤 Apple Vision / Tesseract]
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
| [Rust](https://rustup.rs) | stable | Build ứng dụng |
| Công cụ của nền tảng | — | macOS: Xcode Command Line Tools. Windows: Microsoft C++ Build Tools và WebView2 (có sẵn trên Windows 11) |
| Windows x64 hoặc macOS Apple Silicon | — | Nền tảng build được hỗ trợ |

Cách cài môi trường được khuyến nghị:

```powershell
# Windows — mở terminal mới sau khi cài
winget install CoreyButler.NVMforWindows
winget install Rustlang.Rustup
winget install Microsoft.VisualStudio.2022.BuildTools  # chọn "Desktop development with C++"
nvm install 24
nvm use 24
```

```bash
# macOS — dùng Homebrew
brew install node@24 git rustup
brew link --force --overwrite node@24
rustup default stable
xcode-select --install
```

Xác nhận `node --version` trả về `v24.x.x` và `cargo --version` chạy được, sau đó tải, cài và chạy dự
án:

```bash
git clone https://github.com/thangghm/OCR7.git
cd OCR7
npm ci
npm run dev
```

> Dùng `npm ci` thay vì `npm install` để cài đúng phiên bản trong `package-lock.json`.

Chạy kiểm tra nhanh và test Rust trước khi gửi thay đổi:

```bash
npm run check
cargo test --manifest-path src-tauri/Cargo.toml
```

Build ứng dụng và bộ cài trên đúng hệ điều hành đích:

```bash
npm run build
```

Artifact nằm trong `src-tauri/target/release/bundle/`: bộ cài NSIS `.exe` trong `nsis/` trên Windows;
`OCR7.app` trong `macos/` và `.dmg` arm64 trong `dmg/` trên macOS.

### Danh sách lệnh

| Lệnh | Chức năng |
| --- | --- |
| `npm run dev` | Chạy ứng dụng ở chế độ phát triển (`tauri dev`) |
| `npm run lint` | Chạy ESLint, không chấp nhận warning |
| `npm run typecheck` | Kiểm tra TypeScript cho giao diện, code dùng chung và cấu hình Vite |
| `npm test` | Chạy test offline bằng Node test runner; API ngoài được mock |
| `npm run check` | Chạy lint, typecheck, test và build giao diện |
| `npm run build` | Build ứng dụng và bộ cài cho nền tảng hiện tại (`tauri build`) |
| `npm run tauri:vite` | Chỉ chạy giao diện trong trình duyệt, không có phần ứng dụng |
| `npm run tauri:vite:build` | Chỉ build giao diện vào `dist-tauri/` |
| `npm run benchmark:ocr` | Chạy benchmark Tesseract với 10 vòng |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Chạy test Rust |

`npm run tauri:dev` và `npm run tauri:build` giống hệt `npm run dev` và `npm run build`.

### Library, framework và package

`npm ci` cài các package JavaScript; Cargo tự tải các crate Rust ở lần build đầu.

| Nhóm | Library / framework | Vai trò |
| --- | --- | --- |
| Desktop | Tauri 2, `tauri-plugin-global-shortcut`, `-autostart`, `-single-instance` | Cửa sổ, tray, phím tắt chụp, khởi động cùng hệ thống, chỉ chạy một bản |
| Native, macOS | Swift: ScreenCaptureKit, Vision, AppKit | Chụp màn hình, nhận dạng chữ, panel overlay |
| Native, Windows | GDI (crate `windows`) | Chụp màn hình |
| Mạng | `reqwest` (rustls), `tokio` | Model API và dịch |
| Khoá bí mật | `keyring` | Keychain và Credential Manager |
| Giao diện | React 18, React DOM | UI chính và overlay chọn vùng |
| OCR, Windows | `tesseract.js` 7 | Nhận dạng chữ trong web worker |
| Build | Vite 6 | Bundle giao diện |
| Ngôn ngữ | TypeScript 5.7, Rust | Giao diện và code dùng chung; lõi ứng dụng |
| Chất lượng | ESLint 9, TypeScript ESLint | Lint và kiểm tra lỗi |
| Test | Node.js test runner, `cargo test` | Không cần test framework riêng |

Không cần cài Tesseract vào máy. Trên Windows, lần OCR đầu tải worker, core và dữ liệu ngôn ngữ đã
chọn từ Tesseract CDN rồi cache lại.

---

## 3. Cài ứng dụng đã đóng gói

OCR7 miễn phí và không được ký số, nên cả hai hệ điều hành đều cảnh báo ở lần mở đầu. Các bước dưới
đây giúp vượt qua cảnh báo đó.

### Windows

1. Build hoặc lấy tệp `OCR7_2.0.0_x64-setup.exe` (xem [Sử dụng repository](#2-sử-dụng-repository)).
2. Chạy bộ cài. Ứng dụng được cài cho người dùng hiện tại và có mặt trong Start menu.

Windows SmartScreen có thể cảnh báo. Chọn **More info → Run anyway**.

### macOS (Apple Silicon, macOS 14 trở lên)

1. Build hoặc lấy tệp `OCR7_2.0.0_aarch64.dmg`.
2. Mở DMG và kéo **OCR7** vào **Applications**.
3. Ứng dụng chưa được ký bằng Apple Developer ID nên lần mở đầu bị chặn. Vào
   **System Settings → Privacy & Security** và chọn **Open Anyway**. Hoặc gỡ cờ quarantine:

```sh
xattr -dr com.apple.quarantine /Applications/OCR7.app
```

4. Ở lần chụp đầu tiên, cho phép **Screen Recording** trong
   **System Settings → Privacy & Security → Screen & System Audio Recording**, rồi thoát và mở lại
   OCR7.

Trên macOS, đóng cửa sổ chỉ đưa OCR7 xuống menu bar. Thoát từ biểu tượng menu bar hoặc bằng
**Cmd+Q**. Sau khi cập nhật, macOS có thể hỏi lại quyền Screen Recording và quyền truy cập keychain.
Vì ứng dụng không được ký, macOS coi mỗi bản cập nhật là một ứng dụng mới: nếu Screen Recording đã bật
mà vẫn không chụp được, hãy thoát OCR7, xoá **OCR7** khỏi danh sách Screen Recording bằng nút **−** (hoặc
chạy `tccutil reset ScreenCapture com.ocr7.desktop`), rồi mở OCR7 và cho phép lại.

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

Xoá model đang chọn sẽ chuyển về OCR có sẵn (Apple Vision hoặc Tesseract).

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

Key và secret được giữ trong kho bí mật của hệ điều hành và không hiển thị lại; khi sửa model chỉ biết
đã lưu key hay chưa.

### Dữ liệu lưu ở đâu

| Nền tảng | Đường dẫn |
| --- | --- |
| Windows | `%APPDATA%\com.ocr7.desktop` |
| macOS | `~/Library/Application Support/com.ocr7.desktop` |

Tệp: `settings.json` (cài đặt), `models.json` (model, không chứa key) và `history.json` (kết quả gần
đây dạng văn bản thường, chỉ khi bật lịch sử). Key và secret nằm trong kho bí mật của hệ điều hành
dưới tên `com.ocr7.desktop`. Để reset, thoát ứng dụng, xoá thư mục này và xoá các mục
`com.ocr7.desktop` trong Keychain Access hoặc Credential Manager.

Khi chạy phát triển (`npm run dev`), ứng dụng dùng chung thư mục và khoá bí mật với bản đã cài.

---

## 5. Hướng dẫn cho nhà phát triển

### Cấu trúc dự án

```mermaid
flowchart TB
    UI[Giao diện React] <-->|window.ocr7| BRIDGE[tauriBridge.ts]
    BRIDGE <-->|command và event| CORE[Lõi Rust]
    UI --> OCR[Tesseract worker, Windows]
    CORE --> NATIVE[Dịch vụ native]
    NATIVE --> MAC[macOS: ScreenCaptureKit, Vision, panel]
    NATIVE --> WIN[Windows: chụp bằng GDI]
    CORE --> NET[API OCR và dịch]
    CORE --> STORE[Tệp JSON + kho bí mật hệ điều hành]
    SHARED[shared/: contract, validation, template] --- UI
```

```
src/            giao diện React
  platform/       tauriBridge.ts: window.ocr7 dựng trên command và event của Tauri
  components/     Header, ControlBar, ResultArea, ActionBar, SettingsModal...
  features/       state thuần cho kết quả OCR và bản dịch
  services/       chạy OCR (Apple Vision qua Rust, hoặc Tesseract) và quản lý job
  overlay/        trang overlay chọn vùng
shared/         TypeScript dùng cho giao diện: kiểu, validation, settings, lịch sử, template nhà cung cấp
src-tauri/      lõi ứng dụng bằng Rust
  src/main.rs     cửa sổ, tray, luồng chụp, lưu trữ, đăng ký command
  src/api.rs      gọi model API; extraction.rs đọc chữ từ phản hồi
  src/models.rs   model đã lưu; credentials.rs giữ key trong kho của hệ điều hành
  src/translate.rs  dịch bằng MyMemory và model API
  src/hotkey.rs, autostart.rs, store_check.rs, native.rs
  native/macos.swift  ScreenCaptureKit, Vision, panel overlay, nút cửa sổ
  capabilities/   những gì các trang được phép gọi
tests/          Node test runner, mọi lời gọi ra ngoài đều được mock
scripts/        benchmark và kiểm tra độ tương phản
imgs/           icon (Windows .ico, macOS .icns, template cho menu bar)
```

### Sửa ở đâu

| Việc | Vị trí |
| --- | --- |
| Thêm nhà cung cấp | `shared/providerTemplates.ts` và `tests/providerTemplates.test.mjs` |
| Sửa phần dịch | `shared/translation.ts`, `src-tauri/src/translate.rs` (một test Rust kiểm tra hai bên có cùng danh sách ngôn ngữ) |
| Thêm một setting | `shared/contracts.ts`, `shared/settings.ts`, `shared/validation.ts`, `src-tauri/src/store_check.rs` |
| Thêm một lời gọi tới nền tảng | `PlatformAPI` trong `shared/contracts.ts`, `src/platform/tauriBridge.ts`, một `#[tauri::command]` đăng ký trong `src-tauri/src/main.rs` |
| Sửa giao diện Settings | `src/components/SettingsModal.tsx` |
| Sửa phím tắt chụp | `shared/hotkey.ts`, `src-tauri/src/hotkey.rs` |
| Sửa phần dọn văn bản | `shared/textCleanup.ts` |
| Sửa lịch sử | `shared/history.ts`, `src/platform/tauriBridge.ts`, `src-tauri/src/store_check.rs` |
| Sửa chụp màn hình hoặc OCR trên macOS | `src-tauri/native/macos.swift`, `src-tauri/src/native.rs` |

### Quy tắc

- Không tin trang giao diện: Rust kiểm tra lại mọi đầu vào, kể cả khi giao diện đã kiểm bằng
  `shared/validation.ts`.
- Command của model và API chỉ nhận lời gọi từ cửa sổ chính; overlay chọn vùng không được gọi.
- Khoá bí mật chỉ nằm trong Rust và kho của hệ điều hành, không bao giờ được gửi tới trang.
- Giữ content security policy trong `tauri.conf.json` chặt; chỉ thêm nguồn khi một tính năng cần.
- Tác vụ dài (OCR, API, dịch) phải huỷ được và phải bỏ kết quả cũ.
- Không bao giờ ghi log ảnh, chữ OCR, key hoặc URL đầy đủ.
- Giữ `overlay.html` là một input riêng trong `vite.tauri.config.ts`.
- Mỗi lần đăng ký nghe event đều cần hàm huỷ.

### Khác biệt giữa các nền tảng

| Hạng mục | macOS | Windows |
| --- | --- | --- |
| Nhận dạng chữ | Apple Vision, qua Rust | Tesseract trong giao diện |
| Chụp màn hình | ScreenCaptureKit; cần quyền Screen Recording | GDI; chạy được trên nhiều màn hình khác scale |
| Overlay chọn vùng | Một panel cho mỗi màn hình, hiện được cả trên app fullscreen | Một cửa sổ cho mỗi màn hình |
| Nút cửa sổ | Nút của hệ thống, được `native/macos.swift` canh giữa | Do header tự vẽ |
| Tray | Biểu tượng menu bar (`imgs/trayTemplate@2x.png`); bấm vào mở menu | `imgs/tray-windows.png`; bấm vào hiện hoặc ẩn cửa sổ, chuột phải mở menu |
| Khởi động cùng hệ thống | Launch agent `com.ocr7.desktop` | Mục registry `com.ocr7.desktop` |
| Khoá bí mật | Keychain | Credential Manager |
| Ký ứng dụng | Chỉ ad hoc | Không |

- Header đọc `window.ocr7.platform` để ẩn nút cửa sổ tự vẽ trên macOS.
- Trên macOS, cửa sổ overlay phải được đổi thành panel trước khi gắn web view; đổi sau đó sẽ làm
  ứng dụng crash.
- Icon: `imgs/icon-macos.svg` là nguồn của `imgs/icon.icns`, và `src-tauri/icons/icon.icns` là bản
  sao của nó; bản Windows nhúng `imgs/icon.ico`.

### Tích hợp liên tục

| Workflow | Kích hoạt | Tác dụng |
| --- | --- | --- |
| `Checks` | push, pull request (`main`, `tauri-spike`), chạy tay | Lint, typecheck, test JS, build giao diện và test Rust trên Windows và macOS |
| `Package Windows` | chạy tay | Build bộ cài NSIS thành artifact |
| `Package macOS` | chạy tay | Build DMG arm64 thành artifact |

Các workflow đóng gói không bao giờ phát hành release.

### Dự định

- Tự cập nhật bằng plugin updater của Tauri và bản phát hành trên GitHub.
- Bản macOS universal nếu cần hỗ trợ Mac Intel.

Tới v1.3.0, OCR7 được viết bằng Electron. Phiên bản 2.0.0 thay Electron bằng Tauri và không đọc dữ
liệu từ bản Electron.

---

## 6. Giấy phép

MIT. Xem [LICENSE](LICENSE).
