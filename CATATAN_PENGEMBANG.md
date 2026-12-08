# Catatan Pengembang RuteKu

Daftar yang masih kurang dari aplikasi, hasil review 1 Desember 2026. Centang (`[x]`) bila sudah selesai.
Prioritas: **P1** = paling terlihat saat demo, **P2** = penting, **P3** = bagus bila ada waktu.

## Prioritas untuk presentasi

Kalau waktu terbatas, kerjakan tiga ini dulu. Ketiganya tidak menyentuh mesin AI (`js/engine.js`).

- [x] Tombol **"Dari lokasi saya"** (F1)
- [x] **Penanda halte transit** dan titik halte lebih besar (T1, T2)
- [x] **Kartu jawaban berbentuk garis waktu** (T3)

Berikutnya, urut dari yang paling penting:

- [x] **Garis jalur mengikuti jalan sebenarnya** (F3): paling memengaruhi kepercayaan penonton saat demo
- [x] **Peta latar OpenFreeMap + MapLibre** (T8): peta tidak bolong lagi, lebih mirip Google Maps

## Fitur

| ID | Prio | Masalah | Usulan | Lokasi |
| --- | --- | --- | --- | --- |
| F1 ✓ | P1 | Penumpang sering tidak tahu nama halte terdekat. Ikon pin di sebelah kolom ketik terlihat seperti tombol lokasi, padahal hanya membuka daftar halte. | Tambah tombol GPS (`navigator.geolocation`): cari halte terdekat, isi sebagai asal. Ganti ikon tombol daftar halte supaya tidak tertukar. | `index.html` (`#btnPick`), `js/app.js` |
| F2 ✓ | P2 | Baru 3 jalur (1A, 2A, 3A). Banyak tujuan populer belum terjangkau. | Tambah jalur lewat `tools/fetch_osm.py`, cek urutan halte di peta. Sementara itu, beri pesan jelas saat tempat tidak terjangkau, jangan hanya "tidak ketemu". | `tools/`, `data/data.json` |
| F3 ✓ | P1 | Garis rute ditarik lurus dari halte ke halte, tidak mengikuti jalan. Contoh: 3A dari GIK UGM ke Malioboro terlihat memotong diagonal menembus blok bangunan. | `fetch_osm.py` sudah mengunduh `relation/<id>/full.json` yang berisi way (ruas jalan) jalur, tapi hanya halte yang disimpan. Simpan juga urutan titik way per jalur ke `data/data.json` (tanpa perlu sumber data baru), lalu gambar garis jalur dan potongan rute (antara halte naik dan turun) dari geometri itu. Cek tiap jalur di peta setelahnya. | `tools/fetch_osm.py`, `tools/build_data.py`, `js/app.js` `legPoints()` dan gambar jalur |
| F4 ✓ | P2 | Belum ada mode "harus sampai jam …". | Parser mengenali "sampai jam X"; cari mundur, atau coba beberapa jam berangkat dan ambil yang paling akhir tapi masih tepat waktu. | `js/engine.js` `parseQuestion`, `ask` |
| F5 ✓ | P2 | Popup halte belum menampilkan jadwal. | Tampilkan "bus berikutnya" per jalur (2–3 jam keberangkatan) dari model interval. | `js/app.js` `openHaltePopup()` |
| F6 ✓ | P3 | Form pilih halte tidak punya tombol tukar asal↔tujuan; riwayat chat tidak bisa dikosongkan. | Tambah tombol ⇅ di `#picker` dan tombol "Bersihkan" di tab Tanya. | `index.html`, `js/app.js` |
| F7 | P3 | Materi P9 (LLM) belum dipakai. | Opsional: perhalus kalimat penjelasan dengan LLM lewat proxy server. API key tidak boleh ada di web statis. | README bagian materi |

## Tampilan

