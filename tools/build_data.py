"""Ubah data/data.json menjadi js/data.js supaya index.html bisa dibuka langsung (tanpa server)."""
import json, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
data = json.loads((root / "data" / "data.json").read_text(encoding="utf-8"))
(root / "js" / "data.js").write_text(
    "/* Dibangkitkan oleh tools/build_data.py dari data/data.json. Jangan diedit manual. */\n"
    "window.RUTEKU_DATA = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n",
    encoding="utf-8")
print("js/data.js diperbarui:", len(data["routes"]), "jalur,", len(data["halte"]), "halte")
