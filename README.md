# RuteKu: Rute Trans Jogja yang Bisa Menjelaskan

Mini project mata kuliah **Prinsip Kecerdasan Artifisial** (UGM).

RuteKu menjawab *"naik jalur apa, dari halte mana, jam berapa"* untuk Trans Jogja, lalu menjelaskan **mengapa** rute itu yang dipilih. Aplikasinya web statis: bisa dibuka di HP dan laptop, tanpa server, tanpa API key.

## Fitur

- **Tanya.** Tulis pertanyaan bebas seperti *"dari UGM ke Malioboro jam 7 pagi"*, *"kampus biru ke bandara jam 9.30"*, atau *"dari Giwangan ke Prambanan sore tanpa transit"*. Bisa juga pilih halte dari daftar atau klik halte di peta. Jawabannya berisi garis waktu naik/turun, komposisi waktu (di bus, menunggu, jalan kaki), dan alasan.
- **"Harus sampai jam …".** *"dari Tugu ke Bandara harus sampai jam 8"* (atau pilih *Tiba sebelum* di form halte): AI mencari jam berangkat **paling lambat** yang masih tepat waktu dengan binary search atas A*.
- **Alasan kontrafaktual.** Alasan "kenapa rute ini" dihitung ulang dengan A*, bukan dikarang: *"Tanpa Jalur 3A, rute terbaik berikutnya 25 menit, 11 menit lebih lama"* dan *"Kalau tertinggal bus 10.01, kamu baru tiba 11.03"*.
- **Cara AI berpikir.** Menampilkan apa yang dipahami dari kalimat, aturan yang aktif, tabel A* vs UCS vs BFS, dan animasi halte yang diperiksa tiap algoritma di peta.
- **Lokasi saya dan jadwal halte.** Tombol panah mengisi halte terdekat dari GPS sebagai asal. Ketuk halte di peta untuk melihat perkiraan bus berikutnya per jalur. Halte transit ditandai titik gelap yang lebih besar.
- **13 jalur, garis mengikuti jalan.** 1A, 1B, 2A, 2B, 3A, 3B, 4A, 4B, 5B, 8, 10, 11, 15 (359 halte). Tombol *Jalur* memilih jalur yang tampil. Peta vektor OpenFreeMap (terang dan gelap asli), tanpa API key.
- **Tantang AI.** Pemain mendapat misi, lalu menyusun rute seperti penumpang (naik jalur apa, turun di mana). AI menilai dengan lima kasus: tidak valid, sama persis, beda tapi sama cepat, lebih lambat, atau lebih cepat dari AI (seharusnya mustahil, dan dicatat sebagai bug).

## Cara menjalankan

**Paling cepat:** buka `index.html` langsung di browser (klik dua kali). Peta latar (OpenFreeMap) dan pencarian rute sudah jalan; peta latar butuh internet.

