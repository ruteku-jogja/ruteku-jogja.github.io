"""Tambahkan geometri jalan (garis jalur mengikuti jalan) ke data/data.json.

Jalankan (butuh internet):  python tools/fetch_shapes.py [--urutkan] [jalur ...]
Lalu:                         python tools/build_data.py

--urutkan  memperbaiki urutan halte dengan jarak jalan BERARAH (bukan garis lurus). Urutan dari fetch_osm.py bisa
           zig-zag di jalan satu arah yang berpasangan (mis. Malioboro–Mataram), karena halte di dua ruas itu dekat
           secara garis lurus. Setelah memakai opsi ini, jalankan ulang node tools/experiments.js.

Tanpa --urutkan, urutan halte di data/data.json tidak diubah (mesin AI dan hasil eksperimen tetap sama).
Skrip ini menambah dua kolom per jalur:
- "shape": titik-titik [lat, lon] ruas jalan jalur, mulai dari halte pertama dan berputar sampai kembali ke sana;
- "cut":   untuk tiap halte, indeks titik di "shape" tempat halte itu berada.
Potongan rute antara halte naik (i0) dan turun (i1) = shape[cut[i0] .. cut[i1]] (i1 = n berarti akhir putaran).

Cara kerja:
1. Ambil relation/<id>/full.json dari OSM API (sama seperti fetch_osm.py). Opsi --cache DIR memakai file
   <id>.json yang sudah diunduh supaya tidak membebani server OSM.
2. Bangun graf jalan dari way jalur (anggota tanpa role), dengan arah sesuai tag oneway. Urutan way di relation
   OSM sering bolong, jadi garis tidak disambung menurut urutan itu.
3. Untuk tiap pasangan halte berurutan, cari jalur terpendek di graf itu (Dijkstra, materi search P4). Halte
   dipetakan ke beberapa node terdekat supaya sisi jalan yang benar terpilih pada jalan dua lajur terpisah.
4. Sederhanakan garis (Douglas-Peucker, toleransi ±4 m) dengan tetap mempertahankan titik halte.

Data © OpenStreetMap contributors, lisensi ODbL.
"""
import heapq, json, math, pathlib, sys, urllib.request

UA = "RuteKu-MiniProject-UGM/1.0 (tugas kuliah Prinsip AI)"
R, LAT0 = 6371000.0, -7.79
ROOT = pathlib.Path(__file__).resolve().parent.parent


def fetch(rel_id, cache):
    if cache:
        p = pathlib.Path(cache) / f"{rel_id}.json"
        if p.exists():
            return json.loads(p.read_text(encoding="utf-8"))
    req = urllib.request.Request(f"https://api.openstreetmap.org/api/0.6/relation/{rel_id}/full.json", headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def xy(p):
    return (math.radians(p[1]) * R * math.cos(math.radians(LAT0)), math.radians(p[0]) * R)


def dist(a, b):
    A, B = xy(a), xy(b)
    return math.hypot(A[0] - B[0], A[1] - B[1])


def graph(j, rel, mode="arah"):
    """Graf jalan dari way jalur: simpul = node OSM, sisi = ruas antar-node berurutan.
    mode "arah": ikuti tag oneway (kecuali bus/angkutan umum dikecualikan); "bebas": abaikan arah;
    "sambung": seperti "bebas" ditambah lompatan pendek (≤ 60 m, biaya 5×) antar-node yang tidak tersambung di OSM."""
    nodes = {e["id"]: (e["lat"], e["lon"]) for e in j["elements"] if e["type"] == "node"}
    ways = {e["id"]: e for e in j["elements"] if e["type"] == "way"}
    adj = {}
    for m in rel["members"]:
        if m["type"] != "way" or m["role"] != "" or m["ref"] not in ways:
            continue
        w = ways[m["ref"]]; tg = w.get("tags", {}); nd = w["nodes"]
        psv = tg.get("oneway:bus", tg.get("oneway:psv")) == "no"
        one = mode == "arah" and not psv and (tg.get("oneway") in ("yes", "1", "true") or tg.get("junction") in ("roundabout", "circular"))
        rev = mode == "arah" and not psv and tg.get("oneway") == "-1"
        for a, b in zip(nd, nd[1:]):
            d = dist(nodes[a], nodes[b])
            if not rev:
                adj.setdefault(a, []).append((b, d))
            if rev or not one:
                adj.setdefault(b, []).append((a, d))
    if mode == "sambung":
        ids = list(adj)
        for a in ids:  # ujung way yang buntu disambung ke node terdekat lain
            if len(adj[a]) > 1:
                continue
            for b in ids:
                if b != a and all(b != x for x, _ in adj[a]):
                    d = dist(nodes[a], nodes[b])
                    if d <= 60:
                        adj[a].append((b, d * 5)); adj[b].append((a, d * 5))
    return nodes, adj


def shortest(adj, nodes, srcs, dsts):
    """Dijkstra multi-sumber: srcs/dsts = {node: biaya tambahan (jarak halte ke node)}. Kembalikan (biaya, jalur node)."""
    pq = [(c, n) for n, c in srcs.items()]
    heapq.heapify(pq)
    best, prev = dict(srcs), {n: None for n in srcs}
    while pq:
        c, n = heapq.heappop(pq)
        if c > best.get(n, 1e18):
            continue
        if n in dsts:
            path = [n]
            while prev[path[-1]] is not None:
                path.append(prev[path[-1]])
            return c + dsts[n], path[::-1]
        for m, d in adj.get(n, []):
            if c + d < best.get(m, 1e18):
                best[m], prev[m] = c + d, n
                heapq.heappush(pq, (c + d, m))
    return None, None


def project(p, a, b):
    """Proyeksi p ke ruas a-b: (jarak meter, t di [0, 1], titik proyeksi)."""
    P, A, B = xy(p), xy(a), xy(b)
    dx, dy = B[0] - A[0], B[1] - A[1]
    L2 = dx * dx + dy * dy
    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / L2))
    q = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
    return math.hypot(P[0] - (A[0] + dx * t), P[1] - (A[1] + dy * t)), t, q


