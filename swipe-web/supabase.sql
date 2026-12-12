-- =====================================================================
-- Supabase: 5 bảng (participants, ratings, inventory, videos, cards) + 4 hàm RPC + bucket ảnh "cards"
-- Chạy toàn bộ file này trong Supabase -> SQL Editor.
-- Nguyên tắc bảo mật: khóa "anon" chỉ được GHI (insert), không được ĐỌC bảng.
-- Việc đọc đi qua 2 hàm security definer bên dưới (chỉ trả về dữ liệu tối thiểu).
-- =====================================================================

create table if not exists participants (
  id          uuid primary key,
  code_hash   text unique not null,         -- băm SHA-256 của mã khôi phục, không lưu mã gốc
  study_id    text,
  device      jsonb,
  age         smallint check (age is null or age between 18 and 99), -- tuổi người chấm, để tính tuổi trung bình
  created_at  timestamptz not null default now()
);

create table if not exists ratings (
  id             bigserial primary key,
  study_id       text not null,
  config_version text not null,
  session_id     uuid,
  rater_id       uuid not null,
  video_id       text not null,
  platform       text,
  question_id    text not null,             -- vd child_suitable, ai_generated, educational, _status
  value          text not null,             -- yes | no | unsure | embed_error:...
  position       int,
  is_gold        boolean default false,
  watched_ms     int,
  dwell_ms       int,
  swipe_ms       int,
  muted          boolean,
  device         jsonb,
  created_at     timestamptz not null default now(),
  constraint ratings_value_len check (char_length(value) <= 60),
  constraint ratings_qid_len   check (char_length(question_id) <= 40)
);
create index if not exists ratings_study_q on ratings (study_id, question_id, video_id);
create index if not exists ratings_rater   on ratings (rater_id);

create table if not exists inventory (
  id             bigserial primary key,
  participant_id uuid not null,
  card_id        int not null,
  pack_id        uuid,
  study_id       text,
  opened_at      timestamptz not null default now()
);
create index if not exists inventory_p on inventory (participant_id);

-- ---------- RLS: bật và chỉ cho phép insert ----------
alter table participants enable row level security;
alter table ratings      enable row level security;
alter table inventory    enable row level security;

drop policy if exists anon_insert_participants on participants;
drop policy if exists anon_insert_ratings      on ratings;
drop policy if exists anon_insert_inventory    on inventory;
create policy anon_insert_participants on participants for insert to anon with check (true);
create policy anon_insert_ratings      on ratings      for insert to anon with check (true);
create policy anon_insert_inventory    on inventory    for insert to anon with check (true);
-- Không có policy select/update/delete cho anon => người ngoài không đọc, sửa, xóa được.

revoke all on participants, ratings, inventory from anon, authenticated;
grant insert on participants, ratings, inventory to anon;
grant usage, select on all sequences in schema public to anon;  -- để bigserial hoạt động khi insert

-- ---------- RPC 1: đếm số người đã đánh giá mỗi video (để chia video cân bằng) ----------
create or replace function video_counts(p_study text, p_question text)
returns table (video_id text, n bigint)
language sql security definer set search_path = public as $$
  select r.video_id, count(distinct r.rater_id) as n
  from ratings r
  where r.study_id = p_study and r.question_id = p_question
  group by r.video_id
$$;
revoke all on function video_counts(text, text) from public;
grant execute on function video_counts(text, text) to anon;
revoke execute on function video_counts(text, text) from authenticated;

-- ---------- RPC 2: khôi phục bộ sưu tập bằng mã (đưa vào dạng băm) ----------
create or replace function restore_participant(p_code_hash text)
returns json
language sql security definer set search_path = public as $$
  select json_build_object(
    'participant_id', p.id,
    'cards', coalesce((select json_agg(i.card_id) from inventory i where i.participant_id = p.id), '[]'::json)
  )
  from participants p
  where p.code_hash = p_code_hash
$$;
revoke all on function restore_participant(text) from public;
grant execute on function restore_participant(text) to anon;
revoke execute on function restore_participant(text) from authenticated;

-- ---------- RPC 3: thời gian trung bình để chấm MỘT video (bỏ < 3 giây hoặc > 5 phút) ----------
create or replace function video_time_stats(p_study text, p_question text)
returns json
language sql security definer set search_path = public as $$
  select json_build_object('n', count(*), 'avg_ms', coalesce(avg(dwell_ms), 0))
  from ratings
  where study_id = p_study and question_id = p_question and dwell_ms between 3000 and 300000
$$;
revoke all on function video_time_stats(text, text) from public;
grant execute on function video_time_stats(text, text) to anon;
revoke execute on function video_time_stats(text, text) from authenticated;

