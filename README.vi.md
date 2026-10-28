<div align="center">

<img src="imgs/logo-wide.svg" alt="Logo OCR7" width="256">

# OCR7

Sao chép chữ từ bất kỳ đâu trên màn hình.

[English](README.md) · **Tiếng Việt**

[![Phiên bản](https://img.shields.io/badge/version-2.0.0-0ea5e9?style=flat-square)](https://github.com/thangghm/OCR7/releases/latest)
![Nền tảng](https://img.shields.io/badge/Windows_x64_%7C_macOS_arm64-555?style=flat-square)
[![Giấy phép](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)](LICENSE)

</div>

## Giới thiệu

OCR7 là công cụ desktop nhỏ dành cho người thường xuyên cần lấy chữ mà không bôi đen được: tài liệu
scan, ảnh chụp màn hình trong chat, slide trong cuộc gọi video, hộp thoại báo lỗi, chữ trong ảnh. Bấm
phím tắt, kéo chọn vùng, và chữ đã sẵn sàng để dán.

Ứng dụng phù hợp với công việc văn phòng, học tập và nghiên cứu, dịch thuật, hỗ trợ kỹ thuật hay lập
trình, khi cần chuyển chữ từ nơi này sang nơi khác thật nhanh. OCR7 chạy nền, mở ra khi bấm phím tắt
và không làm phiền vào lúc khác.

Chữ được nhận dạng ngay trên máy: bằng Apple Vision trên macOS và bằng Tesseract trên Windows. Với
nội dung khó hơn như chữ viết tay hoặc bố cục phức tạp, OCR7 có thể gửi ảnh tới dịch vụ OCR hoặc mô
hình AI bằng API key của bạn. Chữ nhận dạng được cũng có thể dịch sang ngôn ngữ khác.

OCR7 miễn phí và mã nguồn mở.

## Cài đặt

Tải bộ cài cho hệ điều hành của bạn ở
[bản phát hành mới nhất](https://github.com/thangghm/OCR7/releases/latest).

| Hệ điều hành | Tệp |
| --- | --- |
| Windows 10 hoặc 11, 64-bit | `OCR7_2.0.0_x64-setup.exe` |
| macOS 14 trở lên, Apple Silicon | `OCR7_2.0.0_aarch64.dmg` |

OCR7 không được ký số, nên Windows và macOS sẽ cảnh báo ở lần chạy đầu. Các bước dưới đây chỉ cần làm
một lần.

### Windows

1. Chạy `OCR7_2.0.0_x64-setup.exe`.
2. Nếu SmartScreen hiện **Windows protected your PC**, chọn **More info**, rồi **Run anyway**.
3. Bộ cài cài OCR7 cho người dùng hiện tại và thêm vào Start menu.

### macOS

1. Mở `OCR7_2.0.0_aarch64.dmg` và kéo **OCR7** vào **Applications**.
2. Mở OCR7. macOS sẽ chặn vì ứng dụng không đến từ nhà phát triển được xác minh.
3. Mở **System Settings → Privacy & Security**, kéo xuống dòng thông báo về OCR7 và chọn
   **Open Anyway**. Hoặc chạy lệnh:

   ```sh
   xattr -dr com.apple.quarantine /Applications/OCR7.app
   ```

4. Ở lần chụp đầu tiên, macOS hỏi quyền ghi màn hình. Bật OCR7 trong
   **System Settings → Privacy & Security → Screen & System Audio Recording**, rồi thoát OCR7 và mở
   lại.

Sau khi cập nhật, macOS có thể coi OCR7 là ứng dụng mới. Nếu không chụp được dù quyền vẫn đang bật,
hãy thoát OCR7, xoá nó khỏi danh sách Screen & System Audio Recording bằng nút **−**, mở lại và cho
phép lần nữa. Có thể reset bằng lệnh `tccutil reset ScreenCapture com.ocr7.desktop`.

## Sử dụng

1. Bấm `Ctrl+Alt+Shift+C` trên Windows hoặc `Cmd+Option+Shift+C` trên macOS, hoặc bấm nút chụp.
2. Kéo chọn vùng có chữ. Bấm `Esc` để huỷ.
3. Chữ hiện ra trong cửa sổ OCR7. Sửa nếu cần, rồi sao chép hoặc dịch.

Cũng có thể mở một tệp ảnh bằng nút upload hoặc kéo-thả ảnh vào cửa sổ.

Phần Settings gồm phím tắt, ngôn ngữ nhận dạng (tối đa ba cùng lúc, trong số tiếng Anh, Việt, Trung,
Nhật, Hàn, Nga, Đức, Pháp và Tây Ban Nha), tự động sao chép, dọn văn bản, lịch sử và khởi động cùng hệ
thống. Đóng cửa sổ thì OCR7 vẫn chạy ở khay hệ thống hoặc menu bar; thoát hẳn từ đó.

### Model API

Để dùng dịch vụ OCR hoặc mô hình AI, mở **Settings → Model → Add New**. Có sẵn template cho OpenAI,
Gemini, Claude, Mistral, OpenRouter, Groq, DeepSeek, Google Cloud Vision và OCR.space: dán API key,
chọn **Test**, rồi lưu. Dịch vụ khác có thể thêm từ lệnh cURL, đặt `{{base64}}`, `{{file}}` hoặc
`{{mime}}` vào chỗ của ảnh và chỉ ra đường dẫn tới chữ trong phản hồi. Mỗi yêu cầu giới hạn ảnh 20 MB,
phản hồi 10 MB và 60 giây.

### Quyền riêng tư

- Nhận dạng có sẵn không gửi ảnh đi đâu. Trên Windows, lần chạy đầu tải dữ liệu ngôn ngữ của
  Tesseract và lưu lại.
- Ảnh chỉ được gửi tới model API khi model đó đang được chọn. Chữ chỉ được gửi đi dịch khi bấm
  **Translate**. MyMemory, dịch vụ dịch mặc định, miễn phí với khoảng 5.000 ký tự mỗi ngày.
- API key được giữ trong Keychain trên macOS và Credential Manager trên Windows.
- Settings, model và lịch sử (nếu bật) được lưu trong `%APPDATA%\com.ocr7.desktop` trên Windows và
  `~/Library/Application Support/com.ocr7.desktop` trên macOS. Xoá thư mục này để đưa OCR7 về trạng
  thái ban đầu.

## Phát triển

OCR7 là ứng dụng [Tauri](https://tauri.app). Giao diện viết bằng React và TypeScript; lõi viết bằng
Rust, với Swift cho phần chụp màn hình và Apple Vision trên macOS. Trên Windows, phần chọn vùng được vẽ
bằng cửa sổ layered gốc (`src-tauri/src/overlay_win.rs`) thay vì web view, vì web view trong suốt làm đen
video do GPU render phía sau. Giao diện chỉ giao tiếp với lõi qua
`src/platform/tauriBridge.ts`; lõi kiểm tra lại mọi yêu cầu và không để API key tới giao diện.

Yêu cầu: Node.js 24 (xem `.nvmrc`), Rust stable và
[các yêu cầu của Tauri](https://tauri.app/start/prerequisites/) cho hệ điều hành của bạn (Xcode
Command Line Tools trên macOS; Microsoft C++ Build Tools và WebView2 trên Windows).

```bash
npm ci
npm run dev        # chạy ứng dụng ở chế độ phát triển
npm run check      # lint, typecheck, test và build giao diện
cargo test --manifest-path src-tauri/Cargo.toml
npm run build      # ứng dụng và bộ cài trong src-tauri/target/release/bundle/
```

Khi chạy phát triển, ứng dụng dùng chung thư mục dữ liệu và key đã lưu với bản đã cài.

CI chạy kiểm tra và test Rust trên Windows và macOS cho mỗi lần push lên `main`. Hai workflow
`Package Windows` và `Package macOS` build bộ cài khi được chạy tay.

## Giấy phép

MIT. Xem [LICENSE](LICENSE).