def locate(line, p, start, window):
    """Ruas terdekat dengan p di antara indeks start .. start+window (ruas i = line[i] -> line[i+1])."""
    best = None
    for i in range(start, min(len(line) - 1, start + window)):
        d, t, q = project(p, line[i], line[i + 1])
        if best is None or d < best[0] - 1e-6:
            best = (d, i, t, q)
    return best


def simplify(pts, keep, tol):
    """Douglas-Peucker; indeks di 'keep' (posisi halte) selalu dipertahankan. Mengembalikan (titik, peta indeks lama -> baru)."""
    mark = [False] * len(pts)
    mark[0] = mark[-1] = True
    for k in keep:
        mark[k] = True
    anchors = [i for i, m in enumerate(mark) if m]
    for a, b in zip(anchors, anchors[1:]):
        stack = [(a, b)]
        while stack:
            s, e = stack.pop()
            if e - s < 2:
                continue
            dmax, imax = 0, None
            for i in range(s + 1, e):
                d = project(pts[i], pts[s], pts[e])[0]
                if d > dmax:
                    dmax, imax = d, i
            if dmax > tol:
                mark[imax] = True
                stack += [(s, imax), (imax, e)]
    newidx, out = {}, []
    for i, m in enumerate(mark):
        if m:
            newidx[i] = len(out)
            out.append(pts[i])
    return out, newidx


def build_shape(graphs, stops):
    """graphs: [(nodes, adj)] dari yang paling ketat ke paling longgar. stops: [lat, lon] halte berurutan.
    Kembalikan (shape, cut, halte terjauh dari jalan, ruas tanpa jalan)."""
    nodes = graphs[0][0]
    ids = list(graphs[-1][1])
    def near(p):  # beberapa node jalan terdekat (jalan dua lajur terpisah: biar Dijkstra yang memilih sisi yang benar)
        c = sorted((dist(p, nodes[n]), n) for n in ids)[:12]
        return {n: d * 3 for d, n in c if d <= max(80, c[0][0] + 30)}
    cand = [near(s) for s in stops]
    work_ids, cut, worst, gaps, loose = [], [], (0, None), [], []
    n = len(stops)
    for k in range(n):
        a = {work_ids[-1]: 0} if work_ids else cand[k]  # lanjut dari node tempat ruas sebelumnya berakhir
        b = cand[(k + 1) % n]
        path = None
        for g, (_, adj) in enumerate(graphs):
            c, path = shortest(adj, nodes, a, b)
            if path is not None:
                if g:
                    loose.append(k)
                break
        if path is None:  # tetap tidak tersambung: tarik garis lurus
            gaps.append(k)
            path = [min(a, key=a.get), min(b, key=b.get)]
        if not work_ids:
            work_ids = [path[0]]
        cut.append(len(work_ids) - 1)
        work_ids.extend(path[1:])
        dk = dist(stops[k], nodes[work_ids[cut[-1]]])
        if dk > worst[0]:
            worst = (dk, k)
    pts = [nodes[i] for i in work_ids]
    shape, newidx = simplify(pts, cut, 4.0)
    cut = [newidx[c] for c in cut]
    return [[round(a, 5), round(b, 5)] for a, b in shape], cut, worst, gaps, loose


