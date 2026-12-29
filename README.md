# Vela 1.1.2

## English

**Vela’s default catalog lists only AI providers that offer free access.** Vela runs on your computer and gives your coding tools a single API endpoint. Use the Vietnamese dashboard to switch models, track usage, and save separate instructions for each model.

Connection filters show saved API results, not a live check of your web session. Stopping a check cancels the queue, but a request already sent can still count toward your usage.

Each provider sets its own free usage limits. Some offer both free and paid models. Connections you add yourself or saved previously may incur charges.

[Download for Linux or Windows](https://github.com/novahah/vela-1.0/releases/latest) · Node.js 22.24.0 or later. Version 1.0.0 needs a manual upgrade. From 1.0.1, the local dashboard checks GitHub for new stable releases but never installs updates automatically.

## Tiếng Việt

**Danh mục mặc định của Vela chỉ tổng hợp các nhà cung cấp AI có lựa chọn miễn phí.** Vela chạy trên máy của bạn và cung cấp một địa chỉ API dùng chung cho các công cụ lập trình. Từ bảng điều khiển tiếng Việt, bạn có thể chuyển mô hình, theo dõi mức sử dụng và lưu hướng dẫn riêng cho từng mô hình.

Mỗi nhà cung cấp tự quy định hạn mức miễn phí. Một số nơi có cả mô hình miễn phí và trả phí. Các kết nối bạn tự thêm hoặc đã lưu từ trước có thể phát sinh chi phí.

## Kiểm tra kết nối AI

1. Tìm theo tên dịch vụ, tiền tố hoặc trạng thái, có thể gõ không dấu. Chọn **Có kết nối lỗi**, **Có kết nối chưa kiểm tra** hoặc **Kết quả hỗn hợp** để tìm dịch vụ cần xem. Một dịch vụ có thể thuộc nhiều bộ lọc.
2. Xem số kết nối đang bật và kết quả đã lưu trong danh sách. Đây không phải phép thử trực tiếp. Kết quả API không xác nhận phiên đăng nhập Web hay trạng thái OpenCode Infinite.
3. Mở dịch vụ, chọn **Kiểm tra lần lượt** để xem tiến độ. **Dừng kiểm tra** ngăn các lượt tiếp theo. Yêu cầu đã gửi vẫn có thể hoàn tất và tính vào hạn mức.

## Ruler và kết nối

- Vào **Ruler**, soạn hoặc nhập Markdown rồi chọn **Xem trước quy tắc** để đọc văn bản ngay trên máy. Chọn **Bật Ruler khi lưu** rồi **Lưu quy tắc**. Mặc định tắt. Chỉ bản đã lưu mới áp dụng từ lượt chat tiếp theo. Tắt rồi lưu để giữ nội dung mà không gửi.
- Nếu thẻ khác đã lưu trước, chọn **Tải bản mới để so sánh**. Bản nháp vẫn còn trên trang. **Bỏ thay đổi** để dùng bản đã lưu hoặc lưu và xác nhận thay thế bản mới nhất. Không đóng thẻ nếu muốn giữ nội dung chưa lưu.
- Khi bật, Vela gắn quy tắc vào từng yêu cầu chat, kể cả khi dùng hồ sơ, kỹ năng, bí danh hoặc chuyển mô hình trong nhóm. Nếu không gắn được chỉ dẫn, Vela trả lỗi trước khi gửi. Ruler khác với ghi chú dùng lại trong Hồ sơ trợ lý.
- Quy tắc được gửi cho nhà cung cấp. Không nhập khóa hay mật khẩu. Đây là chỉ dẫn cho mô hình, không phải cơ chế bảo đảm câu trả lời tuân thủ. Không áp dụng cho embedding hoặc các API tạo tệp đa phương tiện riêng.
- **Kết nối AI → OpenCode Free → Kết nối → OpenCode Infinite**: tìm “OpenCode Inf” để mở thẻ dịch vụ phụ trợ (chỉ tích hợp cho Vela, hỗ trợ sidecar `0.8.1` / `controlProtocol: 2` và trạng thái khóa fail-closed `blocked`). Khi gặp `429 FreeUsageLimitError`, Vela tự xoay IP theo cơ chế single-flight và thử lại tối đa 3 lượt (`OPENCODE_INFINITE_AUTO_ROTATE=0` để tắt, `OPENCODE_INFINITE_AUTO_ROTATE_ATTEMPTS` để chỉnh). Khi đang chờ cooldown, nút **Xoay IP** vẫn dùng được nếu sidecar còn trực tuyến. Gói Vela không cài kèm dịch vụ này và không tự gửi trực tiếp nếu mất kết nối.
- **Đang chờ**: xem thời điểm thử lại sớm nhất và đồng hồ đếm ngược. Khi hết giờ, thẻ chỉ cập nhật trạng thái, không tự gửi lại câu hỏi. **Đã kết nối** không bảo đảm từng mô hình còn hạn mức.
- **Trò chuyện trên web**: liên kết trang chính thức tách biệt với API. Chọn đúng giao thức Chat, Responses hoặc Anthropic Messages khi thêm API. Gói web không thay cho quyền truy cập API. Đọc được danh mục không có nghĩa là mọi mô hình đều dùng được.
- **Mô hình**: bật ít nhất một kết nối, kiểm tra tên đầy đủ rồi chọn **Kiểm tra** ở đúng dòng. Thao tác có thể dùng hạn mức. Nếu tiền tố trùng dịch vụ có sẵn hoặc không hợp lệ, Vela dùng ID dịch vụ thay thế khi sao chép và kiểm tra.
- **Công cụ dòng lệnh**: khi đổi địa chỉ Claude Code, Codex hoặc OpenCode, kiểm tra lại máy chủ và khóa đã chọn. Nếu Vela báo không thể đọc cấu hình, hãy sao lưu rồi sửa tệp cũ trước khi áp dụng lại.

## Tải và cập nhật

**[Tải Vela cho Linux và Windows](https://github.com/novahah/vela-1.0/releases/latest)**. Cần Node.js từ 22.24.0. Giải nén toàn bộ gói, chạy `./vela` trên Linux hoặc `.\vela.cmd` trên Windows. Xem [hướng dẫn](cli/README.md).

- **Đang dùng 1.0.0:** bản cũ không có chức năng kiểm tra cập nhật. Dừng Vela, sao lưu thư mục dữ liệu rồi giải nén bản mới vào thư mục khác và chạy với cùng `DATA_DIR`. Không chạy hai bản cùng lúc trên một thư mục dữ liệu.
- **Từ 1.0.1:** khi mở bảng điều khiển trực tiếp trên máy, Vela kiểm tra bản ổn định mới nhất trên GitHub. Vela lưu kết quả hợp lệ trong bộ nhớ 6 giờ. Nếu tra cứu thất bại, lần kiểm tra tiếp theo có thể thử lại sau 15 phút. Chọn **Tải bản cập nhật** hoặc **Để sau**. Không tự tải gói, cài đặt hay khởi động lại. Đặt `VELA_CHECK_UPDATES=0` trước khi chạy để tắt kiểm tra.

## Đưa hướng dẫn và kỹ năng vào yêu cầu AI

1. Mở **Hồ sơ trợ lý**, bật tính năng, tạo hoặc chọn hồ sơ, gán đúng mô hình hoặc bí danh. Tại **AGENTS.md**, chọn **Nhập .md** (kể cả `agen.md`) hoặc dán nội dung. Bật hồ sơ rồi **Lưu thay đổi**. Vela gửi nội dung đã lưu, không tự đọc đường dẫn hoặc đồng bộ tệp trên ổ đĩa. Ghi chú dùng lại không được gửi.
2. Trong **Thư viện kỹ năng**, chọn **Bật Auto Skill cho lần tải Markdown tiếp theo** trước khi tải tệp tin cậy. Với tệp đã lưu, mở **Auto Skill**, bật và tích chọn kỹ năng. Có thể thử một yêu cầu mẫu hoặc gọi đích danh bằng `@ten-skill`. Khi yêu cầu cục bộ khớp, Vela gửi toàn văn tối đa hai kỹ năng (tổng 16.384 ký tự) đến nhà cung cấp, không gửi cấu hình MCP.
3. Gửi yêu cầu từ ứng dụng trỏ tới API Vela trên máy. Hướng dẫn và kỹ năng không áp dụng cho trang trò chuyện mở trực tiếp trên website của nhà cung cấp.

## Sao lưu và khôi phục cấu hình

Trong **Giao diện và dữ liệu**, chọn **Tải bản sao lưu** trước khi thay đổi cấu hình. Tệp JSON có thể chứa khóa API và thông tin đăng nhập, vì vậy hãy cất riêng và không chia sẻ.

Chọn **Khôi phục từ tệp** và chỉ dùng tệp tin cậy. Kiểm tra tên tệp, số lượng bản ghi, trạng thái Ruler, hồ sơ và cảnh báo về quyền của khóa. Khôi phục **thay thế** cấu hình, không gộp hai bản. Nếu tệp thiếu Ruler hoặc hồ sơ, dữ liệu tương ứng hiện có sẽ bị xóa. Nếu đúng ý, đánh dấu **Tôi đồng ý thay thế cấu hình hiện tại** rồi xác nhận bằng mật khẩu hiện tại.

Bản sao JSON không bao gồm thư viện kỹ năng, quyền Auto Skill, nhật ký và lịch sử sử dụng. Để chuyển toàn bộ dữ liệu, hãy dừng Vela và sao lưu cả thư mục dữ liệu. Các bản JSON trước 1.0.4 không lưu hạn mức và ngày hết hạn của khóa API. Sau khi nhập bản cũ, hãy kiểm tra và đặt lại các giới hạn này.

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

Các gói dựng sẵn nằm ở mục Releases. Nếu cần tích hợp yêu cầu thông tin xác thực, đặt biến môi trường tương ứng theo [.env.example](.env.example) cho tiến trình Vela. Không đưa khóa, cookie, dữ liệu cá nhân hay bản sao lưu vào Git.

## Đóng góp

Bạn có thể báo lỗi, đề xuất tính năng hoặc gửi Pull Request từ bản fork của mình. Xem [hướng dẫn đóng góp](CONTRIBUTING.md) để chạy kiểm thử và gửi thay đổi.

## Giấy phép

Vela kế thừa mã nguồn của 9Router theo [giấy phép MIT](LICENSE). Giữ nguyên thông báo bản quyền của decolua và các tác giả đóng góp.
