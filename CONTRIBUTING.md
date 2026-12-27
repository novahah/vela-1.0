# Đóng góp cho Vela

Bạn có thể báo lỗi, đề xuất tính năng, sửa tài liệu hoặc gửi mã nguồn. Vela sử dụng [giấy phép MIT](LICENSE).

## Báo lỗi

Mở [Issue](https://github.com/novahah/vela-1.0/issues) kèm phiên bản Node.js, hệ điều hành, các bước tái hiện, kết quả mong đợi và kết quả thực tế. Dùng dữ liệu mẫu. Che thông tin tài khoản, địa chỉ riêng, khóa và cookie trong ảnh hoặc nhật ký. Không đăng công khai thông tin xác thực hay dữ liệu cá nhân.

## Gửi thay đổi

1. Fork kho `novahah/vela-1.0`, clone bản fork và tạo một nhánh từ `vela-1.0`.
2. Cài phụ thuộc theo [hướng dẫn chạy dự án](README.md). Đặt `DATA_DIR` riêng khi chạy thử để không dùng chung dữ liệu với Vela đang chạy.
3. Mỗi nhánh nên tập trung vào một thay đổi. Chạy các bài kiểm thử liên quan. Ví dụ cho danh sách nhà cung cấp và thư viện kỹ năng trên Linux:

   ```sh
   cd tests
   OPENCODE_INFINITE=0 VELA_PREVIEW=1 ./node_modules/.bin/vitest run unit/vela-hub.test.js unit/skill-library.test.js
   ```

4. Kiểm tra `git diff --cached` trước khi commit. Không đưa khóa, cookie, cơ sở dữ liệu, bản sao lưu hoặc thông tin đăng nhập vào Git.
5. Đẩy nhánh lên bản fork và mở [Pull Request](https://github.com/novahah/vela-1.0/compare) về nhánh `vela-1.0`. Nêu vấn đề, thay đổi và kết quả kiểm thử. Nếu sửa giao diện, hãy kèm ảnh dùng dữ liệu mẫu.

Bạn không cần quyền ghi trực tiếp vào kho gốc. Người bảo trì sẽ xem xét trước khi hợp nhất.
