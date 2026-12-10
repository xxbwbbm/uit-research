"""In ra câu lệnh SQL nạp cards.json vào bảng cards của Supabase.

    python tools/cards_to_sql.py > cards_seed.sql
Rồi dán cards_seed.sql vào Supabase -> SQL Editor -> Run. Chạy lại nhiều lần không sao (cập nhật theo id).
"""
import json, pathlib

cards = json.loads((pathlib.Path(__file__).resolve().parent.parent / "cards.json").read_text(encoding="utf-8"))
q = lambda s: "'" + str(s).replace("'", "''") + "'"
rows = ",\n".join(f"({c['id']},{q(c['file'])},{q(c['tier'])},{q(c['tier'] + '/' + c['file'])})" for c in cards)
print("insert into cards (id, file, tier, image_path) values\n" + rows +
      "\non conflict (id) do update set file = excluded.file, tier = excluded.tier, image_path = excluded.image_path;")
