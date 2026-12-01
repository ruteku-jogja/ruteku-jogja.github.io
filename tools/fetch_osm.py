"""Ambil data jalur Trans Jogja dari OpenStreetMap dan rapikan urutan haltenya.

Jalankan (butuh internet):  python tools/fetch_osm.py 1A 2A 3A
Tambah jalur tanpa mengubah jalur yang sudah ada:  python tools/fetch_osm.py --tambah 1B 2B
Lalu:                         python tools/fetch_shapes.py && python tools/build_data.py

Cara kerja:
1. Ambil relation/<id>/full.json dari OSM API (satu request per jalur, dengan User-Agent sesuai kebijakan OSM).
2. Halte "lama" (id node < 10^10) di urutan member awal relation sudah berurutan, jadi dipakai sebagai kerangka.
   Halte yang ditambahkan belakangan biasanya tertempel di akhir daftar, jadi disisipkan ke posisi terbaik
   (cheapest insertion), lalu dirapikan dengan local search (relocate), dengan penalti bila halte berada di sisi
   kanan arah bus (di Indonesia bus berjalan di lajur kiri). Ini memakai materi local search (P5).
3. Simpan data/data.json. Urutan hasil sebaiknya dicek di peta (lihat README).

Data © OpenStreetMap contributors, lisensi ODbL. Jangan jalankan berulang-ulang: ambil sekali, simpan.
"""
import json, math, pathlib, sys, urllib.request, datetime

RELATIONS = {  # ref -> OSM relation id (lihat PRD untuk daftar lengkap 13 jalur)
    "1A": 5332612, "1B": 5334914, "2A": 1913445, "2B": 1761302, "3A": 5334915, "3B": 5334916,
    "4A": 5334917, "4B": 5334918, "5B": 9427228, "8": 9215878, "10": 15567400, "11": 15583919, "15": 15570596,
}
UA = "RuteKu-MiniProject-UGM/1.0 (tugas kuliah Prinsip AI)"
R, LAT0 = 6371000.0, -7.79
ROOT = pathlib.Path(__file__).resolve().parent.parent


