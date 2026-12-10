#!/usr/bin/env python3
"""Tạo cards.json từ cards.csv (cột: file,tier).

id của thẻ = số trong tên file, ví dụ "cat (123).jpg" -> 123.
Ảnh phải nằm ở <thư mục ảnh>/<tier>/<file>, khớp với config.json -> cards_base.

Cách dùng:
  python make_cards_json.py ../../cards.csv ../cards.json
"""
import csv
import json
import re
import sys


def main(src, dst):
    cards, ids = [], set()
    with open(src, newline="", encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            m = re.search(r"\((\d+)\)", r["file"])
            if not m:
                sys.exit(f"không tìm thấy số trong tên file: {r['file']}")
            cid = int(m.group(1))
            if cid in ids:
                sys.exit(f"id bị trùng: {cid}")
            ids.add(cid)
            cards.append({"id": cid, "file": r["file"], "tier": r["tier"].strip()})
    cards.sort(key=lambda c: c["id"])
    with open(dst, "w", encoding="utf-8") as fh:
        json.dump(cards, fh, ensure_ascii=False)
    tiers = {}
    for c in cards:
        tiers[c["tier"]] = tiers.get(c["tier"], 0) + 1
    print(f"đã ghi {len(cards)} thẻ -> {dst}")
    print(tiers)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