def road_matrix(graphs, stops):
    """Jarak jalan BERARAH antar-halte (meter). Arah satu jalur ikut dihitung, jadi halte di seberang jalan
    tidak dianggap dekat. Bila tidak tersambung secara berarah, pakai graf tanpa arah dengan penalti 3×."""
    nodes = graphs[0][0]
    ids = list(graphs[-1][1])
    near = []
    for p in stops:
        c = sorted((dist(p, nodes[n]), n) for n in ids)[:12]
        near.append({n: d * 3 for d, n in c if d <= max(80, c[0][0] + 30)})
    n = len(stops)
    M = [[0.0] * n for _ in range(n)]
    for g, (_, adj) in enumerate(graphs):
        for a in range(n):
            best = dict(near[a]); pq = [(c, x) for x, c in near[a].items()]; heapq.heapify(pq)
            while pq:  # Dijkstra penuh dari halte a
                c, x = heapq.heappop(pq)
                if c > best.get(x, 1e18):
                    continue
                for y, d in adj.get(x, []):
                    if c + d < best.get(y, 1e18):
                        best[y] = c + d; heapq.heappush(pq, (c + d, y))
            for b in range(n):
                if a != b and (g == 0 or M[a][b] >= 1e17):
                    v = min((best.get(x, 1e18) + cb for x, cb in near[b].items()), default=1e18)
                    M[a][b] = v * (3 if g else 1) if v < 1e17 else 1e18
    return M


def order_by_road(M, first=0):
    """Urutkan halte jadi satu putaran dengan total jarak jalan berarah terkecil:
    cheapest insertion lalu local search (pindahkan satu halte / potongan pendek ke posisi lain). Materi P5."""
    n = len(M)
    cost = lambda t: sum(M[t[i]][t[(i + 1) % len(t)]] for i in range(len(t)))
    far = max(range(n), key=lambda b: M[first][b] + M[b][first] if b != first else -1)
    tour, rem = [first, far], [i for i in range(n) if i not in (first, far)]
    while rem:
        best = None
        for s in rem:
            for i in range(len(tour)):
                a, b = tour[i], tour[(i + 1) % len(tour)]
                c = M[a][s] + M[s][b] - M[a][b]
                if best is None or c < best[2]:
                    best = (s, i, c)
        tour.insert(best[1] + 1, best[0]); rem.remove(best[0])
    cur, improved = cost(tour), True
    while improved:
        improved = False
        for L in (1, 2, 3):  # or-opt: pindahkan potongan sepanjang L
            for i in range(1, n - L + 1):
                seg, rest = tour[i:i + L], tour[:i] + tour[i + L:]
                for j in range(len(rest)):
                    cand = rest[:j + 1] + seg + rest[j + 1:]
                    c = cost(cand)
                    if c < cur - 1:
                        tour, cur, improved = cand, c, True
                        break
                if improved:
                    break
            if improved:
                break
    k = tour.index(first)
    return tour[k:] + tour[:k], cur


def main(argv):
    cache = argv[argv.index("--cache") + 1] if "--cache" in argv else None
    only = [a for a in argv if not a.startswith("--") and a != cache]
    path = ROOT / "data" / "data.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    for r in data["routes"]:
        if only and r["ref"] not in only:
            continue
        j = fetch(r["osm_id"], cache)
        rel = next(e for e in j["elements"] if e["type"] == "relation" and e["id"] == r["osm_id"])
        graphs = [graph(j, rel, m) for m in ("arah", "bebas", "sambung")]
        stops = [tuple(data["halte"][str(h)][1:3]) for h in r["stops"]]
        if "--urutkan" in argv:  # perbaiki urutan halte memakai jarak jalan berarah
            M = road_matrix(graphs, stops)
            old = sum(M[i][(i + 1) % len(M)] for i in range(len(M)))
            order, new = order_by_road(M)
            if new < old - 1:
                moved = sum(1 for i, k in enumerate(order) if k != i)
                print(f"{r['ref']}: urutan halte diperbaiki ({moved} posisi berubah), putaran {old / 1000:.1f} -> {new / 1000:.1f} km")
                r["stops"] = [r["stops"][k] for k in order]
                stops = [stops[k] for k in order]
        shape, cut, worst, gaps, loose = build_shape(graphs, stops)
        # pemeriksaan: panjang garis antar-halte vs garis lurus (rasio besar = kemungkinan salah potong)
        L = lambda a, b: sum(dist(shape[i], shape[i + 1]) for i in range(a, b))
        ratios = [(L(cut[k], cut[k + 1]) / max(30, dist(stops[k], stops[k + 1])), k) for k in range(len(cut) - 1)]
        bad = [(round(x, 1), data["halte"][str(r["stops"][k])][0]) for x, k in ratios if x > 3]
        r["shape"], r["cut"] = shape, cut
        total = L(0, len(shape) - 1) / 1000
        print(f"{r['ref']}: {len(graphs[0][1])} node jalan -> {len(shape)} titik, putaran {total:.1f} km; "
              f"halte terjauh dari garis {worst[0]:.0f} m; ruas janggal: {bad or 'tidak ada'}; arah diabaikan: {len(loose)} ruas; garis lurus: {gaps or 'tidak ada'}")
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    print("Tersimpan di data/data.json. Jalankan python tools/build_data.py, lalu cek tiap jalur di peta.")


if __name__ == "__main__":
    main(sys.argv[1:])