def fetch(rel_id, cache=None):
    if cache:
        p = pathlib.Path(cache) / f"{rel_id}.json"
        if p.exists():
            return json.loads(p.read_text(encoding="utf-8"))
    req = urllib.request.Request(f"https://api.openstreetmap.org/api/0.6/relation/{rel_id}/full.json", headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def xy(lat, lon):
    return (math.radians(lon) * R * math.cos(math.radians(LAT0)), math.radians(lat) * R)


def order_stops(members, coords):
    """members: daftar id platform sesuai urutan relation; coords: id -> (lat, lon)."""
    k = next((i for i, p in enumerate(members) if int(p) > 1e10), len(members))
    if k < 3:  # relation baru (semua id besar): pakai urutan member apa adanya sebagai kerangka
        k = len(members)
    core, extra, seen = [], [], set()
    for i, p in enumerate(members):
        if p in seen:
            continue
        seen.add(p)
        (core if i < k else extra).append(p)
    C = {p: xy(*coords[p]) for p in core + extra}
    d = lambda a, b: math.hypot(C[a][0] - C[b][0], C[a][1] - C[b][1])

    def side(a, s, b):  # penalti bila s di sisi kanan arah a -> b dan dekat dengan garisnya
        A, S, B = C[a], C[s], C[b]
        dx, dy = B[0] - A[0], B[1] - A[1]
        L = math.hypot(dx, dy)
        if L < 1:
            return 0
        cross = (dx * (S[1] - A[1]) - dy * (S[0] - A[0])) / L
        t = ((S[0] - A[0]) * dx + (S[1] - A[1]) * dy) / (L * L)
        if t < -0.2 or t > 1.2:
            return 0
        return 1500 if -120 < cross < -3 else 0

    def total(t):
        n = len(t)
        return sum(d(t[i], t[(i + 1) % n]) + side(t[(i - 1) % n], t[i], t[(i + 1) % n]) for i in range(n))

    tour = core[:]
    rem = extra[:]
    while rem:  # cheapest insertion
        best = None
        for s in rem:
            for i in range(len(tour)):
                a, b = tour[i], tour[(i + 1) % len(tour)]
                c = d(a, s) + d(s, b) - d(a, b) + side(a, s, b)
                if best is None or c < best[2]:
                    best = (s, i, c)
        tour.insert(best[1] + 1, best[0])
        rem.remove(best[0])
    best_cost, improved, g = total(tour), True, 0
    while improved and g < 50:  # local search: pindahkan halte sisipan ke posisi lebih baik
        improved, g = False, g + 1
        for s in extra:
            i0 = tour.index(s)
            rest = tour[:i0] + tour[i0 + 1:]
            for i in range(len(rest)):
                cand = rest[:i + 1] + [s] + rest[i + 1:]
                c = total(cand)
                if c < best_cost - 1:
                    best_cost, tour, improved = c, cand, True
    return tour


# warna cadangan bila relation OSM tidak punya tag colour (dibedakan dari warna jalur lain dan dari ungu animasi)
PALETTE = ["#2E9E5B", "#B8338F", "#8A6D1F", "#0E8C8C", "#C2410C", "#4B5BD7", "#9C3D3D", "#5E7F1A", "#D63384", "#3F6E9E"]


def main(refs, tambah=False, cache=None):
    path = ROOT / "data" / "data.json"
    out = {"generated": datetime.date.today().isoformat(), "source": "OpenStreetMap (© OpenStreetMap contributors, ODbL)", "routes": [], "halte": {}}
    if tambah and path.exists():  # jalur yang sudah ada dipertahankan persis (urutan halte, jadwal)
        out = json.loads(path.read_text(encoding="utf-8"))
        out["generated"] = datetime.date.today().isoformat()
    used = {r["color"].upper() for r in out["routes"] if r.get("color")}
    for ref in refs:
        if any(r["ref"] == ref for r in out["routes"]):
            print(f"{ref} sudah ada, dilewati.")
            continue
        rid = RELATIONS[ref]
        print(f"Mengambil {ref} (relation {rid}) ...")
        j = fetch(rid, cache)
        rel = next(e for e in j["elements"] if e["type"] == "relation" and e["id"] == rid)
        nodes = {str(e["id"]): e for e in j["elements"] if e["type"] == "node"}
        members = [str(m["ref"]) for m in rel["members"] if m["type"] == "node" and m["role"].startswith("platform")]
        coords = {p: (nodes[p]["lat"], nodes[p]["lon"]) for p in members}
        order = order_stops(members, coords)
        t = rel.get("tags", {})
        color = t.get("colour", "")
        if not color or color.upper() in used:
            color = next(c for c in PALETTE if c.upper() not in used)
        used.add(color.upper())
        iv = "".join(ch for ch in t.get("interval", "15") if ch.isdigit()) or "15"
        out["routes"].append({"ref": ref, "osm_id": rid, "name": t.get("name", ref), "interval": int(iv),
                              "hours": t.get("opening_hours", "Mo-Su 05:30-20:30").replace("Mo-Su ", ""), "color": color,
                              "stops": [int(p) for p in order]})
        for p in order:
            n = nodes[p]; tg = n.get("tags", {})
            out["halte"][p] = [tg.get("name", p), round(n["lat"], 6), round(n["lon"], 6), tg.get("wheelchair", tg.get("ramp:wheelchair", ""))]
        print(f"  {len(order)} halte: " + " > ".join(out['halte'][p][0] for p in order[:6]) + " > ...")
    path.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    print("Tersimpan di data/data.json. Jalankan python tools/fetch_shapes.py dan python tools/build_data.py, lalu cek urutan di peta.")


if __name__ == "__main__":
    args = sys.argv[1:]
    cache = args[args.index("--cache") + 1] if "--cache" in args else None
    refs = [a for a in args if not a.startswith("--") and a != cache]
    main(refs or ["1A", "2A", "3A"], tambah="--tambah" in args, cache=cache)