| ID | Prio | Masalah | Usulan | Lokasi |
| --- | --- | --- | --- | --- |
| T1 ✓ | P1 | Halte transit tidak dibedakan; warna titik hanya dari jalur pertama. | Halte yang dilewati ≥ 2 jalur: titik lebih besar, isi gelap atau cincin dua warna. | `js/app.js:35` |
| T2 ✓ | P1 | Titik halte terlalu kecil disentuh di HP (radius 4,5 px). | Radius visual 6–7 px, area sentuh ≥ 24 px (marker transparan di bawahnya atau `bubblingMouseEvents`). | `js/app.js:35` |
| T3 ✓ | P1 | Langkah naik/turun masih paragraf. | Garis waktu vertikal: jam di kiri, halte–bus–halte di kanan, warna sesuai jalur. | `js/app.js` `renderAnswer()`, `css/style.css` `.legs` |
| T4 ✓ | P2 | Alasan sering tipis (mis. "Halte GIK UGM hanya dilewati Jalur 3A"). | Untuk rute satu jalur, bandingkan dengan alternatif terdekat (jalan ke halte lain lalu naik jalur lain) dan sebut selisih menitnya. | `js/engine.js` `explain()` |
| T5 ✓ | P2 | Pertanyaan lanjutan ("Kalau berangkat 08.00?") mengulang seluruh kartu. | Tampilkan ringkasan perbedaan saja ("rute sama, tiba 08.22"); kartu penuh hanya bila rutenya berubah. | `js/app.js` `run()`, `renderAnswer()` |
| T6 ✓ | P3 | Belum ada mode gelap. | Pakai variabel di `:root` yang sudah ada; tambah `@media (prefers-color-scheme: dark)`. | `css/style.css` |
| T7 ✓ | P3 | Fungsi tombol legenda 1A/2A/3A tidak jelas. | Tambah tooltip/teks kecil "ketuk untuk sembunyikan jalur". | `js/app.js` bagian legenda |
| T8 ✓ | P1 | Peta latar bolong-bolong (kotak kosong): server tile OSM membatasi pemakaian aplikasi. Mode gelap hanya filter CSS yang membalik warna peta terang, jadi label buram. | Ganti ke **OpenFreeMap + MapLibre GL JS**: peta vektor tajam, label jelas, ada versi gelap asli, zoom mulus. Gratis, tanpa API key, cocok untuk GitHub Pages. Konsekuensi: Leaflet diganti MapLibre, jadi cukup banyak kode peta yang berubah (garis jalur, titik halte, popup, animasi, `fitBounds`). Google Maps API ditolak karena wajib API key + kartu kredit dan key terlihat di web statis. | `index.html`, `vendor/`, `js/app.js` bagian peta, `css/style.css` (`--tiles`) |

## Teknis

| ID | Prio | Masalah | Usulan | Lokasi |
| --- | --- | --- | --- | --- |
| K1 ✓ | P2 | README bilang server lokal mengaktifkan mode offline, padahal service worker hanya didaftarkan di `https:`. | Izinkan juga `location.hostname === 'localhost'`, atau perbaiki kalimat README. | `js/app.js:370`, `README.md` |
| K2 ✓ | P2 | Service worker cache-first: setelah deploy, pengguna tetap melihat versi lama bila `CACHE` lupa dinaikkan. | Naikkan `CACHE` di `sw.js` setiap rilis, atau ganti ke network-first untuk HTML/JS. | `sw.js` |
| K3 ✓ | P3 | Ikon PWA hanya SVG; Android/iOS butuh PNG. | Tambah `icon-192.png`, `icon-512.png` di manifest dan `<link rel="apple-touch-icon">`. | `manifest.webmanifest`, `index.html` |

## Sudah dikerjakan (1 Desember 2026)

Item bertanda ✓ di tabel sudah selesai. Tambahan di luar daftar:

- Warna animasi halte yang diperiksa diganti ke ungu (`--search`). Sebelumnya oranye `#e56a00`, sama persis dengan warna Jalur 3A, sehingga animasi A* tidak terbaca di jalur itu.
- Panel bawah di HP bisa diseret ke atas/bawah (dan diketuk/keyboard ↑↓), bukan hanya diketuk.
- Contoh pertanyaan menjadi kartu di layar sambutan dan hilang setelah pertanyaan pertama, jadi tidak lagi menutupi jawaban.
- Tombol peta "lokasi saya" membuka popup halte terdekat beserta bus berikutnya.
- Form halte: pratinjau asal–tujuan, tombol tukar, jam berangkat otomatis = jam sekarang, sakelar "Tanpa transit"/"Kursi roda" dengan area sentuh 44 px.
- Tantang AI: dihapus dari aplikasi atas masukan kelompok (hasil terasa berubah-ubah saat dicoba). Fungsi `judge` dan `randomMission` masih ada di `js/engine.js` untuk eksperimen E3.
- Tabel perbandingan di Cara AI berpikir: kolom Waktu dan Hitung dihapus atas masukan kelompok; tersisa Diperiksa dan Naik.
- Cara AI berpikir: grafik batang jumlah halte yang diperiksa A*/UCS/BFS dan keterangan warna di peta.
- Pilihan tema (otomatis/terang/gelap) di dialog Tentang; pintasan `/` untuk mengetik, `Esc` menutup form halte.
- Saat dibuka lewat `file://`, aplikasi memberi tahu cara menjalankan server lokal (server tile OSM menolak halaman tanpa referer; CARTO kini butuh API key, jadi tidak bisa dipakai sebagai cadangan).

