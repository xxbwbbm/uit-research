# Web quẹt đánh giá video ngắn (prototype)

Web tĩnh (HTML/CSS/JS thuần, không cần build). Người tham gia xem tối thiểu 15 giây mỗi video rồi quẹt:
phải = phù hợp, trái = không phù hợp, lên = không chắc. Xong 15 video thì vuốt xé một pack 7 thẻ mèo (đảm bảo ít nhất 1 thẻ Mythic trở lên, cấu hình ở `guarantee`), rồi xem từng thẻ hiện ra. Pack đầu tiên của mỗi người có ít nhất 1 thẻ Evil hoặc Legendary (`first_pack_guarantee`). Thẻ Evil/Angel có cutscene khoảng 10 giây, có nút Bỏ qua (`cutscene`: tiers, seconds, sound).

## Chạy thử trên máy

Cần chạy qua một máy chủ web (mở trực tiếp file sẽ không tải được `config.json`).

```bash
# đứng ở thư mục chứa swipe-web và các thư mục ảnh (angel, common, ...)
cd nnncat
python -m http.server 8000
# mở: http://localhost:8000/swipe-web/
```

Chế độ quản trị để thử nhanh (rút ngắn thời gian khóa, tải CSV):
`http://localhost:8000/swipe-web/?debug=1&min=2`

- `?debug=1` (hoặc `?admin=1` như cũ) mở chế độ debug, **cần nhập mã debug** lần đầu trên mỗi trình duyệt. Bảng nhỏ ở góc: tải `ratings.csv`, `inventory.csv`, thử phát video bất kỳ (YouTube/TikTok/mp4) kèm nhật ký, phiên nhanh 3 giây, xóa dữ liệu, thoát debug.
- Đổi mã debug: `python tools/set_debug_pass.py`, rồi commit `config.json`. Mã chỉ lưu dạng băm. Lưu ý: đây là trang tĩnh nên mã chỉ chặn người lạ mở bảng debug, không phải bảo mật thật; dữ liệu thật được bảo vệ bằng RLS của Supabase. Đổi `study_id` thì phải đặt lại mã.
- `&min=2` đổi số giây tối thiểu thành 2 (chỉ có tác dụng khi đã mở debug).

Bố cục bộ sưu tập (hàng đầu chia đôi Evil | Angel, ô chưa có hiện "?") đặt trong `config.json` -> `collection`.

Mặc định `videos.json` là **40 video demo giả** (player giả có đồng hồ), để thử luồng mà không cần mạng.

## Cấu trúc

| File | Vai trò |
|---|---|
| `config.json` | Mọi tham số: số giây tối thiểu, số video mỗi phiên, câu hỏi, hạng thẻ, backend |
| `videos.json` | Danh sách video (tạo từ CSV bằng `tools/make_videos_json.py`) |
| `cards.json` | Danh sách thẻ (tạo từ `cards.csv` bằng `tools/make_cards_json.py`) |
| `app.js`, `style.css`, `index.html` | Giao diện và logic |
| `supabase.sql` | Bảng, quy tắc bảo mật, hàm RPC |

Đổi số giây tối thiểu, câu hỏi hay thêm câu hỏi phụ chỉ cần sửa `config.json`.
Khi sửa câu hỏi/quy tắc, tăng `config_version` để dữ liệu cũ và mới không bị lẫn.

## Dùng video YouTube Shorts thật

1. Làm file CSV theo mẫu `tools/demo_videos.csv`, đặt `platform` = `youtube` và `video_id` là ID 11 ký tự.
2. `python tools/make_videos_json.py videos.csv videos.json`
3. Một số video không cho nhúng (chủ kênh tắt). Web sẽ tự bỏ qua video đó, ghi một dòng
   `_status = embed_error:...` và lấy video dự phòng (`spare_videos` trong config).
4. Cần kiểm tra điều khoản YouTube về nhúng và dùng API trước khi chạy thật.

## Nối Supabase

1. Tạo project, chạy `supabase.sql` trong SQL Editor.
2. Trong `config.json`, sửa `backend` thành:
   `{"type": "supabase", "supabase_url": "https://xxxx.supabase.co", "supabase_anon_key": "<khóa anon/publishable>"}`
3. Chỉ dùng khóa **anon/publishable**, tuyệt đối không đưa `service_role` vào web.
4. Xuất `ratings` ra CSV định kỳ. Gói Free không có sao lưu tự động.

Nếu mạng lỗi lúc gửi dữ liệu, web giữ lại trong trình duyệt và gửi lại lần sau.

## Đưa lên GitHub Pages

