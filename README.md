# Vela 1.0.0

Vela là cổng AI cá nhân chạy trên máy của bạn. Bảng điều khiển tiếng Việt giúp quản lý kết nối, chọn mô hình, theo dõi mức sử dụng và dùng chung một địa chỉ API cho các công cụ lập trình.

Mỗi mô hình có thể dùng một hồ sơ trợ lý riêng. Dán nội dung Markdown vào ô **AGENTS.md** của hồ sơ, gán mô hình, bật và lưu. Vela không tự đọc tệp trên máy theo tên. **Thư viện kỹ năng** giúp soạn và lưu hướng dẫn dùng lại.

## Mã nguồn

- `src/`: giao diện Next.js, API, hồ sơ và dữ liệu SQLite.
- `open-sse/`: chuyển đổi yêu cầu, định tuyến và xử lý phản hồi theo luồng.
- `cli/`: trình khởi chạy và công cụ dựng ứng dụng. `tests/`: kiểm thử Vitest.

Dùng Node.js từ 22.24.0 và npm. Cài phụ thuộc rồi chạy bản phát triển:

```sh
npm install
npm --prefix cli install
npm --prefix tests install
npm run dev
```

Mở <http://127.0.0.1:20127/dashboard/providers>. Dùng thư mục `DATA_DIR` riêng nếu đang chạy một bản khác. Dựng bản CLI bằng `npm --prefix cli run build`. Cổng mặc định của bản CLI là `20128`.

Kho này chỉ chứa mã nguồn. Nếu cần tích hợp yêu cầu thông tin xác thực, đặt biến môi trường tương ứng theo [.env.example](.env.example) cho tiến trình Vela. Không đưa khóa, cookie, dữ liệu cá nhân hay bản sao lưu vào Git.

## Đóng góp

Bạn có thể báo lỗi, đề xuất tính năng hoặc gửi Pull Request từ bản fork của mình. Xem [hướng dẫn đóng góp](CONTRIBUTING.md) để chạy kiểm thử và gửi thay đổi.

## Giấy phép

Vela kế thừa mã nguồn của 9Router theo [giấy phép MIT](LICENSE). Giữ nguyên thông báo bản quyền của decolua và các tác giả đóng góp.
