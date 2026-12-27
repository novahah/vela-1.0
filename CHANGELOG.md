# Vela 1.0.1

- Nhập tệp Markdown trực tiếp vào hồ sơ, xác nhận trước khi thay nội dung và phân biệt với ghi chú không gửi cho AI.
- Gửi hướng dẫn vào đúng trường của Chat Completions khi yêu cầu có cả trường instructions. Giữ kỹ năng đã chọn khi ứng dụng gửi thêm thông báo hệ thống sau câu hỏi.
- Bổ sung lựa chọn bật Auto Skill khi tải Markdown lên, cải thiện khớp mô tả tiếng Việt ngắn. Không tự cấp quyền cho tệp cũ hay cấu hình MCP.
- Bảng điều khiển cục bộ thông báo khi GitHub có bản ổn định mới. Bản 1.0.0 cần nâng cấp thủ công lần đầu. Không tự cài đặt.

# Vela 1.0.0 — Bản duyệt

- Đổi trang đầu thành Kết nối AI, gom điều hướng theo công việc, thêm tìm kiếm không dấu và kiểm tra từng dịch vụ đã cấu hình.
- Cố định tiếng Việt, gỡ bộ chọn ngôn ngữ và nút thêm kỹ năng khỏi trình soạn Markdown.
- Tách liên kết web khỏi API, ưu tiên danh mục có gói miễn phí, giữ kết nối tự thêm.
- Tách hướng dẫn khi lịch sử chứa khối hệ thống nguyên văn của một hồ sơ khác đã lưu.
- Đóng gói cho Linux và Windows, dùng Node.js đã cài trên máy.
