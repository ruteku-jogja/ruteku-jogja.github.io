"""Buat grafik untuk slide dari results/*.csv. Jalankan: python tools/plot_results.py"""
import csv, json, pathlib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

root = pathlib.Path(__file__).resolve().parent.parent
res, fig_dir = root / "results", root / "figures"
fig_dir.mkdir(exist_ok=True)
INK, MUTED, GRID = "#14211f", "#6b7a77", "#e3e8e6"
ASTAR, UCS, BFS = "#137a6f", "#9aa7a4", "#e56a00"
plt.rcParams.update({"font.size": 11, "axes.edgecolor": GRID, "axes.labelcolor": INK, "xtick.color": MUTED,
                     "ytick.color": MUTED, "axes.spines.top": False, "axes.spines.right": False, "figure.dpi": 150})

def read(name):
    with open(res / name, encoding="utf-8") as f:
        return list(csv.DictReader(f))

e1, e2 = read("e1_search.csv"), read("e2_bruteforce.csv")
summary = json.loads((res / "ringkasan.json").read_text(encoding="utf-8"))

# 1. A* vs UCS: halte diperiksa
u = [int(r["ucs_halte_diperiksa"]) for r in e1]; a = [int(r["astar_halte_diperiksa"]) for r in e1]
fig, ax = plt.subplots(figsize=(6.4, 4.6))
lim = max(u + a) + 5
ax.plot([0, lim], [0, lim], color=GRID, lw=1.5, zorder=0)
ax.scatter(u, a, s=16, color=ASTAR, alpha=0.6, edgecolor="none")
ax.set_xlim(0, lim); ax.set_ylim(0, lim)
ax.set_xlabel("Halte diperiksa oleh UCS"); ax.set_ylabel("Halte diperiksa oleh A*")
ax.set_title(f"A* memeriksa {100 * (1 - summary['e1']['rata_halte']['astar'] / summary['e1']['rata_halte']['ucs']):.0f}% lebih sedikit halte,\n"
             f"dengan biaya sama dengan UCS di {summary['e1']['astar_sama_ucs']}/{summary['e1']['pasangan']} pasangan", loc="left", color=INK, fontsize=12)
ax.text(lim * 0.62, lim * 0.68, "garis sama banyak", color=MUTED, rotation=37, fontsize=9)
fig.tight_layout(); fig.savefig(fig_dir / "01_astar_vs_ucs.png"); plt.close(fig)

# 2. Trade-off: BFS (naik paling sedikit) vs A* (tercepat)
pts = [(float(r["astar_menit"]), float(r["bfs_menit"])) for r in e1 if r["bfs_menit"]]
slower = [(x, y) for x, y in pts if y > x + 0.5]; same = [(x, y) for x, y in pts if y <= x + 0.5]
fig, ax = plt.subplots(figsize=(6.4, 4.6))
lim = max(max(p) for p in pts) + 10
ax.plot([0, lim], [0, lim], color=GRID, lw=1.5, zorder=0)
ax.scatter(*zip(*same), s=16, color=UCS, alpha=0.6, edgecolor="none", label="BFS sama cepat")
ax.scatter(*zip(*slower), s=18, color=BFS, alpha=0.75, edgecolor="none", label="BFS lebih lambat")
ax.set_xlim(0, lim); ax.set_ylim(0, lim)
ax.set_xlabel("Waktu rute A* (menit)"); ax.set_ylabel("Waktu rute BFS (menit)")
ax.set_title(f"Paling sedikit naik bus (BFS) tidak selalu tercepat:\nlebih lambat di {len(slower)}/{len(pts)} pasangan", loc="left", color=INK, fontsize=12)
ax.legend(frameon=False, loc="upper left")
fig.tight_layout(); fig.savefig(fig_dir / "02_bfs_vs_astar.png"); plt.close(fig)

# 3. Brute force: selisih semua rute alternatif terhadap A*
gaps = [float(r["selisih_menit"]) for r in e2]
fig, ax = plt.subplots(figsize=(6.4, 4.2))
ax.hist(gaps, bins=30, color=ASTAR, alpha=0.85)
ax.axvline(0, color=BFS, lw=2)
ax.text(12, ax.get_ylim()[1] * 0.78, "← A* (selisih 0)", color=BFS, fontsize=10)
ax.set_xlabel("Selisih waktu rute alternatif terhadap A* (menit)"); ax.set_ylabel("Jumlah rute")
ax.set_title(f"Dari {summary['e2']['rute_dievaluasi']} rute alternatif (≤ 2× naik bus),\n{summary['e2']['lebih_cepat_dari_astar']} yang lebih cepat dari A*", loc="left", color=INK, fontsize=12)
fig.tight_layout(); fig.savefig(fig_dir / "03_bruteforce_gap.png"); plt.close(fig)
print("Grafik tersimpan di", fig_dir)
