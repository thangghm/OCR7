# OCR7

[English](README.md) | **Tiếng Việt**

## Tóm tắt

OCR7 là ứng dụng desktop cho Windows và macOS dùng để trích xuất văn bản từ một vùng màn hình hoặc từ
tệp ảnh. Mặc định, nhận dạng chạy cục bộ bằng Tesseract. Có thể tuỳ chọn gửi ảnh tới API OCR
hoặc mô hình AI có khả năng đọc ảnh (OpenAI, Gemini, Claude, Mistral, DeepSeek và các dịch vụ
khác) bằng API key do người dùng cung cấp. Văn bản nhận dạng có thể được chỉnh sửa, sao chép và
dịch.

| Mục | Chi tiết |
| --- | --- |
| Nền tảng | Windows; macOS trên Apple Silicon (arm64) |
| Công nghệ | Electron, React, Vite, TypeScript |
| Engine OCR mặc định | Tesseract (`tesseract.js`, chạy trong web worker) |
| Engine OCR tuỳ chọn | Model API: template nhà cung cấp hoặc yêu cầu HTTP tự định nghĩa |
| Dịch | MyMemory (mặc định) hoặc model API đã lưu |
| Lưu credential | Mã hoá bằng `safeStorage` của hệ điều hành |
| Giấy phép | MIT |

Tài liệu gồm hai phần:

| Phần | Đối tượng | Nội dung |
| --- | --- | --- |
| [Phần 1: Hướng dẫn người dùng](#phần-1-hướng-dẫn-người-dùng) | Người sử dụng ứng dụng | Giao diện, quy trình cơ bản, cài đặt, thêm model API, dịch, vị trí dữ liệu |
| [Phần 2: Hướng dẫn nhà phát triển](#phần-2-hướng-dẫn-nhà-phát-triển) | Người chỉnh sửa mã nguồn | Thiết lập, cấu trúc dự án, vị trí thay đổi, quy tắc, lệnh, CI |

---

## Phần 1: Hướng dẫn người dùng

### Yêu cầu

- Windows, hoặc macOS trên máy Mac dùng chip Apple Silicon.
- Kết nối internet ở lần chạy Tesseract đầu tiên. Worker, core và dữ liệu ngôn ngữ được tải từ
  CDN và được cache sau khi tải thành công. Chưa hỗ trợ dùng hoàn toàn offline ở lần đầu.
- Kết nối internet mỗi khi dùng model API hoặc engine dịch trực tuyến.

### Cài đặt trên macOS

Bản macOS được phát hành dưới dạng `OCR7-<version>-arm64.dmg`. Bản này không được ký bằng Apple
Developer ID nên Gatekeeper sẽ chặn lần mở đầu tiên.

1. Mở file DMG và kéo **OCR7** vào **Applications**.
2. Mở OCR7. Khi macOS báo không thể xác minh ứng dụng, đóng hộp thoại, mở
   **System Settings → Privacy & Security** rồi chọn **Open Anyway** ở dòng thông báo về OCR7.
   Hoặc chạy `xattr -dr com.apple.quarantine /Applications/OCR7.app` trong Terminal.
3. Lần chụp đầu tiên sẽ hỏi quyền **Screen Recording**. Bật OCR7 trong
   **System Settings → Privacy & Security → Screen Recording**, sau đó thoát và mở lại OCR7. Khi chưa
   có quyền, thao tác chụp sẽ báo lỗi và mở trang cài đặt đó.

Trên macOS, cửa sổ dùng các nút đóng và thu nhỏ gốc của hệ thống ở góc trên bên trái. Đóng cửa sổ
không thoát ứng dụng, OCR7 vẫn chạy trên thanh menu; thoát bằng biểu tượng trên thanh menu hoặc
**Cmd+Q**.

Mỗi bản build chưa ký có danh tính mã khác nhau. Sau khi cài bản cập nhật, macOS có thể hỏi lại
quyền Screen Recording và quyền truy cập khoá OCR7 trong keychain.

### Tổng quan giao diện

| Khu vực | Chức năng |
| --- | --- |
| Header | Điều khiển cửa sổ và truy cập **Settings**. |
| Control bar | Nút chụp và tải ảnh, chọn ngôn ngữ, chọn model. |
| Result area | Văn bản nhận dạng. Có thể chỉnh sửa. |
| Action bar | Sao chép, định dạng chữ hoa/thường và **Translate**. |
| Hộp thoại Settings | Tuỳ chọn chung, engine dịch và quản lý model API. |

### Quy trình cơ bản

1. Chọn nút chụp và kéo chọn vùng màn hình cần đọc. Hoặc dùng nút tải ảnh để mở một tệp ảnh.
2. Chọn ngôn ngữ nhận dạng và model ở control bar. Danh sách model gồm Tesseract tích hợp sẵn
   và các model API đã thêm.
3. Văn bản nhận dạng xuất hiện trong result area. Chỉnh sửa nếu cần rồi sao chép.
4. Chọn **Translate** để dịch. Ngôn ngữ đích và engine được cấu hình trong **Settings**.

Kết quả OCR gốc và phần chỉnh sửa của người dùng được lưu tách biệt. Định dạng chữ hoa/thường và
văn bản được sao chép được lấy từ phần đã chỉnh sửa.

### Hộp thoại Settings

| Mục | Tuỳ chọn |
| --- | --- |
| General | **Start with system** chạy ứng dụng khi đăng nhập. **Close window after copy** ẩn cửa sổ sau khi sao chép. |
| Translation | Ngôn ngữ đích, engine (MyMemory hoặc API model) và, với engine API model, model được dùng. |
| API Models | Danh sách model đã lưu, có thao tác thêm, sửa, xoá. Mỗi mục hiển thị endpoint host, nhãn **In use** khi đang chọn và nhãn **No key** khi chưa lưu credential. |

Xoá model đang được chọn sẽ chuyển ứng dụng về Tesseract.

### Thêm model API

Mở **Settings → API Models → Add New**. Biểu mẫu có hai tab: **Providers** và
**Advanced cURL**. Dùng **Providers** khi dịch vụ có trong danh sách; dùng **Advanced cURL**
cho các API HTTP khác.

#### Tab Providers

1. Chọn nhà cung cấp: OpenAI, Gemini, Claude, Mistral, OpenRouter, Groq, DeepSeek, Google Vision
   hoặc OCR.space.
2. Có thể đổi **Name**. Mặc định là tên nhà cung cấp.
3. Nhập API key.
4. Chọn **Test**. Ứng dụng gửi một ảnh nhỏ được tạo sẵn chứa `OCR7 TEST 123` tới nhà cung cấp và
   hiển thị thời gian xử lý cùng văn bản nhận dạng. Yêu cầu này có thể được tính vào mức sử dụng
   của nhà cung cấp.
5. Chọn **Add Provider**.

Định dạng yêu cầu, endpoint và model do template của nhà cung cấp quy định và được hiển thị ở chế
độ chỉ đọc trong khung thông tin nhà cung cấp.

#### Tab Advanced cURL

Dùng tab này để kết nối API OCR chưa có template. Biểu mẫu gồm hai bước.

##### Bước 1: cung cấp yêu cầu

Chọn một trong hai cách:

- dán lệnh cURL từ tài liệu của nhà cung cấp rồi chọn **Parse cURL**, hoặc
- chọn một template trong danh sách (ví dụ upload multipart) làm điểm bắt đầu.

Đặt placeholder ảnh trong body của yêu cầu, tại vị trí cần dữ liệu ảnh:

| Placeholder | Được thay bằng |
| --- | --- |
| `{{base64}}` | Dữ liệu ảnh mã hoá Base64, không có tiền tố. |
| `{{file}}` hoặc `{{img}}` | Data URL đầy đủ, gồm cả MIME type. |
| `{{mime}}` | MIME type của ảnh, ví dụ `image/png`. |

Placeholder không phân biệt hoa/thường. Cần có **Model name** trước khi lưu model.

Cú pháp cURL được hỗ trợ:

- một URL HTTP hoặc HTTPS, đặt trực tiếp hoặc qua `--url`
- method (`-X`, `--request`), header (`-H`), dữ liệu inline (`-d`, `--data`, `--data-raw`,
  `--data-binary`), thông tin Basic (`-u`) và `-L`
- giá trị đặt trong dấu nháy và nối dòng bằng dấu gạch chéo ngược

Không hỗ trợ và sẽ báo lỗi: `-F`/`--form`, `-T`, `-K`, giá trị `@file`, `--data-urlencode`,
nhiều URL và các tuỳ chọn không xác định. Trình nhập không đọc tệp cục bộ và không thực thi lệnh.
Với việc upload tệp, dùng tuỳ chọn multipart mô tả bên dưới.

##### Bước 2: kiểm tra yêu cầu đã phân tích

Sau khi phân tích, biểu mẫu hiển thị trạng thái **Request ready** với các phần dưới đây.
**Start over** quay lại bước 1.

**1. Request**

| Trường | Mô tả |
| --- | --- |
| Method và URL | HTTP method (GET, POST, PUT, PATCH, DELETE) và URL endpoint. |
| API key | Kiểu xác thực: **Bearer token**, **Custom header** (kèm tên header, ví dụ `x-api-key`), **Basic auth** hoặc **No key**. Với Basic auth, bật *Value is already Base64 encoded* nếu giá trị đã được mã hoá. Key đã lưu có thể giữ nguyên, thay thế hoặc xoá. |
| How the image is sent | **Inside a JSON body** gửi body mẫu với placeholder đã được thay thế. **As an uploaded file (multipart form)** gửi ảnh trong trường file được đặt tên, kèm các trường văn bản tuỳ chọn. **As raw image bytes** gửi ảnh làm toàn bộ body. |

**2. Response**

| Trường | Mô tả |
| --- | --- |
| What the API returns | **JSON** (chọn trường chứa văn bản) hoặc **Plain text**. |
| Path to the text | Đường dẫn phân tách bằng dấu chấm tới trường trong JSON. Dùng số cho chỉ số danh sách và `*` cho tất cả phần tử. Để trống để tự phát hiện. |

Đường dẫn thường gặp:

| Dịch vụ | Đường dẫn |
| --- | --- |
| OpenAI, Groq | `choices.0.message.content` |
| Claude | `content.*.text` |
| Gemini | `candidates.0.content.parts.*.text` |
| Mistral OCR | `pages.*.markdown` |
| OCR.space | `ParsedResults.*.ParsedText` |

**3. Advanced options** (phần thu gọn)

| Tuỳ chọn | Mô tả |
| --- | --- |
| Extra headers | Header bổ sung. Giá trị có thể tham chiếu secret dạng `{{secret.NAME}}`. |
| Extra secrets | Credential đặt tên, được lưu mã hoá, tham chiếu bằng `{{secret.NAME}}` trong URL, header hoặc body. Mỗi secret có tên, nhãn và kiểu mã hoá (**Raw**, **Bearer** hoặc **Basic**). |
| Result delivery | **Instant**: phản hồi chứa văn bản. **Async**: gửi job rồi poll cho đến khi hoàn tất. |

Tuỳ chọn Async:

| Trường | Mô tả |
| --- | --- |
| Job URL source | Lấy URL poll từ response header hoặc từ đường dẫn JSON trong response body, cùng tên header hoặc đường dẫn. |
| Status field | Đường dẫn JSON của trạng thái job. |
| Done / Failed values | Các giá trị trạng thái phân tách bằng dấu phẩy, được coi là thành công hoặc thất bại. |
| Interval và attempts | Chu kỳ poll (250–30000 ms) và số lần thử tối đa (1–240). |

Việc poll giữ cùng origin với URL gửi job.

##### Test và lưu

- **Test** chạy cấu hình hiện tại (chưa lưu) với ảnh tổng hợp. Kết quả hiển thị trên nút và bên
  dưới nút. Kết quả tự ẩn khi cấu hình thay đổi sau đó.
- **Save Model** yêu cầu có tên model và URL. Khi sửa model có sẵn, nút hiển thị **Update Model**.

Giới hạn: ảnh tối đa 20 MB, phản hồi tối đa 10 MB, timeout 60 giây tính đến khi đọc xong response
body.

Ví dụ: API dùng JSON

```sh
curl https://api.example.com/v1/ocr \
  -H "Authorization: Bearer YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"image": "{{base64}}"}'
```

Sau khi phân tích, đặt **Path to the text** là trường chứa văn bản nhận dạng, chạy **Test**
rồi lưu.

#### Xử lý credential

API key và extra secrets được mã hoá bằng `safeStorage` của hệ điều hành. Chúng không được trả
về giao diện; khi sửa model chỉ hiển thị trạng thái đã lưu key hay chưa.

### Dịch

| Engine | Ghi chú |
| --- | --- |
| MyMemory (mặc định) | Không cần key. Giới hạn khoảng 5.000 ký tự mỗi ngày. |
| API model | Dùng model OpenAI, Gemini, Claude, OpenRouter, Groq hoặc DeepSeek đã lưu. Tiêu thụ quota của nhà cung cấp đó. |

Văn bản OCR chỉ được gửi tới dịch vụ đã chọn khi dùng **Translate**.

### Vị trí lưu dữ liệu

Dữ liệu của ứng dụng đã cài nằm ở `%APPDATA%\ocr7-app` trên Windows và
`~/Library/Application Support/ocr7-app` trên macOS, gồm `config.json` (cài đặt) và
`api-models.json` (model, credential đã mã hoá). Để reset, đóng ứng dụng và xoá thư mục này.

---

## Phần 2: Hướng dẫn nhà phát triển

### Thiết lập môi trường

Yêu cầu: Windows hoặc macOS, và Node.js 24.x (cố định trong `.nvmrc`). Đóng gói cho macOS cần máy
Mac Apple Silicon có Xcode command line tools (`codesign`).

```sh
git clone https://github.com/thangghm/OCR7.git
cd OCR7
git checkout V1.2
npm ci
npm run electron:dev
```

Ứng dụng Electron khởi động cùng với Vite dev server.

### Cấu trúc dự án

```
electron/   tiến trình chính: cửa sổ, capture, IPC, gọi API, lưu model
  services/   APIServiceMain, TranslationServiceMain, ModelRepository...
  ipc/        đăng ký các kênh IPC và kiểm tra sender
shared/     logic dùng chung cho main và giao diện (kiểu dữ liệu, validate, template provider)
src/        giao diện React
  components/ Header, ControlBar, ResultArea, ActionBar, SettingsModal...
  features/   state thuần của kết quả OCR và bản dịch
  services/   chạy Tesseract và quản lý job
tests/      Node test runner; mọi lời gọi bên ngoài đều được mock
scripts/    đóng gói, benchmark
```

### Vị trí thay đổi thường gặp

| Tác vụ | Vị trí |
| --- | --- |
| Thêm provider vào tab Providers | `shared/providerTemplates.ts` và `tests/providerTemplates.test.mjs` |
| Đổi ngôn ngữ hoặc cách dịch | `shared/translation.ts`, `electron/services/TranslationServiceMain.ts` |
| Thêm một thiết lập | `shared/contracts.ts`, `shared/validation.ts`, giá trị mặc định trong `electron/main.ts` |
| Thêm kênh IPC | `electron/ipc/registerAppIpc.ts` và `electron/preload.ts` |
| Chỉnh giao diện cài đặt | `src/components/SettingsModal.tsx` |

### Quy tắc phát triển

- Mọi dữ liệu renderer gửi lên main process được validate trong `shared/validation.ts`.
- Giữ `nodeIntegration` tắt. `contextIsolation` được bật và chỉ `window.electron` được expose.
- `electron-store` chỉ dùng ở main process.
- Tác vụ chạy lâu (OCR, gọi API, dịch) phải huỷ được và bỏ kết quả cũ khi có job mới hơn.
- Không log ảnh, văn bản OCR, key hay URL đầy đủ.
- `overlay.html` là input riêng trong `vite.config.ts` (cửa sổ chọn vùng chụp) và phải được giữ.

### Lệnh

| Lệnh | Mô tả |
| --- | --- |
| `npm run electron:dev` | Chạy ứng dụng ở chế độ phát triển |
| `npm run check` | Lint, typecheck, test và build bundle; chạy trước khi push |
| `npm test` | Chỉ chạy test |
| `npm run lint` | ESLint, không chấp nhận warning |
| `npm run typecheck` | Kiểm tra TypeScript cho giao diện và main process |
| `npm run build:app` | Build bundle, không tạo installer |
| `npm run build` | Build và tạo installer cho nền tảng hiện tại trong `release/`: installer NSIS trên Windows, DMG arm64 trên macOS |

### Tích hợp liên tục

Workflow `Checks` trên GitHub Actions chạy các bước giống `npm run check` trên Windows và macOS.
Workflow `Package Windows` và `Package macOS` được kích hoạt thủ công và chỉ tạo artifact installer;
không phát hành release. GitHub chỉ cho chạy thủ công một workflow khi file của nó đã có trên nhánh
mặc định, nên `Package macOS` chỉ dùng được sau khi nhánh này được merge vào `main`.

### Ghi chú về macOS

- Khác biệt giữa các nền tảng nằm trong `electron/main.ts`, sau các điều kiện `process.platform`.
  Header đọc `window.electron.platform` để ẩn các nút cửa sổ tự vẽ. Hành vi trên Windows không đổi.
- Trên macOS, overlay chụp màn hình không dùng chế độ toàn màn hình gốc vì chế độ đó mở một Space
  riêng cho mỗi màn hình. Thay vào đó overlay là một panel luôn nằm trên, có kích thước bằng màn hình.
- `scripts/afterPack.cjs` ký lại ứng dụng đã đóng gói theo kiểu ad hoc và kiểm tra chữ ký. Apple
  Silicon không chạy ứng dụng có chữ ký bị hỏng sau khi đóng gói.
- Nguồn icon: `imgs/icon-macos.svg` là bản vẽ gốc của `imgs/icon.icns`. Thanh menu dùng
  `imgs/trayTemplate.png` và `imgs/trayTemplate@2x.png`; macOS tự đổi màu cho hợp với thanh menu.

### Vị trí dữ liệu khi phát triển

Chạy phát triển lưu dữ liệu ở `%APPDATA%\ocr7-app-dev` (macOS:
`~/Library/Application Support/ocr7-app-dev`), tách riêng với bản đã cài, nên model thêm
lúc phát triển không xuất hiện trong ứng dụng đã cài.

---

## Giấy phép

MIT. Xem [LICENSE](LICENSE).
