# Vela 1.1.2

- Tự động xoay IP qua dịch vụ phụ trợ OpenCode Infinite (`POST /rotate?attempts=1`, dùng cơ chế single-flight tránh xoay trùng khi nhiều yêu cầu cùng gặp lỗi) và thử lại yêu cầu khi nhận `429 FreeUsageLimitError`. Chỉ ghi cooldown khi xoay IP thất bại hoặc hết lượt thử (mặc định 3 lượt qua `OPENCODE_INFINITE_AUTO_ROTATE_ATTEMPTS`, tắt bằng `OPENCODE_INFINITE_AUTO_ROTATE=0`).
- Giữ nguyên mã phiên (`x-opencode-session`), dừng ngay khi người dùng hủy yêu cầu, chỉ hủy thân phản hồi `429` cũ sau khi đã xoay IP thành công để không làm mất thông báo gốc nếu xoay thất bại, và xóa cache sức khỏe sidecar sau mỗi lượt xoay.
- Sửa lỗi khóa nút **Xoay IP** trên thẻ OpenCode Infinite và `POST /api/providers/opencode/infinite` khi đang chờ cooldown: nay vẫn có thể xoay IP thủ công để thoát cooldown ngay khi sidecar còn trực tuyến (tự đặt lại mạch khi xoay thành công), đồng thời vẫn giữ nguyên chặn `429` đối với `reset-circuit` khi cooldown đang mở. Việt hóa nhãn nút trên thẻ.

# Vela 1.1.1

- Hỗ trợ trạng thái `controlProtocol: 2` và cờ `blocked` (fail-closed) từ dịch vụ phụ trợ OpenCode Infinite `0.8.1`. Khi sidecar đang khóa đường truyền vì chưa có tuyến khả dụng, Vela giữ trạng thái **Chưa sẵn sàng** và không gửi yêu cầu qua đường truyền đang bị khóa.
- Ghi rõ OpenCode Infinite là dịch vụ phụ trợ loopback tích hợp cho Vela; gói Vela không cài kèm binary sidecar.
- Bao gồm toàn bộ thay đổi từ 1.0.4 đến 1.1.0 chưa phát hành trên GitHub.

# Vela 1.1.0

- Tìm theo tên, tiền tố hoặc trạng thái trên trang Kết nối AI. Đếm kết nối đang bật, báo riêng kết quả hỗn hợp, lỗi và chưa kiểm tra. Phân biệt kết quả API với phiên Web và OpenCode Infinite.
- Hiển thị tiến độ khi kiểm tra lần lượt. Cho phép dừng hàng đợi và bỏ qua kết quả đến muộn. Tránh kiểm tra trùng lặp và giới hạn số lượt kiểm tra mô hình đồng thời.
- Gộp yêu cầu tra cứu bản phát hành từ nhiều thẻ. Thử lại sớm hơn khi GitHub trả dữ liệu không dùng được. Chỉ liên kết đến thẻ ổn định hợp lệ trong kho Vela, không tự cài đặt.

# Vela 1.0.9

- Kiểm tra dữ liệu trong bản sao lưu trước khi nhập, gồm tiền tố dịch vụ trùng, nhóm mô hình, bí danh và bảng giá. Không đưa nội dung tệp vào thông báo lỗi phân tích.
- Trước khi thay cấu hình, cho biết số bản ghi, trạng thái Ruler và hồ sơ, cảnh báo giới hạn khóa bị thiếu. Yêu cầu xác nhận rõ ràng và ngăn gửi lặp.
- Xuất dữ liệu nhất quán tại một thời điểm. Nếu đọc lại cấu hình ngay sau khi nhập thất bại, hoàn tác thay đổi trong cùng giao dịch.

# Vela 1.0.8

