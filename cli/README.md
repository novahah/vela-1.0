# Vela 1.1.2

Vela là cổng AI cá nhân chạy trên máy của bạn. Quản lý kết nối, xem hạn mức và gán hướng dẫn Markdown riêng cho từng mô hình trong một giao diện tiếng Việt.

## Chạy bản tải về

Cài [Node.js](https://nodejs.org/) từ 22.24.0 trở lên. Giải nén toàn bộ gói, không chạy trực tiếp trong cửa sổ xem ZIP.

- **Windows:** nhấp đúp `vela.cmd` hoặc chạy `.\vela.cmd` trong PowerShell.
- **Linux:** mở thư mục vừa giải nén trong terminal, chạy `./vela`.

Bảng điều khiển mặc định: <http://127.0.0.1:20128/dashboard/providers>. Nếu đang chạy bản khác, hãy đặt thư mục dữ liệu và cổng riêng. Ví dụ Linux: `DATA_DIR="$HOME/.vela-review" ./vela --port 20138`. Ví dụ PowerShell: `$env:DATA_DIR="$env:LOCALAPPDATA\VelaReview"; .\vela.cmd --port 20138`. Không dùng chung thư mục dữ liệu giữa hai tiến trình. Sao lưu dữ liệu trước khi nâng cấp. Dùng `--no-browser` để chạy ở cửa sổ hiện tại và Ctrl+C để dừng.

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

## Cập nhật

Bản 1.0.0 cần nâng cấp thủ công. Từ 1.0.1, khi mở bảng điều khiển trên máy, Vela sẽ nhắc nếu có [bản mới trên GitHub](https://github.com/novahah/vela-1.0/releases/latest). Không tự cài đặt. Đặt `VELA_CHECK_UPDATES=0` để tắt kiểm tra. Khi nâng cấp, dừng bản cũ, sao lưu thư mục dữ liệu rồi chạy bản mới từ thư mục riêng với cùng `DATA_DIR`.

## Lần đầu sử dụng

1. Vào **Kết nối AI**. Các thẻ **Trò chuyện trên web** mở trang chính thức của ChatGPT, Gemini, Claude và DeepSeek. Chúng không tạo khóa API hay tự đăng nhập. Để dùng trong ứng dụng, chọn dịch vụ ở phần bên dưới và cấu hình theo hướng dẫn.
2. Chọn **Địa chỉ và khóa API**, sao chép địa chỉ máy chủ và cấu hình vào ứng dụng. Chỉ chia sẻ khóa với ứng dụng tin cậy. Không công khai bảng điều khiển hoặc nhật ký.
3. Vào **Hồ sơ trợ lý**, bật tính năng, tạo hồ sơ, gán tên đầy đủ `nhà-cung-cấp/mô-hình`, chọn **Nhập .md** trong ô **AGENTS.md** hoặc dán hướng dẫn Markdown, bật hồ sơ và lưu. Kiểm tra bằng cuộc trò chuyện mới. Khi chuyển mô hình, Vela loại các khối hướng dẫn cũ khớp nguyên văn với hồ sơ khác đã lưu trong phần chỉ dẫn hệ thống, không xóa câu trả lời trước đó.

4. Trong **Thư viện kỹ năng**, chọn mô hình, nhập khóa Vela nếu máy chủ yêu cầu rồi mô tả kỹ năng. Xem bản nháp và nhờ AI chỉnh lại nếu cần. Chọn **Lưu và bật Auto Skill** để đưa kỹ năng vào thư viện và cho phép Vela chọn khi phù hợp. Nếu đã có tệp Markdown, có thể bật Auto Skill khi tải lên hoặc vào mục **Auto Skill** để chọn lại và thử yêu cầu mẫu. Chỉ bật tệp tin cậy: Vela gửi toàn văn kỹ năng phù hợp đến nhà cung cấp trong yêu cầu cục bộ.
5. Trong **Tiết kiệm token**, có thể bật từng tùy chọn nén kết quả công cụ cũ. Rút gọn có thể làm mất chi tiết; các tùy chọn mới mặc định tắt. Vela không mở đường hầm hay Tailscale. Các tài khoản đã lưu có thể quản lý ở đầu trang Kết nối AI.

**Chi phí:** Danh mục ưu tiên các dịch vụ có lựa chọn miễn phí, kể cả dịch vụ giới hạn lượt. Giá, khu vực và quyền sử dụng tùy nhà cung cấp. Vela không cấp thêm hạn mức hoặc bảo đảm mọi mô hình miễn phí. Kết nối do bạn tự thêm được giữ riêng; nút kiểm tra có thể dùng hạn mức. OpenCode Free và dịch vụ phụ trợ OpenCode Infinite không phải một. Gói này không cài kèm dịch vụ phụ trợ.

## Sao lưu và khôi phục cấu hình

Trong **Giao diện và dữ liệu**, chọn **Tải bản sao lưu** trước khi thay đổi cấu hình. Tệp JSON có thể chứa khóa API và thông tin đăng nhập, vì vậy hãy cất riêng và không chia sẻ.

Chọn **Khôi phục từ tệp** và chỉ dùng tệp tin cậy. Kiểm tra tên tệp, số lượng bản ghi, trạng thái Ruler, hồ sơ và cảnh báo về quyền của khóa. Khôi phục **thay thế** cấu hình, không gộp hai bản. Nếu tệp thiếu Ruler hoặc hồ sơ, dữ liệu tương ứng hiện có sẽ bị xóa. Nếu đúng ý, đánh dấu **Tôi đồng ý thay thế cấu hình hiện tại** rồi xác nhận bằng mật khẩu hiện tại.

Bản sao JSON không bao gồm thư viện kỹ năng, quyền Auto Skill, nhật ký và lịch sử sử dụng. Để chuyển toàn bộ dữ liệu, hãy dừng Vela và sao lưu cả thư mục dữ liệu. Các bản JSON trước 1.0.4 không lưu hạn mức và ngày hết hạn của khóa API. Sau khi nhập bản cũ, hãy kiểm tra và đặt lại các giới hạn này.

## Tự đóng gói

Dùng Linux có Node.js, npm và `bsdtar`. Cài phụ thuộc bằng `npm install`, `npm --prefix cli install` và `npm --prefix tests install`. Chạy `npm --prefix cli run build`, sau đó `node scripts/release/package.mjs`. Kiểm tra bằng `(cd dist && sha256sum -c SHA256SUMS)`. Để chạy nhóm kiểm thử chính: `npm --prefix tests test -- unit/vela-hub.test.js unit/agent-profiles-chat.test.js unit/agents-md-rule.test.js unit/locale-preference.test.js`.

## Giấy phép

Vela kế thừa mã nguồn của 9Router theo [giấy phép MIT](LICENSE). Giữ nguyên thông báo bản quyền của decolua và các tác giả đóng góp. Tên, nhãn hiệu, biểu tượng và thư viện của bên thứ ba thuộc về chủ sở hữu tương ứng.