- Đưa `swipe-web/` và các thư mục ảnh vào repo, rồi sửa `cards_base` trong `config.json` cho đúng đường dẫn
  tới thư mục chứa `common/`, `rare/`... (mặc định `../`, tức cạnh `swipe-web`).
- Ảnh tải lười (`loading="lazy"`), chỉ nạp khi cuộn tới.

## Dữ liệu ghi lại (bảng `ratings`, mỗi dòng = một câu trả lời)

`study_id, config_version, session_id, rater_id, video_id, platform, question_id, value, position, is_gold,
watched_ms, dwell_ms, swipe_ms, muted, device, created_at`

- `watched_ms`: thời gian video **thực sự phát** (không tính lúc tạm dừng hoặc tab ẩn). Dùng cột này để lọc khi phân tích.
- `swipe_ms`: từ lúc mở khóa đến lúc quẹt.
- `is_gold`: video kiểm tra chất lượng người đánh giá.
- Dòng `question_id = _session`: tổng kết một phiên. `dwell_ms` là thời gian cả phiên, `watched_ms` là tổng thời gian video thực sự phát.
  Thời gian trung bình hiện ở màn giới thiệu/kết thúc là thời gian chấm MỘT video (`dwell_ms` của dòng câu hỏi chính, cần ít nhất 5 lượt chấm; bỏ lượt < 3 giây hoặc > 5 phút), không phải thời gian cả phiên.
- Dòng `question_id = _status`: video không phát được (`embed_error:...`).

## Hạn chế đã biết

- Khóa 15 giây chỉ chặn ở phía trình duyệt. Người cố ý vẫn có thể bỏ qua, nên khi phân tích hãy loại các dòng có `watched_ms` < 15000.
- Chưa tải trước video kế tiếp (mỗi lúc chỉ có một player), nên có thể mất 1–2 giây chờ khi chuyển video.
- Văn bản đồng ý (`consent`) trong `config.json` là **bản nháp**, cần thầy/cô duyệt.
- Phần Supabase chưa được thử với một project thật.

## Nguồn video hỗ trợ

Cột `id` trong `videos.json` (hoặc tham số `?video=` trên URL) nhận:

| Nguồn | Ví dụ | Ghi chú |
|---|---|---|
| YouTube Shorts | `https://www.youtube.com/shorts/HJF247AsWpY` hoặc ID 11 ký tự | Chạy cả ở localhost lẫn GitHub Pages. |
| TikTok | `https://www.tiktok.com/@user/video/7687682707899403551` | Dùng trình phát nhúng `player/v1`. **Không chạy ở localhost** (TikTok trả lỗi 2005 TOO_MANY_REQUESTS vì giới hạn theo tên miền nhúng); chạy được trên GitHub Pages. Video tự phát ở chế độ tắt tiếng. Trình phát vẫn hiện số tim/bình luận/tên kênh, không tắt được. |
| File trên máy | `videos/demo1.mp4` | Đặt file trong thư mục `swipe-web/videos/`. Repo công khai thì chỉ để video tự làm. |

Gặp lỗi 2005, web thử tải lại 1 lần sau 3 giây; vẫn lỗi thì ghi `_status = embed_error:tt_2005` và chuyển sang video dự phòng.

Thử nhúng một video bất kỳ: mở `?debug=1`, bấm ⚙ debug → "Thử video".

## Link cho người chấm và trang nội bộ

- Người chấm chỉ cần link gốc `https://xxbwbbm.github.io/uit-research/`: trang gốc tự chuyển thẳng vào web khảo sát.
- Mọi thứ nội bộ nằm sau mã debug: bảng ⚙ debug (`?debug=1`), "Thử video", và **trang demo** `demo.html` (chơi thử 3 video, mở pack, xem cutscene Evil/Angel, bộ sưu tập). Mở `demo.html` khi chưa nhập mã thì bị chuyển về trang khảo sát.

## Database (Supabase)

- Project: `survey-database` (tổ chức uit-research, vùng Tokyo). `config.json` → `backend` đã điền URL và khóa **publishable** (được phép công khai).
- Bảng: `participants`, `ratings`, `inventory`. RLS bật: khóa công khai chỉ được **thêm** dòng; đọc, sửa, xóa đều bị chặn (đã thử: SELECT/DELETE trả 401). Đọc qua 3 hàm `video_counts`, `restore_participant`, `video_time_stats`.
- Xem/xuất dữ liệu: Supabase Dashboard → Table Editor → `ratings` → Export CSV. Xuất định kỳ: gói Free không có sao lưu tự động, project bị tạm dừng nếu không dùng khoảng 1 tuần.
- Chạy ở `localhost` thì web **tự lưu cục bộ**, không ghi vào database (tránh lẫn dữ liệu thử). Muốn thử ghi thật từ máy: thêm `?db=1`.
