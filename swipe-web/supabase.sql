-- =====================================================================
-- Supabase: 3 bảng (participants, ratings, inventory) + 2 hàm RPC
-- Chạy toàn bộ file này trong Supabase -> SQL Editor.
-- Nguyên tắc bảo mật: khóa "anon" chỉ được GHI (insert), không được ĐỌC bảng.
-- Việc đọc đi qua 2 hàm security definer bên dưới (chỉ trả về dữ liệu tối thiểu).
-- =====================================================================

create table if not exists participants (
  id          uuid primary key,
  code_hash   text unique not null,         -- băm SHA-256 của mã khôi phục, không lưu mã gốc
  study_id    text,
  device      jsonb,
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

-- ---------- Gợi ý: xuất dữ liệu ----------
-- Supabase -> Table Editor -> ratings -> Export CSV, hoặc:
--   copy (select * from ratings) to stdout with csv header;
-- Hãy xuất định kỳ: gói Free không có sao lưu tự động và có thể bị tạm dừng khi không hoạt động.
