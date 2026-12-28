# Vela 1.0.3

- Gộp các bản sửa của 1.0.2 chưa phát hành để nâng cấp trực tiếp từ 1.0.0 hoặc 1.0.1.
- Khi gửi lại lịch sử DeepSeek qua OpenCode Go Responses, giữ phần tóm tắt đúng lượt và nhóm các lệnh gọi công cụ song song. Không gửi lại mã định danh hay dữ liệu mã hóa của phiên cũ.
- Khi chuyển sang Cursor, đánh dấu vị trí ảnh chưa được hỗ trợ thay vì để trống nội dung. Không gửi đường dẫn hoặc dữ liệu ảnh dưới dạng văn bản.

# Vela 1.0.2 — Bản thử nghiệm

- Sửa mất ảnh trong lịch sử Claude khi chuyển sang Chat Completions, giữ thứ tự kết quả công cụ, mốc cache và chỉ dẫn hệ thống. Giữ lựa chọn không gọi công cụ và nhận đúng ảnh từ Responses khi chuyển sang Kiro.
- Tách yêu cầu tìm kiếm web khỏi điều kiện tự đổi mô hình; sửa bí danh viết hoa, giới hạn đầu ra, phân loại và thông tin giá trong danh mục đã lưu.
- OpenCode Go chuyển đúng dữ liệu Chat sang Responses, không gửi tham số dừng không được hỗ trợ và không sửa dữ liệu đầu vào khi thử lại.
- Sửa trạng thái biểu mẫu, dữ liệu về muộn trên bảng điều khiển, trang CLI, thống kê, phân trang và so sánh phiên bản có tiền tố v.
- Bổ sung kiểm thử hồi quy và cách ly kết nối bên ngoài trong các bài kiểm thử cục bộ.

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
