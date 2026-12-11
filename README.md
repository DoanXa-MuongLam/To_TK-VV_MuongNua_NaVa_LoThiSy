# Hệ thống Quản lý Thu lãi & Tiền gửi Tiết kiệm — Tổ TK&VV 0138714 (VBSP Sông Mã - Sơn La)

Ứng dụng web hỗ trợ Tổ trưởng Tổ Tiết kiệm & Vay vốn (Tổ TK&VV) và bà con tổ viên theo dõi thu lãi, tiền gửi tiết kiệm hàng tháng, đồng bộ Realtime đa thiết bị qua Firebase và sẵn sàng triển khai lên **GitHub Pages**.

## Thông tin Tổ TK&VV
- **Đơn vị:** PGD Ngân hàng Chính sách Xã hội Sông Mã - Sơn La
- **Tổ TK&VV Mã số:** `0138714` | **Hội quản lý:** Hội Liên hiệp Phụ nữ
- **Tổ trưởng:** Lò Thị Sỹ | **Địa chỉ:** Bản Mường Nưa, Mường Lầm, Sơn La
- **Tài khoản nhận tiền mặt hộ của Tổ trưởng:** Ngân hàng Agribank (`970405`) — Số TK `7907215020383` — Chủ TK `LÒ THỊ SỸ`

## Triển khai lên GitHub Pages & Bật Đồng bộ Realtime (Firebase)
1. Đẩy toàn bộ thư mục này (bao gồm tệp `.nojekyll`, `index.html`, `assets/`, `css/`, `js/`) lên repository GitHub và bật **Settings → Pages → Deploy from a branch**.
2. Để đồng bộ đa thiết bị Realtime:
   - Tạo một Firebase Realtime Database miễn phí tại [console.firebase.google.com](https://console.firebase.google.com).
   - Mở ứng dụng web → bấm nút **"Cài đặt kết nối Đồng bộ (Firebase)"** ngay trên Header → dán đoạn `firebaseConfig` (có `databaseURL`) và bấm **"Lưu & Kết nối Realtime"**.
   - Nếu chưa cấu hình Firebase, ứng dụng tự động lưu dữ liệu dự phòng trên `LocalStorage` của trình duyệt.

## Quy trình nghiệp vụ nổi bật
- **3 hình thức nộp & phân quyền xác nhận (chỉ Tổ trưởng):**
  1. Hộ vay quét hoặc bấm **"Tải mã QR về máy"** để chuyển thẳng vào **Số TK tiền gửi VBSP** của mình (kèm trạng thái chờ/đã đối soát cho Tổ trưởng).
  2. Hộ vay quét hoặc tải mã QR chuyển khoản qua **Agribank Tổ trưởng** (`7907215020383`).
  3. Tổ trưởng đăng nhập tài khoản quản trị mới có quyền bấm xác nhận **Đã nộp** (QR VBSP, CK Agribank, hoặc nút nhanh **"Tổ trưởng đã thu tiền mặt"**), tránh tình trạng hộ chưa chuyển tiền đã bấm nhầm xác nhận.
- **Nhật ký giao dịch Realtime:** Thanh thông báo ngay đầu trang hiển thị thời gian thực các hộ vừa nộp tiền.
- **Khóa Đợt 1 & Nộp thêm tiết kiệm Đợt 2:** Sau khi hoàn thành Đợt 1, phần tiền lãi được tự động khóa chống nộp trùng; hộ có thể bấm **"Nộp thêm tiết kiệm (Đợt 2)"** (lãi khóa `0đ`) để gửi thêm tiền tiết kiệm và cộng dồn vào tổng thực thu tháng.
- **Quy tắc hộ hết dư nợ:** 8 hộ đã hết dư nợ (`STT 2, 6, 16, 22, 24, 26, 28, 35`) mặc định `Tiền gửi TK = 0đ` (*"Đã hết dư nợ - Không thu"*); ngoại lệ **STT 56 - Lò Thị Sỹ (Tổ trưởng)** vẫn thu `150.000đ`. Tổng thu Đợt 1 kỳ 12/2026: **50 hộ** (`13.953.064đ` lãi + `7.500.000đ` tiết kiệm = **`21.475.000đ`** sau làm tròn).
- **Mở khóa kỳ thu mới:** Chỉ khi Tổ trưởng bấm **"Nhập Bảng kê tháng mới"** (`.xlsx`, `.csv`, `.pdf`), hệ thống lưu toàn bộ kỳ cũ vào **Lịch sử các kỳ thu** và mở khóa chu kỳ thu tháng tiếp theo.

---
© Bản quyền ứng dụng được thiết kế bởi đồng chí LÒ MẠNH QUYỀN - Tổ TK&VV Bản Mường Nưa, Mường Lầm, Sông Mã, Sơn La
