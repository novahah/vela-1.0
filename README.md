# Vela 1.0.0

## English

**Vela’s default catalog lists only AI providers that offer free access.** Vela runs on your computer and gives your coding tools a single API endpoint. Use the Vietnamese dashboard to switch models, track usage, and save separate instructions for each model.

Each provider sets its own free usage limits. Some offer both free and paid models. Connections you add yourself or saved previously may incur charges.

## Tiếng Việt

**Danh mục mặc định của Vela chỉ tổng hợp các nhà cung cấp AI có lựa chọn miễn phí.** Vela chạy trên máy của bạn và cung cấp một địa chỉ API dùng chung cho các công cụ lập trình. Từ bảng điều khiển tiếng Việt, bạn có thể chuyển mô hình, theo dõi mức sử dụng và lưu hướng dẫn riêng cho từng mô hình.

Mỗi nhà cung cấp tự quy định hạn mức miễn phí. Một số nơi có cả mô hình miễn phí và trả phí. Các kết nối bạn tự thêm hoặc đã lưu từ trước có thể phát sinh chi phí.

Để đặt hướng dẫn riêng, dán nội dung Markdown vào ô **AGENTS.md** của hồ sơ trợ lý, gán mô hình, bật và lưu. Vela không tự đọc tệp trên máy theo tên. **Thư viện kỹ năng** giúp soạn và lưu hướng dẫn dùng lại.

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
