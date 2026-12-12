# Web khảo sát: đánh giá video ngắn cho trẻ em

Web tĩnh (HTML/CSS/JS thuần, không cần build) để thu nhãn của người chấm cho đề tài NCKH về YouTube Shorts dành cho trẻ em. Người chấm xem mỗi video ít nhất 15 giây rồi quẹt: **phải = phù hợp**, **trái = không phù hợp**, **lên = không chắc**. Chấm xong một phiên thì được mở một pack thẻ mèo làm phần thưởng. Phần thưởng không phụ thuộc vào câu trả lời.

- **Link cho người chấm:** https://xxbwbbm.github.io/uit-research/ (tự chuyển vào `swipe-web/`)
- **Database:** Supabase, project `survey-database`
- **Chế độ debug:** `?debug=1`, cần mã (xem mục [Chế độ debug](#chế-độ-debug))

## Mục lục

1. [Luồng sử dụng](#luồng-sử-dụng)
2. [Chạy trên máy](#chạy-trên-máy)
3. [Cấu trúc thư mục](#cấu-trúc-thư-mục)
4. [Cấu hình (`config.json`)](#cấu-hình-configjson)
5. [Danh sách video](#danh-sách-video)
6. [Chế độ debug](#chế-độ-debug)
7. [Database (Supabase)](#database-supabase)
8. [Dữ liệu ghi lại](#dữ-liệu-ghi-lại)
9. [Đưa lên GitHub Pages](#đưa-lên-github-pages)
10. [Trước khi mở khảo sát thật](#trước-khi-mở-khảo-sát-thật)
11. [Hạn chế đã biết](#hạn-chế-đã-biết)

## Luồng sử dụng

1. **Màn giới thiệu:** văn bản đồng ý tham gia, ước tính thời gian, xác nhận từ 18 tuổi trở lên.
2. **Chấm video:** 15 video mỗi phiên, gồm 2 video kiểm tra (`is_gold`). Nút trả lời khóa cho đến khi video *thực sự phát* đủ 15 giây; tạm dừng hoặc ẩn tab thì không tính. Sau khi người chấm bấm "Bắt đầu", web thử phát có tiếng. Nếu trình duyệt chặn, web phát không tiếng và người chấm bấm nút 🔊 để bật.
3. **Mở pack:** vuốt xé pack 7 thẻ, có ít nhất 1 thẻ Mythic trở lên. Pack đầu tiên của mỗi người luôn có thẻ Evil hoặc Angel. Thẻ Evil/Angel có cutscene khoảng 14 giây, có nút Bỏ qua.
4. **Bộ sưu tập:** hàng đầu chia đôi Evil | Angel, ô chưa có hiện "?", có bộ lọc theo hạng thẻ. Người chấm nhận một mã khôi phục để lấy lại bộ sưu tập trên máy khác.

## Chạy trên máy

Phải chạy qua một máy chủ web. Mở trực tiếp file `index.html` sẽ không tải được `config.json`.

- **Windows:** chạy `chay_web.bat`. File này mở máy chủ ở thư mục cha (để đọc được ảnh thẻ) và mở sẵn `http://localhost:8000/swipe-web/?debug=1`.
- **Cách khác:**
  ```bash
  cd <thư mục chứa swipe-web và các thư mục ảnh angel/, common/, ...>
  python -m http.server 8000
  # mở http://localhost:8000/swipe-web/
  ```
- Chạy ở `localhost` thì web **luôn lưu dữ liệu cục bộ** (localStorage), không ghi vào database, để dữ liệu thử không lẫn vào dữ liệu thật. Muốn thử ghi thật từ máy thì thêm `?db=1`.
- Tắt máy chủ: nhấn `Ctrl+C` trong cửa sổ terminal.

## Cấu trúc thư mục

| File | Vai trò |
|---|---|
| `index.html` | Trang khảo sát |
| `demo.html` | Trang demo (chơi thử 3 video, mở pack, cutscene, bộ sưu tập). Chỉ mở được khi đã nhập mã debug. Dữ liệu lưu riêng với khóa `demo:` |
| `app.js`, `style.css` | Logic và giao diện |
| `config.json` | Mọi tham số: thời gian, số video, câu hỏi, hạng thẻ, backend, mã debug (dạng băm) |
| `videos.json` | Danh sách video (dự phòng khi bảng `videos` trống) |
| `cards.json` | Danh sách thẻ mèo (dự phòng khi không đọc được bảng `cards`) |
| `supabase.sql` | Bảng, RLS, hàm RPC của database |
| `tools/make_videos_json.py` | Tạo `videos.json` từ CSV |
| `tools/make_cards_json.py` | Tạo `cards.json` từ `cards.csv` |
| `tools/set_debug_pass.py` | Đổi mã debug |
| `tools/demo_videos.csv` | Mẫu CSV danh sách video |
| `tools/videos_to_sql.py` | Tạo câu lệnh SQL nạp video từ CSV vào bảng `videos` |
| `tools/cards_to_sql.py` | Tạo câu lệnh SQL nạp `cards.json` vào bảng `cards` |
| `chay_web.bat` | Chạy web trên Windows (chỉ có trên máy, không đưa lên GitHub) |

Ảnh thẻ mèo nằm ngoài `swipe-web/`, trong các thư mục `angel/`, `common/`, `evil/`, `legendary/`, `mythic/`, `rare/`, `uncommon/`. Đường dẫn đặt ở `cards_base` (mặc định `../`).

**Sau mỗi lần sửa `app.js` hoặc `style.css`**, tăng số phiên bản `?v=...` trong `index.html` và `demo.html`. Nếu không, trình duyệt của người chấm có thể giữ bản cũ tới 10 phút. `config.json`, `videos.json` và `cards.json` thì web luôn kiểm tra bản mới khi tải trang.

## Cấu hình (`config.json`)

| Khóa | Ý nghĩa | Hiện tại |
|---|---|---|
| `study_id` | Tên đợt thu thập, ghi vào mọi dòng dữ liệu | `pilot-001` |
| `config_version` | Tăng mỗi khi đổi câu hỏi hoặc quy tắc, để dữ liệu cũ và mới không lẫn | `1` |
| `min_watch_seconds` | Số giây phải xem trước khi trả lời | 15 |
| `session_size` | Số video mỗi phiên (đã gồm video kiểm tra) | 15 |
| `gold_per_session` | Số video kiểm tra mỗi phiên | 2 |
| `spare_videos` | Số video dự phòng khi có video không phát được | 3 |
| `cards_per_pack` | Số thẻ mỗi pack | 7 |
| `guarantee` | Đảm bảo mỗi pack có ít nhất 1 thẻ thuộc các hạng này | Legendary, Mythic |
| `first_pack_guarantee` | Đảm bảo cho pack đầu tiên | Evil, Angel |
| `cutscene` | Hạng có cutscene, thời lượng, tỉ lệ hiển thị cho vui (`display_odds`), âm thanh | Evil, Angel; 14 giây |
| `questions` | Danh sách câu hỏi hỏi lần lượt cho mỗi video (quẹt phải = Có, trái = Không, lên = Không rõ). Câu đầu dùng để đếm lượt chấm | 4 câu: `child_directed`, `problematic`, `distressing` (3 nhãn như Xue và cs. 2026), `ai_generated` |
| `followups` | Câu hỏi phụ đang bật | trống |
| `followups_disabled` | Câu hỏi phụ đã soạn nhưng đang tắt ("Trông như do AI tạo ra?", "Có giá trị học tập?"). Muốn bật thì chuyển sang `followups` | |
| `consent`, `consent_is_draft` | Văn bản đồng ý tham gia. Đang là **bản nháp**, cần GVHD duyệt | |
| `collection` | Bố cục bộ sưu tập | |
| `backend` | `local` hoặc `supabase` (URL + khóa publishable) | `supabase` |
| `cards_source` | `local` (ảnh cạnh `swipe-web`, theo `cards_base`) hoặc `storage` (bucket `cards` trên Supabase) | `storage` |
| `debug.pass_sha256` | Mã debug dạng băm | |

## Danh sách video

Mỗi dòng trong `videos.json` có `id`, `platform`, `duration_s`, `stratum`, `channel_id`, `gold`, `expected`. Cột `id` nhận cả link đầy đủ:

| Nguồn | Ví dụ `id` | Ghi chú |
|---|---|---|
| YouTube Shorts | `https://www.youtube.com/shorts/HJF247AsWpY` hoặc `HJF247AsWpY` | Nguồn chính của đề tài. Chạy cả ở localhost lẫn GitHub Pages |
| TikTok | `https://www.tiktok.com/@user/video/7687682707899403551` | Trình phát nhúng `player/v1`. **Không chạy ở localhost** (TikTok trả lỗi 2005 vì giới hạn theo tên miền nhúng), chạy được trên GitHub Pages. Trình phát vẫn hiện số tim, bình luận, tên kênh và không tắt được. Gặp lỗi 2005, web thử tải lại 1 lần sau 3 giây |
| File mp4 | `videos/demo1.mp4` | Đặt trong `swipe-web/videos/`. Repo công khai nên chỉ để video tự làm |

**Tạo danh sách từ CSV:**
```bash
python tools/make_videos_json.py videos.csv videos.json
```
CSV theo mẫu `tools/demo_videos.csv`. Video kiểm tra đặt `gold = true` và `expected` = `yes`, `no` hoặc `unsure`.

**Video không phát được:** người chấm bấm **“⚠ Báo lỗi video”** (bấm được ngay, không chờ 15 giây), chọn 1 trong 4 loại (không phát được / không có tiếng / đã bị xóa hoặc chặn / khác). Web ghi vào bảng `video_reports`, bỏ câu trả lời dở của video đó và thay video khác **ở đúng vị trí** (vẫn là 4/15). Khi trình phát báo chắc chắn video không tồn tại hoặc bị chặn nhúng (YouTube 2/100/101/150, TikTok 1001, file mp4 lỗi) thì web tự làm việc này (`auto = true`); lỗi khác chỉ hiện nhắc bấm báo lỗi. Video bị báo lỗi **không tự bị loại** khỏi khảo sát; nhóm xem `video_reports` rồi tắt video bằng tay (`videos.active = false`). Người đã báo lỗi một video sẽ không gặp lại video đó.

**Thử một video bất kỳ:** thêm `?video=<link>` vào URL (video đó hiện đầu phiên), hoặc dùng "Thử video" trong bảng debug.

**Chia video:** web ưu tiên video người này chưa xem, rồi đến video có ít lượt chấm nhất (hàm `video_counts`).

## Chế độ debug

Mở `?debug=1` (link `?admin=1` cũ vẫn dùng được). Mỗi tab mới phải nhập mã debug; mã chỉ được nhớ trong tab đó và tối đa 2 giờ. Bấm "Thoát debug" để khóa lại ngay. Mã không ghi trong README. Ai cần thì hỏi chủ repo.

Bảng ⚙ debug ở góc phải gồm:

- **Thử video:** dán link YouTube, TikTok hoặc mp4, xem phát được không, kèm nhật ký trạng thái.
- **Phiên nhanh:** mỗi video chỉ cần xem 3 giây. Có thể đặt số giây khác bằng `&min=<giây>`.
- **Demo:** mở pack thử, mở pack đầu tiên, cutscene Evil, cutscene Angel, chơi thử 3 video, trang demo đầy đủ. Các nút này chạy trong `demo.html`, dữ liệu tách riêng với khảo sát.
- **Dữ liệu:** tải `ratings.csv`, tải `inventory.csv`, đếm dòng, thống kê thời gian, xóa dữ liệu trên trình duyệt này.
- **Thoát debug:** trình duyệt quên mã.

**Đổi mã:** chạy `python tools/set_debug_pass.py` trong thư mục `swipe-web`, rồi commit `config.json`. Mã chỉ lưu dạng băm SHA-256 của `<study_id>:<mã>`, nên **đổi `study_id` thì phải đặt lại mã**.

Web là trang tĩnh, code công khai. Mã debug chỉ chặn người lạ mở bảng debug và trang demo, không phải bảo mật thật. Dữ liệu được bảo vệ ở database (xem mục dưới). Bảng debug chỉ đọc dữ liệu trên chính trình duyệt đang mở.

## Database (Supabase)

- **Project:** `survey-database`, tổ chức `uit-research`, vùng Tokyo, gói Free. URL: `https://vtqqiwaharnptgfgsuvt.supabase.co`.
- **Khóa:** `config.json` dùng khóa **publishable** (`sb_publishable_...`). Khóa này được phép để công khai. **Không bao giờ** đưa khóa secret hoặc `service_role` vào web hay repo.
- **Bảng:**
  - `participants`: người tham gia; mã khôi phục chỉ lưu dạng băm.
  - `ratings`: mỗi dòng là một câu trả lời.
  - `inventory`: thẻ mèo đã nhận.
  - `videos`: danh sách video cần chấm, theo từng `study_id`. Ngoài cột web dùng (`id`, `platform`, `duration_s`, `channel_id`, `is_gold`, `target_votes`, `active`) còn có cột chỉ để phân tích: `url`, `expected`, `source_account`, `seed_topic`, `rank_in_feed`, `crawl_date`, `ai_label` (`ai` / `not_ai` / `unknown`), `ai_evidence`, `note`.
  - `cards`: 999 thẻ mèo (`id`, `file`, `tier`, `image_path`, `active`), đã nạp từ `cards.json`.
  - Storage bucket `cards` (công khai): 999 ảnh thẻ mèo (63 MB), đường dẫn khớp cột `image_path`. Chỉ đọc; không ai tải lên được bằng khóa công khai.
- **Web lấy dữ liệu từ đâu:** có database thì web đọc video qua hàm `get_videos(study_id)` và đọc thẻ từ bảng `cards`. Bảng `videos` trống (hoặc lỗi mạng) thì web dùng `videos.json`, tương tự `cards.json`. Dòng đầu bảng ⚙ debug cho biết đang dùng nguồn nào.
- **Thêm video:** Table Editor → `videos` → Insert → *Import data from CSV*, hoặc `python tools/videos_to_sql.py videos.csv <study_id> > videos_seed.sql` rồi chạy trong SQL Editor. `study_id` phải khớp `config.json`. Video hỏng thì đặt `active = false`, đừng xóa.
- **Ảnh thẻ:** web lấy ảnh từ bucket `cards` (`cards_source = storage`). Thêm ảnh mới: Supabase → Storage → `cards` → tải vào đúng thư mục hạng, rồi thêm dòng vào bảng `cards`. Muốn dùng ảnh trên máy (cạnh thư mục `swipe-web`) thì đặt `cards_source` thành `local`.
- **Bảo mật:** RLS bật trên cả 3 bảng. Khóa công khai chỉ được **thêm** dòng; đọc, sửa, xóa đều bị chặn (đã thử: SELECT và DELETE trả về 401). Đọc dữ liệu tối thiểu qua 3 hàm `security definer`:
  - `video_counts`: số người đã chấm mỗi video.
  - `restore_participant`: lấy lại bộ sưu tập bằng mã.
  - `video_time_stats`: thời gian chấm trung bình.
  - `get_videos`: danh sách video đang dùng của một đợt, **không trả** `expected`, `ai_label`, `source_account` để người chấm không thấy đáp án video kiểm tra hay nhãn AI.

  Bảng `cards` thì web được đọc trực tiếp (không nhạy cảm). Bảng `videos` không có quyền đọc trực tiếp.
- **Dựng lại từ đầu:** tạo project mới, chạy toàn bộ `supabase.sql` trong SQL Editor, rồi sửa `backend` trong `config.json`.
- **Xem và xuất dữ liệu:** Supabase Dashboard → Table Editor → `ratings` → Export → CSV.
- **Mất mạng lúc gửi:** web giữ dữ liệu trong trình duyệt và gửi lại ở lần mở sau.
- **Gói Free:** không có sao lưu tự động; project tự tạm dừng nếu không có ai dùng khoảng 1 tuần (bật lại thì dữ liệu vẫn còn). Trong đợt thu thập, **xuất CSV mỗi tuần**.

## Dữ liệu ghi lại

Bảng `ratings`, mỗi dòng là một câu trả lời:

`study_id, config_version, session_id, rater_id, video_id, platform, question_id, value, position, is_gold, watched_ms, dwell_ms, swipe_ms, muted, device, created_at`

- `question_id` là `child_directed`, `problematic`, `distressing` hoặc `ai_generated`; `value` là `yes`, `no` hoặc `unsure`. Khi tái hiện bài gốc, `unsure` được tính là 0 (bài gốc: 1 = có, 0 = không có hoặc không rõ). `swipe_ms` là thời gian trả lời riêng từng câu.
- `unsure_reason`: chỉ có khi `value = unsure`, là lý do người chấm chọn (`ngon_ngu` không hiểu ngôn ngữ, `mat_ngu_canh` video bị mất ngữ cảnh, `trung_lap` nội dung trung lập, `kho_chon` khó đưa ra lựa chọn, `khac` khác). Danh sách lý do nằm ở `unsure_reasons` trong `config.json`.
- Bảng `participants` có cột `age` (tuổi người chấm, 18–99, hỏi một lần ở màn mở đầu). Người đã vào web trước khi có câu hỏi tuổi được hỏi lại ở lần sau; tuổi của họ lưu thành dòng `question_id = '_age'` trong `ratings` (vì `participants` không cho sửa). Tuổi trung bình: `select round(avg(a),1), count(*) from (select p.id, coalesce(p.age, (select max(r.value)::int from ratings r where r.rater_id = p.id and r.question_id = '_age')) a from participants p where p.study_id = 'pilot-001') t where a is not null;`
- `watched_ms`: thời gian video **thực sự phát**, không tính lúc tạm dừng hay ẩn tab. Khi phân tích, loại các dòng có `watched_ms` < 15000.
- `dwell_ms`: thời gian từ lúc hiện video đến lúc trả lời.
- `swipe_ms`: thời gian từ lúc mở khóa đến lúc quẹt.
- `is_gold`: video kiểm tra; so với `expected` trong `videos.json` để lọc người chấm ẩu.
- `muted`: video có đang tắt tiếng lúc trả lời không.
- `question_id = _session`: dòng tổng kết một phiên. `dwell_ms` là thời gian cả phiên, `watched_ms` là tổng thời gian video thực sự phát.
- Từ `config_version = 1-q4-r1`, video lỗi ghi ở bảng `video_reports` thay cho dòng `_status = embed_error:...` (dữ liệu cũ vẫn giữ nguyên).

Thời gian trung bình hiện ở màn giới thiệu là thời gian chấm **một** video. Con số này tính từ `dwell_ms` của câu hỏi chính, cần ít nhất 5 lượt, bỏ các lượt dưới 3 giây hoặc trên 5 phút.

## Đưa lên GitHub Pages

- Repo: `xxbwbbm/uit-research`. Pages bật ở nhánh `main`, thư mục `/ (root)`. File `index.html` ở gốc repo tự chuyển sang `swipe-web/`.
- Đẩy code lên `main` thì sau 1–2 phút Pages tự cập nhật.
- Ảnh thẻ mèo không nằm trong repo mà nằm ở Supabase Storage (bucket `cards`).
- Giới hạn của GitHub Pages: trang tối đa 1 GB, băng thông giới hạn mềm 100 GB/tháng. Video do YouTube hoặc TikTok phát nên không tính vào băng thông này.

## Trước khi mở khảo sát thật

- [ ] Nạp danh sách YouTube Shorts thật vào bảng `videos` (đúng `study_id`), kèm video kiểm tra (`is_gold`, `expected`). Bảng còn trống thì web vẫn dùng 40 video demo giả trong `videos.json`.
- [ ] Kiểm tra từng video còn nhúng được (dùng "Thử video" hoặc chạy thử một phiên).
- [ ] Đổi `study_id` (ví dụ `pilot-001` cho đợt chạy thử, `main-2027` cho đợt chính), rồi đặt lại mã debug.
- [ ] Chốt câu hỏi phụ (bật hoặc tắt "Trông như do AI tạo ra?") và tăng `config_version`.
- [ ] GVHD duyệt văn bản đồng ý, rồi đặt `consent_is_draft` thành `false`.
- [ ] Chạy thử với 5–10 người, có ít nhất một người dùng iPhone (Safari chặn tự phát có tiếng chặt hơn).
- [ ] Đặt lịch xuất CSV hằng tuần.

## Hạn chế đã biết

- Khóa 15 giây chỉ chặn ở trình duyệt. Người cố tình vẫn vượt qua được, nên khi phân tích dùng `watched_ms` để lọc.
- Chưa tải trước video kế tiếp, nên khi chuyển video có thể phải chờ 1–2 giây.
- Trình phát TikTok hiện số tim và bình luận; các con số này có thể ảnh hưởng tới người chấm.
- TikTok giới hạn lượt tải theo tên miền nhúng; nhiều người chấm cùng lúc có thể bị khóa tạm thời.