- Ruler phân biệt bản đang áp dụng với bản nháp. Xem trước nội dung dưới dạng văn bản trên máy. Nhắc khi bỏ thay đổi chưa lưu.
- Nếu hai thẻ cùng sửa Ruler, giữ bản nháp ở thẻ lưu sau để người dùng so sánh trước khi ghi đè. Ứng dụng cũ vẫn có thể lưu mà không gửi điều kiện so sánh.
- Kiểm tra chỉ dẫn theo từng định dạng chat, kể cả Responses Lite. Không coi đoạn trích trong lời người dùng là quy tắc đã gắn. Dừng gửi nếu không thể thêm quy tắc vào đúng trường.

# Vela 1.0.7

- Kiểm tra API tương thích và OpenCode Free không còn báo thành công khi danh mục trống hoặc phản hồi thử mô hình sai định dạng. Phân biệt hết thời gian chờ với lỗi kết nối.
- Sao chép và kiểm tra mô hình bằng cùng một tên, nhận cả bí danh đã lưu và báo lỗi ngay tại từng mô hình. Dùng ID dịch vụ nếu tiền tố không hợp lệ hoặc trùng tên dịch vụ có sẵn.
- Giữ đường dẫn riêng của máy chủ khi chuẩn hóa địa chỉ Claude Code, Codex và OpenCode. Không ghi đè tệp cấu hình không đọc được hoặc tự mang thông tin xác thực cũ sang địa chỉ mới.

# Vela 1.0.6

- OpenCode Infinite phân biệt chưa cấu hình, đã tắt và ngoại tuyến. Thẻ dịch vụ hiển thị giờ thử lại, đếm ngược ngay cả khi đồng hồ trình duyệt bị lệch và tự kiểm tra trạng thái khi hết thời gian chờ.
- Đọc `Retry-After` theo số giây hoặc ngày giờ HTTP. Bỏ qua mốc không hợp lệ và kiểm tra lại trạng thái khi cấu hình dịch vụ thay đổi.
- Dừng thử lại khi người dùng hủy yêu cầu. Giữ nội dung lỗi hạn mức và bổ sung thời gian chờ nếu Vela vừa tạm ngừng gửi mà phản hồi chưa có `Retry-After`.

# Vela 1.0.5

- Thêm trang Ruler cho quy tắc Markdown chung, độc lập với hồ sơ và kỹ năng. Lưu vào cấu hình và bản sao lưu. Kiểm tra trường chỉ dẫn trước khi gửi từng lượt chat.
- Tìm OpenCode Infinite ngay ở trang Kết nối AI. Tôn trọng thời gian chờ và báo lỗi khi dịch vụ phụ trợ không sẵn sàng. Không tự đổi địa chỉ mạng hoặc phiên khi gặp giới hạn. Phân biệt sidecar đã tắt, không phản hồi và phản hồi lỗi.
- Chuẩn hóa đường dẫn Claude Code, Messages, Chat Completions và Responses. Dùng đúng giao thức khi kiểm tra, nhận danh sách mô hình dạng chuỗi hoặc đối tượng, bỏ qua kết nối đã tắt khi chạy lần lượt.
- Bao gồm các thay đổi 1.0.4 chưa phát hành trên GitHub.

# Vela 1.0.4

- Kiểm tra tệp sao lưu trước khi thay cấu hình. Hiển thị số kết nối, hồ sơ, khóa API và nhóm proxy để xác nhận. Từ chối tệp thiếu mục, sai cấu trúc hoặc trùng bản ghi thay vì ghi đè một phần.
- Lưu và khôi phục đúng hạn mức, chu kỳ đặt lại và ngày hết hạn của khóa API. Giữ độ ưu tiên bằng 0, cập nhật giá và biểu mẫu sau khi nhập. Cảnh báo khi bản sao cũ thiếu thông tin giới hạn.
- Khi chuyển Chat Completions sang Responses, giữ chỉ dẫn hệ thống và nhà phát triển theo thứ tự, lựa chọn công cụ và thiết lập gọi song song. Phân biệt mã lệnh dài có cùng tiền tố, bỏ kết quả của lệnh không có tên và không dùng lại tóm tắt qua kết quả công cụ.
- Auto Skill bỏ qua thông báo đổi cài đặt và phân biệt yêu cầu mới nằm giữa các thông báo với nội dung của lượt trước.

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