**Dengan server lokal** (disarankan: tombol lokasi bekerja dan mode offline/PWA aktif; browser memblokir GPS dan service worker di `file://`):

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
css/style.css           tampilan (mobile-first, mode gelap; panel bawah bisa diseret di HP, panel samping di layar ≥ 900 px)
js/engine.js            mesin AI: graf, A*/UCS/BFS, aturan + forward chaining, parser, penjelasan, penilai Tantang AI
js/app.js               antarmuka: peta MapLibre, chat, animasi, Tantang AI
js/data.js              data jalur (dibangkitkan dari data/data.json)
data/data.json          halte, urutan jalur, interval, jam operasional, geometri jalan (dari OSM)
vendor/                 MapLibre GL JS 4.7.1 (disimpan lokal, tidak bergantung CDN)
tools/fetch_osm.py      ambil data halte + jadwal dari OpenStreetMap
tools/fetch_shapes.py   geometri jalan per jalur + perbaikan urutan halte dengan jarak jalan berarah
tools/build_data.py     data/data.json -> js/data.js
tools/experiments.js    eksperimen E1–E3 (memakai engine.js yang sama dengan aplikasi)
tools/plot_results.py   grafik untuk slide
results/  figures/      hasil eksperimen dan grafik
sw.js, manifest.webmanifest, icon*.png   dukungan "tambahkan ke layar utama" (ikon PNG untuk Android/iOS)
```

## Materi kuliah yang dipakai

| Materi | Di RuteKu |
| --- | --- |
| P1–2 Agen | Agen *utility-based*: memilih rute dengan biaya = menit perjalanan + β × naik bus (β = 5 menit; 30 bila "tanpa transit"). PEAS ada di PRD. |
| P4 Search | **State** = berdiri di halte, atau di dalam bus jalur X di posisi ke-i. **Aksi** = naik (menunggu bus berikutnya dari jadwal), lanjut ke halte berikut, turun, atau jalan kaki ≤ 250 m ke halte dekat. **A*** dengan heuristik jarak garis lurus ÷ kecepatan bus (admissible). **UCS** sebagai pembukti optimalitas. **BFS** untuk naik bus paling sedikit. **Binary search** atas A* untuk "harus sampai jam X" (jam tiba naik monoton terhadap jam berangkat). **Dijkstra** di graf jalan OSM untuk menggambar garis jalur. |
| P5 Local search | Merapikan urutan halte: cheapest insertion + or-opt dengan **jarak jalan berarah** (Dijkstra di jalan satu arah) di `tools/fetch_shapes.py --urutkan`. Versi garis lurus sebelumnya membuat urutan zig-zag di pasangan jalan satu arah (Malioboro–Mataram). |
| P6 Representasi pengetahuan | Aturan R1–R5 dengan **forward chaining** (jam operasional, titik transit, kursi roda, preferensi, pemetaan tempat ke halte) dan *frame* halte (nama, koordinat, jalur, akses kursi roda). Jejak inferensi tampil di tab *Cara AI berpikir*. |
| P9 LLM / GenAI | Belum dipakai di versi demo: penjelasan dibuat dari template yang 100% *grounded* pada hasil search. Bisa ditambahkan LLM untuk memperhalus kalimat, asalkan lewat proxy server (API key tidak boleh ada di web statis). |

## Hasil eksperimen

Jalankan ulang dengan `node tools/experiments.js` lalu `python tools/plot_results.py`.

Data: 13 jalur, 359 halte (1 Desember 2026).

- **E1:** A* dan UCS memberi biaya yang sama di **300/300** pasangan acak. A* memeriksa rata-rata **33% lebih sedikit** halte (119,1 vs 177,5). Rute BFS (naik paling sedikit) lebih lambat > 0,5 menit dari A* di **191/300** pasangan.
- **E2:** brute force **1.308** rute alternatif dengan ≤ 2× naik bus pada 150 pasangan: **0** yang lebih cepat dari A*.
- **E3:** contoh kelima kasus penilaian Tantang AI ada di `results/e3_tantang.csv`.

Grafik: `figures/01_astar_vs_ucs.png`, `figures/02_bfs_vs_astar.png`, `figures/03_bruteforce_gap.png`.

## Data dan cara memperbarui

Data halte dan jalur diambil dari OpenStreetMap (relation Trans Jogja yang dipetakan proyek SpaceTime UGM). Urutan member relation di OSM sering tidak rapi, jadi urutan halte disusun ulang dengan jarak jalan berarah, dan garis jalur digambar dari ruas jalan relation.

```bash
python tools/fetch_osm.py 1A 2A 3A                 # butuh internet; ambil sekali saja
python tools/fetch_osm.py --tambah 1B 2B           # tambah jalur tanpa mengubah yang sudah ada
python tools/fetch_shapes.py --urutkan             # geometri jalan + rapikan urutan halte
python tools/build_data.py                         # perbarui js/data.js
node tools/experiments.js && python tools/plot_results.py
```

`fetch_shapes.py` mencetak pemeriksaan per jalur (halte terjauh dari jalan, ruas yang memutar > 3× garis lurus). Setelah menambah jalur, **cek di peta**: buka tombol *Jalur*, sisakan satu jalur, lalu pastikan garisnya mengikuti jalan yang benar.

## Keterbatasan (sampaikan saat presentasi)

1. **Jadwal adalah perkiraan.** Interval dan jam operasional dari OSM; bus pertama dianggap lewat terminal 05.30, lalu tiap interval. Waktu tempuh = jarak garis lurus × 1,3 ÷ 20 km/jam + 30 detik per halte.
2. **Data komunitas.** OSM bukan data resmi Dishub DIY. Cek info resmi Trans Jogja sebelum bepergian.
3. **13 jalur dari OSM**, belum seluruh jaringan Trans Jogja. Waktu tempuh masih dari jarak garis lurus × 1,3 (bukan panjang jalan sebenarnya) supaya model tetap sederhana dan heuristik A* tetap admissible.
4. **Penalti transit** membuat optimalitas sedikit bergantung pada urutan label bila β > 0; dengan β = 0 (dipakai di Tantang AI) A* tepat optimal terhadap waktu.

## Lisensi dan atribusi

- Data jalur © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), lisensi ODbL.
- Peta latar: [OpenFreeMap](https://openfreemap.org), data © OpenMapTiles dan OpenStreetMap contributors.
- [MapLibre GL JS](https://maplibre.org) lisensi BSD-3 (`vendor/MAPLIBRE-LICENSE.txt`).