-- ---------- Gợi ý: xuất dữ liệu ----------
-- Supabase -> Table Editor -> ratings -> Export CSV, hoặc:
--   copy (select * from ratings) to stdout with csv header;
-- Hãy xuất định kỳ: gói Free không có sao lưu tự động và có thể bị tạm dừng khi không hoạt động.

-- =====================================================================
-- Bảng videos (danh sách video cần chấm) và cards (thẻ mèo)
-- =====================================================================
create table if not exists videos (
  id            text not null,                       -- ID video (YouTube 11 ký tự, TikTok số, hoặc đường dẫn mp4)
  study_id      text not null,                       -- đợt thu thập, khớp config.json -> study_id
  platform      text not null check (platform in ('youtube','tiktok','file','demo')),
  url           text,                                -- link gốc, để tra lại
  duration_s    int,
  channel_id    text,                                -- dùng để chia train/test theo kênh
  stratum       text,                                -- nhóm lấy mẫu
  is_gold       boolean not null default false,      -- video kiểm tra (đã biết đáp án)
  expected      text check (expected in ('yes','no','unsure')),
  target_votes  int not null default 5,              -- số lượt cần cho video này
  active        boolean not null default true,       -- tắt video mà không mất lịch sử
  source_account text,                               -- tài khoản cào: 18+ / 13 tuổi (chỉ để thống kê)
  seed_topic    text,
  rank_in_feed  int,
  crawl_date    date,
  ai_label      text check (ai_label in ('ai','not_ai','unknown')),  -- nhãn AI thật do nhóm gán
  ai_evidence   text,
  note          text,
  created_at    timestamptz not null default now(),
  primary key (study_id, id)
);
create index if not exists videos_active on videos (study_id, active);

create table if not exists cards (
  id          int primary key,
  file        text not null,
  tier        text not null check (tier in ('common','uncommon','rare','mythic','legendary','angel','evil')),
  image_path  text,                                  -- đường dẫn trong Storage bucket "cards", vd "angel/cat (1).jpg"
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

alter table videos enable row level security;
alter table cards  enable row level security;
revoke all on videos, cards from anon, authenticated;

grant select on cards to anon;
drop policy if exists anon_read_cards on cards;
create policy anon_read_cards on cards for select to anon using (active);

-- Web chỉ đọc video qua hàm này: KHÔNG thấy expected, ai_label, source_account.
create or replace function get_videos(p_study text)
returns table (id text, platform text, duration_s int, channel_id text, gold boolean, target_votes int)
language sql stable security definer set search_path = public as $$
  select v.id, v.platform, v.duration_s, v.channel_id, v.is_gold, v.target_votes
  from videos v
  where v.study_id = p_study and v.active
$$;
revoke all on function get_videos(text) from public;
grant execute on function get_videos(text) to anon;
revoke execute on function get_videos(text) from authenticated;

insert into storage.buckets (id, name, public) values ('cards', 'cards', true) on conflict (id) do nothing;
-- Nạp danh sách thẻ từ cards.json: python tools/cards_to_sql.py > cards_seed.sql rồi chạy trong SQL Editor.

-- ===== 12/12/2026: lý do "Không rõ" và báo lỗi video (chỉ THÊM, không đổi bảng cũ) =====
alter table public.ratings add column if not exists unsure_reason text;  -- ngon_ngu | mat_ngu_canh | trung_lap | kho_chon | khac
alter table public.ratings drop constraint if exists ratings_unsure_reason_len;
alter table public.ratings add constraint ratings_unsure_reason_len check (unsure_reason is null or char_length(unsure_reason) <= 40);

create table if not exists public.video_reports (
  id           bigint generated always as identity primary key,
  study_id     text not null,
  config_version text,
  session_id   uuid,
  rater_id     uuid,
  video_id     text not null,
  platform     text,
  position     int,
  report_type  text not null check (char_length(report_type) <= 40),  -- khong_phat | khong_tieng | da_xoa | khac
  auto         boolean not null default false,                        -- true: trình phát tự báo video bị xóa/chặn
  error_code   text check (error_code is null or char_length(error_code) <= 40),
  watched_ms   int,
  device       jsonb,
  created_at   timestamptz not null default now()
);
alter table public.video_reports enable row level security;
drop policy if exists anon_insert_video_reports on public.video_reports;
create policy anon_insert_video_reports on public.video_reports for insert to anon with check (true);
revoke all on public.video_reports from anon, authenticated;
grant insert on public.video_reports to anon;
-- Video bị báo lỗi KHÔNG tự bị loại. Nhóm xem báo cáo rồi tắt bằng tay:
--   select video_id, report_type, count(distinct rater_id) from video_reports group by 1,2 order by 3 desc;
--   update videos set active = false where study_id = 'pilot-001' and id = '<video_id>';
-- Hoàn tác (chỉ khi cần): drop table public.video_reports; alter table public.ratings drop column unsure_reason;
