# OCR7

Ứng dụng desktop OCR dùng Electron, React và Tesseract, hỗ trợ cấu hình API OCR.
Nhánh phát triển hiện hành: **V1.2**.

## Chuẩn bị

- Windows để chạy Electron/capture và đóng gói NSIS.
- Node.js **24.x** (xem `.nvmrc`), npm đi kèm Node.
- Clone repo, checkout `V1.2`, rồi chạy:

```sh
npm ci
npm run check
```

`npm ci` cài đúng lockfile; cần mạng/cache cho dependencies và Electron binary.
Node 24 dùng cho tooling/tests, không thay phiên bản Node nhúng trong Electron.

## Lệnh làm việc

| Lệnh | Chức năng |
| --- | --- |
| `npm run electron:dev` | Chạy ứng dụng Electron ở chế độ phát triển |
| `npm run dev` | Chạy Vite và tích hợp Electron theo vite.config.ts |
| `npm run lint` | ESLint cho TS/TSX, scripts và tests; không chấp nhận warning |
| `npm run typecheck` | TypeScript kiểm tra renderer và main/preload/Vite config |
| `npm test` | 81 tests baseline/P1/P2/P3 bằng Node test runner, không gọi API thật |
| `npm run build:app` | Build renderer/main/preload, không tạo installer |
| `npm run check` | Lint → typecheck → tests → build bundle, dừng khi lỗi |
| `npm run build` | Typecheck, build bundle và tạo installer Windows trong release/ |

Node test runner chạy trực tiếp module TS bằng type stripping; TypeScript vẫn được kiểm tra
riêng bởi `typecheck`. Tests là `.test.mjs` dưới `tests/`; fixtures giả ở `tests/fixtures/`.
Khi thêm test ở thư mục con, cập nhật glob của script `test` để chúng được chạy.
Không cần test runner dependency hoặc config riêng.

## Checks và giới hạn

Workflow [Checks](.github/workflows/checks.yml) chạy trên Windows với Node 24 khi push/PR vào
`V1.2` hoặc `main`; cũng có thể chạy thủ công. CI dùng `npm ci` rồi chạy cùng các bước của `check`.
Không cần secret hoặc API account cho checks. Workflow không tạo/publish installer.

Tests bảo vệ baseline đến P3: disposer IPC, job identity/stale results, worker cancellation,
API cancellation, timeout/limits, log redaction, runtime contract validation, sender capability,
model migration/credential recovery, cURL/auth/MIME/response và edited-result state.
R01–R09 và R11 đã được xử lý; phần capture R10 còn mở theo
vẫn cần smoke test ở các giai đoạn tiếp theo.

## Tài liệu


Không commit cấu hình riêng, credentials, dependencies hoặc thư mục build/release.
