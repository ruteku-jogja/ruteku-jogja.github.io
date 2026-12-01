"""Ambil data jalur Trans Jogja dari OpenStreetMap dan rapikan urutan haltenya.

Jalankan (butuh internet):  python tools/fetch_osm.py 1A 2A 3A
Lalu:                         python tools/build_data.py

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


def fetch(rel_id):
    req = urllib.request.Request(f"https://api.openstreetmap.org/api/0.6/relation/{rel_id}/full.json", headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def xy(lat, lon):
    return (math.radians(lon) * R * math.cos(math.radians(LAT0)), math.radians(lat) * R)


def order_stops(members, coords):
    """members: daftar id platform sesuai urutan relation; coords: id -> (lat, lon)."""
    k = next((i for i, p in enumerate(members) if int(p) > 1e10), len(members))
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


def main(refs):
    out = {"generated": datetime.date.today().isoformat(), "source": "OpenStreetMap (© OpenStreetMap contributors, ODbL)", "routes": [], "halte": {}}
    for ref in refs:
        rid = RELATIONS[ref]
        print(f"Mengambil {ref} (relation {rid}) ...")
        j = fetch(rid)
        rel = next(e for e in j["elements"] if e["type"] == "relation" and e["id"] == rid)
        nodes = {str(e["id"]): e for e in j["elements"] if e["type"] == "node"}
        members = [str(m["ref"]) for m in rel["members"] if m["type"] == "node" and m["role"].startswith("platform")]
        coords = {p: (nodes[p]["lat"], nodes[p]["lon"]) for p in members}
        order = order_stops(members, coords)
        t = rel.get("tags", {})
        out["routes"].append({"ref": ref, "osm_id": rid, "name": t.get("name", ref), "interval": int(t.get("interval", 15)),
                              "hours": t.get("opening_hours", "Mo-Su 05:30-20:30").replace("Mo-Su ", ""), "color": t.get("colour", ""),
                              "stops": [int(p) for p in order]})
        for p in order:
            n = nodes[p]; tg = n.get("tags", {})
            out["halte"][p] = [tg.get("name", p), round(n["lat"], 6), round(n["lon"], 6), tg.get("wheelchair", tg.get("ramp:wheelchair", ""))]
        print(f"  {len(order)} halte: " + " > ".join(out['halte'][p][0] for p in order[:6]) + " > ...")
    (ROOT / "data" / "data.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    print("Tersimpan di data/data.json. Jalankan python tools/build_data.py, lalu cek urutan di peta.")


if __name__ == "__main__":
    main(sys.argv[1:] or ["1A", "2A", "3A"])
