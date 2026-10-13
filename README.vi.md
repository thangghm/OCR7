# OCR7

[English](README.md) | **Tiếng Việt**

Chụp một vùng màn hình, lấy chữ ra, sửa nhanh rồi copy. Có thể dịch luôn.

OCR7 là app desktop cho Windows viết bằng Electron + React. Mặc định nó đọc chữ bằng
Tesseract (chạy trong app). Nếu muốn chính xác hơn, bạn nối thêm API OCR hoặc AI vision
như OpenAI, Gemini, Claude, Mistral, DeepSeek... bằng key của chính bạn.

## Chạy thử trong 2 phút

Bạn cần Windows và Node.js 24 (file `.nvmrc` ghi sẵn, dùng `nvm use` cũng được).

```sh
git clone https://github.com/thangghm/OCR7.git
cd OCR7
git checkout V1.2
npm ci
npm run electron:dev
```

App sẽ bật lên cùng với Vite, sửa code là thấy đổi ngay.

> Lần đầu dùng Tesseract cần có mạng: nó tải dữ liệu ngôn ngữ từ CDN, sau đó được cache.
> Vì vậy chưa nên hứa với người dùng là "chạy offline hoàn toàn".

## Dùng app

1. Bấm nút chụp vùng (icon crop, màu xanh) rồi kéo chọn vùng cần đọc, hoặc bấm nút upload để mở một ảnh.
2. Chọn ngôn ngữ và model ở thanh trên (Tesseract hoặc model API bạn đã thêm).
3. Chữ hiện ra trong khung kết quả, sửa tuỳ ý rồi bấm copy.
4. Bấm **Translate** để dịch. Đổi ngôn ngữ đích và engine trong **Settings**.

### Thêm model API

Vào **Settings → Add New**. Có hai đường:

- **Providers**: chọn OpenAI, Gemini, Claude, Mistral, OpenRouter, Groq, DeepSeek,
  Google Vision hoặc OCR.space, dán API key là xong. Bấm **Test** để thử trước khi lưu.
- **Advanced cURL**: dán lệnh cURL mẫu trong tài liệu của nhà cung cấp, app tự lấy URL, header
  và key. Đặt `{{base64}}` hoặc `{{file}}` ở chỗ cần nhét ảnh.

API key được mã hoá bằng `safeStorage` của hệ điều hành và không bao giờ trả về giao diện.

### Dịch

- **MyMemory** (mặc định): miễn phí, không cần key, có giới hạn khoảng 5.000 ký tự mỗi ngày.
- **API model**: dịch bằng model OpenAI/Gemini/Claude/OpenRouter/Groq/DeepSeek mà bạn đã thêm.
  Tốt hơn, nhưng tốn quota của nhà cung cấp.

Văn bản OCR được gửi tới dịch vụ bạn chọn, và chỉ gửi khi bạn bấm Translate.

## Code nằm ở đâu

```
electron/   tiến trình chính: cửa sổ, capture, IPC, gọi API, lưu model
  services/   APIServiceMain, TranslationServiceMain, ModelRepository...
  ipc/        đăng ký các kênh IPC và kiểm tra ai được gọi
shared/     logic dùng chung cho cả main và giao diện (kiểu dữ liệu, validate, template provider)
src/        giao diện React
  components/ Header, ControlBar, ResultArea, ActionBar, SettingsModal...
  features/   state thuần của kết quả OCR và bản dịch
  services/   chạy Tesseract và quản lý job
tests/      test bằng Node test runner, mock sạch, không gọi API thật
scripts/    đóng gói, benchmark
```

Vài chỗ hay phải sửa:

| Muốn làm | Sửa ở đâu |
| --- | --- |
| Thêm một provider vào tab Providers | `shared/providerTemplates.ts` (và thêm test ở `tests/providerTemplates.test.mjs`) |
| Đổi ngôn ngữ dịch hoặc cách dịch | `shared/translation.ts`, `electron/services/TranslationServiceMain.ts` |
| Thêm một thiết lập mới | `shared/contracts.ts`, `shared/validation.ts`, default trong `electron/main.ts` |
| Thêm một kênh IPC mới | `electron/ipc/registerAppIpc.ts` và `electron/preload.ts` |
| Chỉnh giao diện cài đặt | `src/components/SettingsModal.tsx` |

## Mấy luật nhỏ nên nhớ

- Mọi thứ renderer gửi lên main phải được validate ở `shared/validation.ts`. Đừng tin dữ liệu từ giao diện.
- Đừng bật `nodeIntegration`; app dùng `contextIsolation` và chỉ lộ API qua `window.electron`.
- `electron-store` chỉ dùng ở main process.
- Việc chạy lâu (OCR, gọi API, dịch) phải huỷ được và phải bỏ kết quả cũ khi đã có job mới hơn.
- Đừng log ảnh, văn bản OCR, key hay URL đầy đủ.
- `overlay.html` là input riêng trong `vite.config.ts` (cửa sổ chọn vùng chụp). Đừng xoá.

## Lệnh hay dùng

| Lệnh | Làm gì |
| --- | --- |
| `npm run electron:dev` | Chạy app ở chế độ dev |
| `npm run check` | Lint, typecheck, test và build bundle. Chạy cái này trước khi push |
| `npm test` | Chỉ chạy test |
| `npm run lint` | ESLint, không chấp nhận warning |
| `npm run typecheck` | Kiểm tra TypeScript cho giao diện và main |
| `npm run build:app` | Build bundle, chưa tạo installer |
| `npm run build` | Build và tạo installer Windows trong `release/` |

Workflow `Checks` trên GitHub Actions chạy đúng các bước của `npm run check`. Workflow
`Package Windows` chạy tay để tạo installer, không tự phát hành.

## Dữ liệu lưu ở đâu

- App đã cài: `%APPDATA%\ocr7-app`
- Chạy dev: `%APPDATA%\ocr7-app-dev` (tách riêng, nên model bạn thêm lúc dev không lẫn vào bản cài)

Bên trong có `config.json` (cài đặt) và `api-models.json` (model, key đã mã hoá). Muốn reset
thì xoá thư mục tương ứng khi app đang đóng.

## Giấy phép

MIT. Xem file [LICENSE](LICENSE).
