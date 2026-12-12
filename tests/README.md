# Kiểm thử tự động (Playwright)

Hai bộ kiểm thử chạy trên trình duyệt thật, ép web dùng dữ liệu cục bộ (`backend: local`) nên **không ghi gì lên Supabase**.

| File | Kiểm tra |
|---|---|
| `regression.test.js` | Toàn bộ luồng chính: màn mở đầu, khóa 15 giây, 4 câu hỏi, lưu lượt chấm, pack thẻ, khôi phục bằng mã, chế độ debug… (53 bài) |
| `khong_ro_bao_loi.test.js` | Lý do khi chọn "Không rõ" và nút "Báo lỗi video", lỗi tự động của trình phát (24 bài) |

## Cách chạy

```bash
npm i -g playwright            # nếu chưa có
python3 -m http.server 8766    # chạy ở thư mục gốc repo, giữ cửa sổ này mở
# cửa sổ khác:
export H=<sha256 của "pilot-001:<mã debug>">   # xem tools/set_debug_pass.py
export PW=<mã debug>
node tests/regression.test.js
node tests/khong_ro_bao_loi.test.js
```

Biến môi trường tùy chọn: `BASE` (mặc định `http://localhost:8766`), `CHROME` (đường dẫn Chrome, mặc định `/usr/bin/google-chrome`).
