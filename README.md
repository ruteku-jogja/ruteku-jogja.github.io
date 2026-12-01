# RuteKu: Rute Trans Jogja yang Bisa Menjelaskan

Mini project mata kuliah **Prinsip Kecerdasan Artifisial** (UGM).

RuteKu menjawab *"naik jalur apa, dari halte mana, jam berapa"* untuk Trans Jogja, lalu menjelaskan **mengapa** rute itu yang dipilih. Aplikasinya web statis: bisa dibuka di HP dan laptop, tanpa server, tanpa API key.

## Fitur

- **Tanya.** Tulis pertanyaan bebas seperti *"dari UGM ke Malioboro jam 7 pagi"*, *"kampus biru ke bandara jam 9.30"*, atau *"dari Giwangan ke Prambanan sore tanpa transit"*. Bisa juga pilih halte dari daftar atau klik halte di peta. Jawabannya berisi langkah naik/turun, perkiraan jam, dan alasan ("kalau naik jalur lain dulu, 12 menit lebih lama").
- **Cara AI berpikir.** Menampilkan apa yang dipahami dari kalimat, aturan yang aktif, tabel A* vs UCS vs BFS, dan animasi halte yang diperiksa tiap algoritma di peta.
- **Tantang AI.** Pemain mendapat misi, lalu menyusun rute seperti penumpang (naik jalur apa, turun di mana). AI menilai dengan lima kasus: tidak valid, sama persis, beda tapi sama cepat, lebih lambat, atau lebih cepat dari AI (seharusnya mustahil, dan dicatat sebagai bug).

## Cara menjalankan

**Paling cepat:** buka `index.html` langsung di browser (klik dua kali). Peta latar butuh internet; pencarian rute berjalan offline.

**Dengan server lokal** (disarankan, supaya mode offline/PWA aktif):

```bash
python -m http.server 8000
# buka http://localhost:8000
```

## Upload ke GitHub dan bagikan (GitHub Pages)

1. Buat repository baru di GitHub, misalnya `ruteku` (Public).
2. Upload **isi** folder ini (bukan foldernya) ke repository tersebut. Bisa lewat tombol *Add file → Upload files*, atau:
   ```bash
   git init
   git add .
   git commit -m "RuteKu: versi pertama"
   git branch -M main
   git remote add origin https://github.com/<username>/ruteku.git
   git push -u origin main
   ```
3. Di repository: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, pilih branch `main` dan folder `/ (root)`, lalu **Save**.
4. Tunggu 1–2 menit. Link aplikasinya: `https://<username>.github.io/ruteku/`. Bagikan link ini ke teman.
5. Di HP, buka link tersebut lalu pilih **Tambahkan ke layar utama** supaya terasa seperti aplikasi.

## Struktur folder

```
index.html              halaman aplikasi
css/style.css           tampilan (mobile-first; panel samping di layar ≥ 900 px)
js/engine.js            mesin AI: graf, A*/UCS/BFS, aturan + forward chaining, parser, penjelasan, penilai Tantang AI
js/app.js               antarmuka: peta Leaflet, chat, animasi, Tantang AI
js/data.js              data jalur (dibangkitkan dari data/data.json)
data/data.json          halte, urutan jalur, interval, jam operasional (dari OSM)
vendor/                 Leaflet 1.9.4 (disimpan lokal, tidak bergantung CDN)
tools/fetch_osm.py      ambil + rapikan data dari OpenStreetMap
tools/build_data.py     data/data.json -> js/data.js
tools/experiments.js    eksperimen E1–E3 (memakai engine.js yang sama dengan aplikasi)
tools/plot_results.py   grafik untuk slide
results/  figures/      hasil eksperimen dan grafik
sw.js, manifest.webmanifest, icon.svg   dukungan "tambahkan ke layar utama"
```

## Materi kuliah yang dipakai

