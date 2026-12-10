#!/usr/bin/env python3
"""Chuyển danh sách video (CSV) thành videos.json cho web.

CSV cần các cột (dòng đầu là tên cột):
  video_id     ID video (YouTube: 11 ký tự; demo: tên bất kỳ)
  platform     youtube | demo        (mặc định youtube)
  duration_s   thời lượng (giây)
  stratum      nhóm độ dài, ví dụ 20-30 | 30-45 | 45-60
  channel_id   ID kênh (để chia train/test theo kênh sau này)
  gold         1 nếu là video kiểm tra (đã biết nhãn), còn lại để trống
  expected     nhãn mong đợi của video gold (yes | no | unsure), có thể để trống

Cách dùng:
  python make_videos_json.py videos.csv ../videos.json
"""
import csv
import json
import sys


def main(src, dst):
    out, seen = [], set()
    with open(src, newline="", encoding="utf-8") as fh:
        for i, r in enumerate(csv.DictReader(fh), start=2):
            vid = (r.get("video_id") or "").strip()
            if not vid:
                continue
            if vid in seen:
                print(f"dòng {i}: bỏ video trùng {vid}")
                continue
            seen.add(vid)
            platform = (r.get("platform") or "youtube").strip().lower()
            if platform not in ("youtube", "demo"):
                sys.exit(f"dòng {i}: platform '{platform}' chưa được hỗ trợ")
            out.append({
                "id": vid,
                "platform": platform,
                "duration_s": int(float(r.get("duration_s") or 0)) or None,
                "stratum": (r.get("stratum") or "").strip() or None,
                "channel_id": (r.get("channel_id") or "").strip() or None,
                "gold": (r.get("gold") or "").strip() in ("1", "true", "yes"),
                "expected": (r.get("expected") or "").strip() or None,
            })
    with open(dst, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
    print(f"đã ghi {len(out)} video ({sum(v['gold'] for v in out)} gold) -> {dst}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