## Sudah dikerjakan (1 Desember 2026, tahap 2)

- **F2: 13 jalur** (1A, 1B, 2A, 2B, 3A, 3B, 4A, 4B, 5B, 8, 10, 11, 15; 359 halte). `fetch_osm.py --tambah` menambah jalur tanpa mengubah yang lama. Warna jalur pucat (mis. 4B) memakai teks gelap supaya terbaca. Legenda di bilah atas diganti tombol **Jalur** berisi daftar jalur dengan centang.
- **F3: garis jalur mengikuti jalan.** `tools/fetch_shapes.py` membangun graf jalan dari way relation OSM (arah sesuai tag oneway, bus dikecualikan), lalu mencari jalur terpendek antar-halte berurutan (Dijkstra). Hasilnya `shape` dan `cut` per jalur di `data.json`; `app.js` memotong garis antara halte naik dan turun.
- **Temuan penting saat F3:** urutan halte dari `fetch_osm.py` (jarak garis lurus) zig-zag di pasangan jalan satu arah. Contoh 1A di Malioboro: halte di Jl. Malioboro dan Jl. Mataram berselang-seling, jadi waktu tempuh di mesin juga keliru. `fetch_shapes.py --urutkan` menyusun ulang urutan dengan jarak jalan berarah (cheapest insertion + or-opt). Panjang putaran 3A turun dari 59,9 ke 45,7 km; 1B dari 98,6 ke 48,2 km. Urutan 1A, 2A, 3A ikut berubah, jadi angka eksperimen berubah (lihat README); sifatnya tetap: A* = UCS 300/300, brute force 0 yang lebih cepat.
- **F4: "harus sampai jam X"**: `parseQuestion` mengenali "harus sampai/tiba (sebelum) jam X" dan "sebelum jam X"; `ask` mencari jam berangkat paling lambat dengan binary search atas A*. Form halte punya pilihan *Berangkat / Tiba sebelum*.
- **T4: alasan kontrafaktual**: `ask` menghitung (a) rute terbaik tanpa jalur yang paling lama dinaiki, (b) jam tiba bila tertinggal bus pertama. `explain` menyebut selisih menitnya; alternatif "naik jalur X dulu" yang rutenya sama tidak diulang lagi (maksimal 3). Kartu jawaban juga menampilkan komposisi waktu (di bus / menunggu / jalan kaki). Hasil kontrafaktual hanya tampil sebagai alasan di kartu jawaban; panel "Bagaimana kalau…" di tab *Cara AI berpikir* dihapus atas masukan kelompok karena isinya sama.
- **T8: MapLibre GL JS 4.7.1 + OpenFreeMap** (positron untuk terang, dark untuk gelap). Peta latar sekarang **tetap tampil walau dibuka lewat `file://`** (tile vektor memakai CORS, tidak bergantung referer). Leaflet dihapus dari `vendor/`. Hasil rute membuat jalur lain dan halte lain memudar supaya rute menonjol; label nama halte muncul saat zoom dekat.
- **K3: ikon PNG** `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (zona aman untuk Android), `apple-touch-icon.png` (iOS).
- **F7 (LLM) sengaja tidak dikerjakan:** butuh server proxy berbayar dan API key, sedangkan aplikasi ini web statis di GitHub Pages. Penjelasan template + kontrafaktual tetap 100% grounded pada hasil search, dan itu lebih mudah dipertanggungjawabkan saat presentasi.

## Kebiasaan saat mengembangkan

- Jalankan dengan `python -m http.server 8000` untuk menguji GPS dan service worker (keduanya diblokir di `file://`). Peta dan pencarian rute sudah jalan di `file://`.
- Setiap mengubah file yang di-cache (`index.html`, `css/`, `js/`, `vendor/`), naikkan `CACHE` di `sw.js`.
- Setelah mengubah `js/engine.js`, jalankan ulang `node tools/experiments.js` dan pastikan E1 tetap 300/300 dan E2 tetap 0.
- Setelah menambah jalur: `python tools/fetch_shapes.py --urutkan`, `python tools/build_data.py`, lalu cek di peta (tombol *Jalur*, sisakan satu jalur).