| Materi | Di RuteKu |
| --- | --- |
| P1–2 Agen | Agen *utility-based*: memilih rute dengan biaya = menit perjalanan + β × naik bus (β = 5 menit; 30 bila "tanpa transit"). PEAS ada di PRD. |
| P4 Search | **State** = berdiri di halte, atau di dalam bus jalur X di posisi ke-i. **Aksi** = naik (menunggu bus berikutnya dari jadwal), lanjut ke halte berikut, turun, atau jalan kaki ≤ 250 m ke halte dekat. **A*** dengan heuristik jarak garis lurus ÷ kecepatan bus (admissible). **UCS** sebagai pembukti optimalitas. **BFS** untuk naik bus paling sedikit. |
| P5 Local search | Merapikan urutan halte dari OSM (cheapest insertion + relocate) di `tools/fetch_osm.py`. |
| P6 Representasi pengetahuan | Aturan R1–R5 dengan **forward chaining** (jam operasional, titik transit, kursi roda, preferensi, pemetaan tempat ke halte) dan *frame* halte (nama, koordinat, jalur, akses kursi roda). Jejak inferensi tampil di tab *Cara AI berpikir*. |
| P9 LLM / GenAI | Belum dipakai di versi demo: penjelasan dibuat dari template yang 100% *grounded* pada hasil search. Bisa ditambahkan LLM untuk memperhalus kalimat, asalkan lewat proxy server (API key tidak boleh ada di web statis). |

## Hasil eksperimen

Jalankan ulang dengan `node tools/experiments.js` lalu `python tools/plot_results.py`.

- **E1:** A* dan UCS memberi biaya yang sama di **300/300** pasangan acak. A* memeriksa rata-rata **22% lebih sedikit** halte (45,6 vs 58,7). Rute BFS (naik paling sedikit) lebih lambat > 0,5 menit dari A* di **106/300** pasangan.
- **E2:** brute force **715** rute alternatif dengan ≤ 2× naik bus pada 150 pasangan: **0** yang lebih cepat dari A*.
- **E3:** contoh kelima kasus penilaian Tantang AI ada di `results/e3_tantang.csv`.

Grafik: `figures/01_astar_vs_ucs.png`, `figures/02_bfs_vs_astar.png`, `figures/03_bruteforce_gap.png`.

## Data dan cara memperbarui

Data halte dan jalur diambil dari OpenStreetMap (relation Trans Jogja yang dipetakan proyek SpaceTime UGM). Di OSM, halte yang baru ditambahkan sering tertempel di akhir daftar, jadi urutannya dirapikan otomatis oleh `tools/fetch_osm.py`.

```bash
python tools/fetch_osm.py 1A 2A 3A     # butuh internet; ambil sekali saja
python tools/build_data.py             # perbarui js/data.js
```

Setelah menambah jalur, **cek urutan halte di peta**: buka aplikasi, matikan jalur lain lewat legenda, lalu pastikan garisnya mengikuti jalan yang benar. Jalur 4A sengaja belum dimasukkan karena urutan otomatisnya belum rapi (hanya 7 halte "lama" sebagai kerangka); perlu dicek manual dulu.

## Keterbatasan (sampaikan saat presentasi)

1. **Jadwal adalah perkiraan.** Interval dan jam operasional dari OSM; bus pertama dianggap lewat terminal 05.30, lalu tiap interval. Waktu tempuh = jarak garis lurus × 1,3 ÷ 20 km/jam + 30 detik per halte.
2. **Data komunitas.** OSM bukan data resmi Dishub DIY. Cek info resmi Trans Jogja sebelum bepergian.
3. **Baru 3 jalur** (1A, 2A, 3A). Garis di peta menghubungkan halte secara lurus, bukan mengikuti jalan.
4. **Penalti transit** membuat optimalitas sedikit bergantung pada urutan label bila β > 0; dengan β = 0 (dipakai di Tantang AI) A* tepat optimal terhadap waktu.

## Lisensi dan atribusi

- Data peta dan jalur © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), lisensi ODbL. Peta latar © CARTO.
- [Leaflet](https://leafletjs.com) © Volodymyr Agafonkin, lisensi BSD-2 (`vendor/LEAFLET-LICENSE`).
