"""In ra câu lệnh SQL nạp danh sách video (CSV) vào bảng videos của Supabase.

    python tools/videos_to_sql.py videos.csv pilot-001 > videos_seed.sql
CSV cần cột: video_id, platform; tùy chọn: url, duration_s, channel_id, stratum, gold, expected,
target_votes, source_account, seed_topic, rank_in_feed, crawl_date, ai_label, ai_evidence, note.
Cách khác: Supabase -> Table Editor -> videos -> Insert -> Import data from CSV (tên cột phải khớp bảng).
"""
import csv, sys

if len(sys.argv) != 3:
    raise SystemExit(__doc__)
path, study = sys.argv[1], sys.argv[2]
cols = ["url", "duration_s", "channel_id", "stratum", "expected", "target_votes", "source_account",
        "seed_topic", "rank_in_feed", "crawl_date", "ai_label", "ai_evidence", "note"]
ints = {"duration_s", "target_votes", "rank_in_feed"}

def lit(k, v):
    if v is None or str(v).strip() == "":
        return "default" if k == "target_votes" else "null"
    return str(int(v)) if k in ints else "'" + str(v).replace("'", "''") + "'"

rows = []
for r in csv.DictReader(open(path, encoding="utf-8-sig")):
    gold = str(r.get("gold", "")).strip().lower() in ("1", "true", "yes", "x")
    vals = [lit("id", r["video_id"]), lit("study_id", study), lit("platform", r.get("platform") or "youtube"),
            "true" if gold else "false"] + [lit(k, r.get(k)) for k in cols]
    rows.append("(" + ", ".join(vals) + ")")
print("insert into videos (id, study_id, platform, is_gold, " + ", ".join(cols) + ") values\n" + ",\n".join(rows) +
      "\non conflict (study_id, id) do nothing;")
