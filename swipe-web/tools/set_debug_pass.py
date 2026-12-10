"""Đổi mã vào chế độ debug của web khảo sát.

Cách dùng (chạy trong thư mục swipe-web):
    python tools/set_debug_pass.py            # nhập mã mới (không hiện khi gõ)
Mã chỉ được lưu dạng băm SHA-256 trong config.json, không lưu mã gốc.
"""
import getpass, hashlib, json, pathlib

p = pathlib.Path(__file__).resolve().parent.parent / "config.json"
cfg = json.loads(p.read_text(encoding="utf-8"))
pw = getpass.getpass("Mã debug mới: ")
if len(pw) < 12:
    raise SystemExit("Mã quá ngắn: dùng ít nhất 12 ký tự để khó đoán.")
if getpass.getpass("Nhập lại: ") != pw:
    raise SystemExit("Hai lần nhập không khớp.")
cfg.setdefault("debug", {})["pass_sha256"] = hashlib.sha256(f"{cfg['study_id']}:{pw}".encode()).hexdigest()
p.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")
print("Đã đổi mã. Nhớ commit config.json và tăng số v= trong index.html.")
