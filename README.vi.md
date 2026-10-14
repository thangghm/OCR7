<div align="center">

# OCR7

Chụp một vùng màn hình, lấy chữ ra, chỉnh sửa, sao chép, dịch.

[English](README.md) · **Tiếng Việt**

![Version](https://img.shields.io/badge/version-1.2.5-blue)
![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20(Apple%20Silicon)-lightgrey)
![License](https://img.shields.io/badge/license-MIT-green)

</div>

## Mục lục

- [Tổng quan](#tổng-quan)
- [1. Cài đặt](#1-cài-đặt)
- [2. Hướng dẫn sử dụng phần mềm](#2-hướng-dẫn-sử-dụng-phần-mềm)
- [3. Hướng dẫn sử dụng repo](#3-hướng-dẫn-sử-dụng-repo)
- [4. Hướng dẫn cho nhà phát triển](#4-hướng-dẫn-cho-nhà-phát-triển)
- [Giấy phép](#giấy-phép)

## Tổng quan

OCR7 là ứng dụng desktop viết bằng Electron và React. Mặc định, ứng dụng đọc chữ cục bộ bằng
Tesseract. Tuỳ chọn, ảnh có thể được gửi tới API OCR hoặc mô hình AI đọc ảnh (OpenAI, Gemini,
Claude, Mistral, DeepSeek và các dịch vụ khác) bằng API key của bạn.

| | |
| --- | --- |
| Phiên bản | 1.2.5 |
| Nền tảng | Windows (x64), macOS (Apple Silicon, arm64) |
| OCR mặc định | Tesseract (`tesseract.js`) |
| OCR tuỳ chọn | Model API: template nhà cung cấp hoặc yêu cầu HTTP tự định nghĩa |
| Dịch | MyMemory (miễn phí) hoặc model API đã lưu |
| Lưu key | Mã hoá bằng hệ điều hành (`safeStorage`) |

> **Lưu ý internet:** lần đầu chạy Tesseract sẽ tải dữ liệu ngôn ngữ từ CDN và cache lại. Model API
> và dịch trực tuyến luôn cần internet.

---

## 1. Cài đặt

### Windows

1. Build hoặc lấy tệp `OCR7 Setup 1.2.5.exe` (xem [Tạo bộ cài](#tạo-bộ-cài)).
2. Chạy bộ cài. Ứng dụng được cài theo từng người dùng và tạo shortcut ở Desktop và Start Menu.

Bộ cài chưa được ký số nên Windows SmartScreen có thể cảnh báo. Chọn
**More info → Run anyway**.

### macOS (Apple Silicon)

1. Build hoặc lấy tệp `OCR7-1.2.5-arm64.dmg`.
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

## 2. Hướng dẫn sử dụng phần mềm

### Bắt đầu nhanh

1. Bấm nút **chụp** và kéo chọn vùng cần đọc. Hoặc bấm **upload** để mở một ảnh.
2. Chọn **ngôn ngữ** và **model** ở control bar.
3. Chữ hiện ra trong khung kết quả. Chỉnh sửa nếu cần.
4. Bấm **copy**, hoặc bấm **Translate**.

### Cửa sổ chính

| Khu vực | Chức năng |
| --- | --- |
| Header | Nút cửa sổ và **Settings** |
| Control bar | Chụp, upload, ngôn ngữ, model |
| Result area | Văn bản nhận dạng, có thể sửa |
| Action bar | Copy, định dạng chữ hoa/thường, **Translate** |

Văn bản OCR gốc và phần bạn sửa được lưu tách biệt. Copy và định dạng chữ dùng phần đã sửa.

### Settings

| Mục | Tuỳ chọn |
| --- | --- |
| General | **Start with system**, **Close window after copy** |
| Translation | Ngôn ngữ đích, engine (MyMemory hoặc API model), model |
| API Models | Thêm, sửa, xoá model. Nhãn: **In use**, **No key** |

Xoá model đang chọn sẽ chuyển về Tesseract.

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

Tệp: `config.json` (cài đặt) và `api-models.json` (model, key đã mã hoá). Để reset, đóng ứng dụng
và xoá thư mục này.

---

## 3. Hướng dẫn sử dụng repo

### Yêu cầu

- Git
- Node.js 24.x (phiên bản ghi trong `.nvmrc`)
- Windows, hoặc Mac Apple Silicon (cần Xcode command line tools để đóng gói cho macOS)

### Lấy mã nguồn

```sh
git clone https://github.com/thangghm/OCR7.git
```

```sh
cd OCR7
```

### Cài thư viện

```sh
npm ci
```

### Chạy ở chế độ phát triển

```sh
npm run electron:dev
```

### Chạy kiểm tra

```sh
npm run check
```

### Tạo bộ cài

```sh
npm run build
```

Kết quả nằm trong `release/`: bộ cài NSIS trên Windows, DMG arm64 trên macOS. Mỗi nền tảng tự build
bộ cài của mình.

### Nhánh

| Nhánh | Mục đích |
| --- | --- |
| `main` | Nhánh mặc định. Mã nguồn Windows và macOS, phiên bản 1.2.5 |
| `V1.2`, `V1.2-macos` | Nhánh làm việc trước đó, đã được gộp vào `main` |

---

## 4. Hướng dẫn cho nhà phát triển

### Cấu trúc dự án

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

## Giấy phép

MIT. Xem [LICENSE](LICENSE).
