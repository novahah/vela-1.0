# Vela

[English](../README.md) · [Hướng dẫn tiếng Việt](../gitbook/content/vi/index.md)

Vela chạy trên máy của bạn, gom nhiều nhà cung cấp AI về một địa chỉ API tương thích OpenAI. Mỗi mô hình, bí danh (alias) hoặc combo có thể dùng lời nhắc và quy tắc riêng. Nội dung yêu cầu vẫn được gửi tới nhà cung cấp bạn chọn.

## Chạy từ mã nguồn

Dùng Node.js 22.24.0 và npm. Đây là bản dựng riêng, không cài theo tên gói trên npm. Nếu đang dùng 9Router, hãy kiểm tra `DATA_DIR` trước khi dựng: bỏ biến cũ hoặc chọn **thư mục mới** bằng đường dẫn tuyệt đối. Vela mặc định dùng `~/.vela` (Windows: `%APPDATA%\vela`). Đừng để hai ứng dụng ghi vào cùng cơ sở dữ liệu.

Đặt `INITIAL_PASSWORD` riêng trong môi trường hoặc `.env.local` trước lần chạy đầu. Tham khảo [`.env.example`](../.env.example), thay giá trị mẫu và không chia sẻ tệp chứa bí mật. Trong thư mục gốc:

```sh
npm install
npm run build
npm start
```

Mở [bảng điều khiển](http://127.0.0.1:20127/dashboard), thêm nhà cung cấp rồi tạo khóa API của Vela. Địa chỉ cho ứng dụng tương thích OpenAI là `http://127.0.0.1:20127/v1`. Nếu cổng đã bận, sau khi dựng hãy chạy `node custom-server.js --hostname 127.0.0.1 --port 20129` thay cho `npm start`, rồi đổi cổng trong các địa chỉ trên. [CLI](../cli/README.md) và [Docker](../DOCKER.md) mặc định dùng cổng `20128`.

## Hồ sơ tác nhân (Agent Profiles)

1. Vào [Hồ sơ tác nhân](http://127.0.0.1:20127/dashboard/agent-profiles) và bật tính năng. Mặc định tính năng này tắt. **Quy tắc chung** cho mọi cuộc trò chuyện có thể là `- Trả lời bằng tiếng Việt.`
2. Chọn **Hồ sơ mới**. Nhập **Chỉ dẫn hệ thống** để định vai trò và viết quy tắc Markdown trong **AGENTS.md**. Có thể dán nội dung hoặc chọn **Nhập .md**; Vela lưu bản sao văn bản, không theo dõi tệp trên máy. Không đưa bí mật vào phần này.
3. Chọn **Thêm đối tượng** rồi gán một hoặc nhiều ID mô hình, bí danh hoặc combo. Bật hồ sơ và chọn **Lưu thay đổi**. Yêu cầu tiếp theo dùng cấu hình mới, không cần khởi động lại.

**Một mô hình, hai vai trò:** tạo hồ sơ kiểm tra mã, vào **Bí danh → Bí danh mới**, đặt `reviewer`, chọn mô hình đang dùng rồi **Tạo và gán**. Lời nhắc: “Rà soát tính đúng đắn của thay đổi.” Quy tắc: `- Xếp các lỗi theo mức độ nghiêm trọng.` Tạo hồ sơ thứ hai với bí danh `teacher` trỏ đến chính mô hình ấy, lời nhắc: “Giải thích từng bước bằng ví dụ.” Bí danh được tạo riêng; nhớ lưu cả hồ sơ.

Trong ứng dụng khách, chọn `reviewer` hoặc `teacher` làm tên mô hình (`model`), không chọn ID gốc. Làm mới danh sách mô hình nếu cần. Khi trùng mục tiêu, Vela ưu tiên tên bí danh hoặc combo mà ứng dụng gửi, sau đó `provider/model`, cuối cùng là tên mô hình không có tiền tố. Tên phân biệt hoa thường. Nếu vẫn bằng nhau, hồ sơ đang bật có nội dung nằm trên cùng sẽ được chọn.

Mỗi yêu cầu nhận quy tắc chung và tối đa một hồ sơ. Hồ sơ gán cho combo được giữ khi đổi mô hình dự phòng; nếu không có, Vela xét mô hình thực tế ở mỗi lần thử. Các chỉ dẫn sẵn có từ ứng dụng và [Custom Prompt toàn cục](http://127.0.0.1:20127/dashboard/token-saver#custom-prompts) vẫn có hiệu lực độc lập.

## Chuyển từ 9Router

Giữ nguyên ứng dụng và dữ liệu cũ. Chạy Vela trên cổng khác, tốt nhất dùng hồ sơ trình duyệt riêng. Sao lưu cấu hình ứng dụng khách rồi thử **một ứng dụng** với địa chỉ mới, khóa Vela và đúng tên mô hình hoặc bí danh. Gửi một câu hỏi thử trước khi chuyển ứng dụng khác. Để quay lại, chỉ cần khôi phục địa chỉ, khóa và mô hình cũ.

Vela là nhánh độc lập của 9Router (decolua và cộng sự), từ commit `e6214d7`, theo [giấy phép MIT](../LICENSE).
