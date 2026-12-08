# Dokumentasi Teknis RuteKu

RuteKu adalah asisten rute Trans Jogja berbasis AI yang berjalan sepenuhnya di browser. Pengguna bertanya dengan kalimat biasa atau memilih halte. Aplikasi lalu memahami pertanyaan, menalar dengan aturan, mencari rute tercepat dengan A\*, dan menjelaskan alasan pemilihan rutenya.

- Aplikasi: https://ruteku-jogja.github.io/
- Kode sumber: https://github.com/ruteku-jogja/ruteku-jogja.github.io

> Semua diagram di dokumen ini ditulis dengan Mermaid dan tampil sebagai gambar saat dibuka di GitHub. Untuk dipakai di PPT, buka dokumen ini di GitHub lalu screenshot diagramnya. Cara lain: salin kode diagram ke https://mermaid.live lalu unduh sebagai PNG atau SVG.

## Daftar isi

1. [Simbol flowchart yang dipakai](#1-simbol-flowchart-yang-dipakai)
2. [Arsitektur sistem](#2-arsitektur-sistem)
3. [Alur penyiapan data](#3-alur-penyiapan-data)
4. [Interaksi antarkomponen (sequence diagram)](#4-interaksi-antarkomponen-sequence-diagram)
5. [Flowchart utama: dari input sampai output](#5-flowchart-utama-dari-input-sampai-output)
6. [Flowchart subproses](#6-flowchart-subproses)
7. [Penjelasan tiap tahap](#7-penjelasan-tiap-tahap)
8. [Pengujian dan hasil eksperimen](#8-pengujian-dan-hasil-eksperimen)

---

## 1. Simbol flowchart yang dipakai

Flowchart di dokumen ini mengikuti simbol standar flowchart (ANSI / ISO 5807).

| Simbol | Bentuk | Arti | Penulisan di Mermaid |
|---|---|---|---|
| Terminator | Oval / kapsul | Titik mulai dan selesai. Setiap flowchart punya tepat satu Mulai | `([Mulai])` |
| Proses | Persegi panjang | Satu langkah pengolahan | `[Proses]` |
| Keputusan | Belah ketupat | Pertanyaan ya/tidak, setiap cabangnya diberi label **Ya** / **Tidak** | `{Pertanyaan?}` |
| Input / Output | Jajar genjang | Data masuk dari pengguna atau hasil yang ditampilkan | `[/Input/]` |
| Subproses (predefined process) | Persegi dengan garis ganda di sisi | Proses yang dirinci di flowchart lain | `[[Subproses]]` |
| Penyimpanan data | Silinder | File atau data tersimpan | `[(Data)]` |
| Garis alur | Panah | Arah alur, dibaca dari atas ke bawah | `-->` |

Aturan yang dipakai:
- Alur dibaca dari atas ke bawah.
- Setiap keputusan punya dua cabang berlabel.
- Garis alur tidak saling berpotongan bila memungkinkan.
- Proses yang panjang dipecah menjadi subproses dengan flowchart sendiri (bagian 6).

---

## 2. Arsitektur sistem

RuteKu memakai **arsitektur client-side berlapis**. Tidak ada server aplikasi atau database: semua file statis dikirim oleh GitHub Pages, lalu seluruh proses AI berjalan di browser pengguna.

```mermaid
flowchart TB
    U(["Pengguna"])

    subgraph BROWSER["Browser pengguna"]
        direction TB
        subgraph PRES["Lapisan Presentasi"]
            HTML["index.html + css/style.css<br/>struktur dan tampilan"]
            APP["js/app.js<br/>pengendali UI: chat, form Pilih halte,<br/>kartu jawaban, tab Cara AI berpikir, Tantang AI"]
            MAP["MapLibre GL<br/>vendor/maplibre-gl.js<br/>menggambar peta dan rute"]
        end
        subgraph LOGIC["Lapisan Logika AI: js/engine.js"]
            NLP["Pemahaman bahasa<br/>parseQuestion, matchPlace"]
            KB["Basis pengetahuan<br/>aturan R1–R5, forwardChain"]
            SRCH["Pencarian rute<br/>A*, UCS, BFS"]
            EXP["Penjelas<br/>explain + kontrafaktual"]
            JDG["Penilai Tantang AI<br/>judge, evaluatePlan"]
        end
        subgraph DATA["Lapisan Data"]
            DJS[("js/data.js<br/>359 halte, 13 jalur")]
            SW["Service worker sw.js<br/>cache untuk offline"]
        end
    end

    subgraph EXT["Layanan eksternal"]
        GH["GitHub Pages<br/>hosting file statis"]
        OFM["OpenFreeMap<br/>tile peta latar"]
        GF["Google Fonts"]
    end

    U <--> HTML
    HTML --- APP
    APP --> MAP
    APP --> NLP
    NLP --> KB
    KB --> SRCH
    SRCH --> EXP
    APP --> JDG
    JDG --> SRCH
    EXP --> APP
    DJS --> LOGIC
    DJS --> APP
    GH -- "mengirim file aplikasi" --> SW
    SW --> APP
    OFM -- "tile peta" --> MAP
    GF -- "huruf" --> HTML
```

### Komponen

| Lapisan | Komponen | Tanggung jawab |
|---|---|---|
| Presentasi | `index.html`, `css/style.css` | Struktur halaman, tema gelap/terang, tata letak desktop dan ponsel |
| Presentasi | `js/app.js` | Menerima input, memanggil mesin AI, menampilkan jawaban, peta, animasi pencarian, dan mode Tantang AI |
| Presentasi | MapLibre GL (`vendor/`) | Menggambar peta, garis jalur, dan halte |
| Logika AI | `js/engine.js` | Model graf, pemahaman bahasa, forward chaining, A\*/UCS/BFS, penjelasan, penilaian. Tidak bergantung pada tampilan, jadi bisa dipakai juga oleh `tools/experiments.js` di Node.js |
| Data | `js/data.js` | Data halte dan jalur hasil olahan OpenStreetMap |
| Data | `sw.js`, `manifest.webmanifest` | Progressive Web App: bisa dipasang di ponsel dan tetap terbuka saat sinyal lemah (network-first) |
| Eksternal | GitHub Pages | Hosting statis di `ruteku-jogja.github.io` |
| Eksternal | OpenFreeMap | Tile peta latar (butuh internet) |

Pemisahan `app.js` (tampilan) dan `engine.js` (logika) mengikuti prinsip *separation of concerns*. Logika AI bisa diuji tanpa tampilan, dan tampilan bisa diubah tanpa menyentuh algoritma.

---

## 3. Alur penyiapan data

Data disiapkan sekali oleh pengembang, bukan setiap kali aplikasi dibuka.

```mermaid
flowchart TB
    S(["Mulai"])
    OSM[/"OpenStreetMap API<br/>relation tiap jalur Trans Jogja"/]
    F1["tools/fetch_osm.py<br/>ambil halte, rapikan urutan halte<br/>dengan local search"]
    F2["tools/fetch_shapes.py<br/>ambil geometri jalan<br/>agar garis rute mengikuti jalan"]
    DJ[("data/data.json")]
    B["tools/build_data.py<br/>ubah JSON menjadi skrip"]
    DJS[("js/data.js")]
    X["tools/experiments.js<br/>uji A*, UCS, BFS, brute force"]
    R[("results/*.csv")]
    P["tools/plot_results.py<br/>buat grafik"]
    FG[/"figures/*.png"/]
    E(["Selesai"])

    S --> OSM --> F1 --> F2 --> DJ --> B --> DJS --> X --> R --> P --> FG --> E
```

---

## 4. Interaksi antarkomponen (sequence diagram)

Urutan pemanggilan saat pengguna mengirim satu pertanyaan lewat chat:

```mermaid
sequenceDiagram
    actor P as Pengguna
    participant A as app.js (UI)
    participant E as engine.js (AI)
    participant M as MapLibre (peta)

    P->>A: Ketik: dari UGM ke Malioboro jam 7 pagi
    A->>E: parseQuestion(teks)
    E-->>A: asal, tujuan, jam, preferensi
    A->>E: ask(permintaan)
    Note over E: prepare: fakta awal + forward chaining R1–R5
    Note over E: search A*, UCS, BFS
    Note over E: kontrafaktual: A* ulang tanpa jalur utama dan saat tertinggal bus
    E-->>A: hasil pencarian
    A->>E: explain(hasil)
    E-->>A: judul, langkah, alasan
    A->>P: Kartu jawaban + tab Cara AI berpikir
    A->>M: Gambar rute dan animasi halte yang diperiksa
    M-->>P: Rute tampil di peta
```

---

## 5. Flowchart utama: dari input sampai output

```mermaid
flowchart TB
    S(["Mulai"])
    IN[/"Pengguna memberi input"/]
    D0{"Lewat form<br/>Pilih halte?"}

    F1[/"Halte asal, halte tujuan,<br/>jam berangkat atau batas tiba"/]
    P1[["Pahami pertanyaan<br/>(6.1)"]]
    D1{"Asal dan tujuan<br/>tertangkap?"}
    O1[/"Tampilkan contoh pola kalimat<br/>dan tombol Pilih halte"/]
    D2{"Kedua halte<br/>cocok?"}
    O2[/"Tanya: Mungkin maksudnya ...?"/]
    D3{"Pengguna<br/>setuju?"}

    D4{"Jam berangkat atau<br/>batas tiba disebut?"}
    P2["Pakai jam sekarang<br/>atau 07.00 bila di luar<br/>jam operasional"]
    D5{"Asal sama<br/>dengan tujuan?"}
    O3[/"Tampilkan: asal dan tujuan sama"/]

    P3[["Menalar dengan forward chaining<br/>(6.2)"]]
    D6{"Hanya batas tiba<br/>yang disebut?"}
    P4[["Cari jam berangkat paling lambat<br/>dengan binary search (6.4)"]]
    P5[["Cari rute: A* (6.3),<br/>UCS dan BFS sebagai pembanding"]]
    D7{"Rute<br/>ditemukan?"}
    O4[/"Tampilkan alasan tidak ada rute,<br/>mis. di luar jam operasional R1"/]
    P6[["Buat penjelasan kontrafaktual<br/>(6.5)"]]
    O5[/"Tampilkan kartu jawaban, rute di peta,<br/>dan tab Cara AI berpikir"/]
    E(["Selesai"])

    S --> IN --> D0
    D0 -- "Ya" --> F1 --> D4
    D0 -- "Tidak, lewat chat" --> P1 --> D1
    D1 -- "Tidak" --> O1 --> E
    D1 -- "Ya" --> D2
    D2 -- "Ya" --> D4
    D2 -- "Tidak" --> O2 --> D3
    D3 -- "Ya" --> D4
    D3 -- "Tidak" --> F1
    D4 -- "Tidak" --> P2 --> D5
    D4 -- "Ya" --> D5
    D5 -- "Ya" --> O3 --> E
    D5 -- "Tidak" --> P3 --> D6
    D6 -- "Ya" --> P4 --> P5
    D6 -- "Tidak" --> P5
    P5 --> D7
    D7 -- "Tidak" --> O4 --> E
    D7 -- "Ya" --> P6 --> O5 --> E
```

---

## 6. Flowchart subproses

### 6.1 Pahami pertanyaan (`parseQuestion`, `matchPlace`)

```mermaid
flowchart TB
    S(["Mulai"])
    IN[/"Kalimat pengguna"/]
    N["Normalisasi teks:<br/>huruf kecil, buang tanda baca"]
    BT["Cari frasa batas tiba,<br/>mis. harus sampai jam 8"]
    JM["Cari jam berangkat,<br/>mis. jam 7 pagi, sekarang"]
    PF["Cari preferensi:<br/>tanpa transit, kursi roda"]
    AT["Ambil teks asal dan tujuan<br/>dari pola dari ... ke ..."]
    D1{"Teks tempat ada<br/>di daftar alias?"}
    AL["Pakai halte dari alias"]
    FZ["Hitung kemiripan nama<br/>dengan semua halte<br/>(jarak Levenshtein)"]
    D2{"Skor tertinggi<br/>≥ 0,55?"}
    OK["Halte ditemukan"]
    TB["Halte belum pasti,<br/>simpan tebakan terbaik"]
    OUT[/"Asal, tujuan, jam,<br/>batas tiba, preferensi"/]
    E(["Selesai"])

    S --> IN --> N --> BT --> JM --> PF --> AT --> D1
    D1 -- "Ya" --> AL --> OUT
    D1 -- "Tidak" --> FZ --> D2
    D2 -- "Ya" --> OK --> OUT
    D2 -- "Tidak" --> TB --> OUT
    OUT --> E
```

Pencocokan dilakukan untuk asal dan tujuan secara terpisah.

### 6.2 Menalar dengan forward chaining (`forwardChain`)

```mermaid
flowchart TB
    S(["Mulai"])
    IN[/"Fakta awal: jam berangkat,<br/>halte asal dan tujuan, preferensi"/]
    P0["ada_fakta_baru = Ya"]
    D1{"ada_fakta_baru?"}
    P1["ada_fakta_baru = Tidak"]
    P2["Ambil aturan berikutnya<br/>dari R1 sampai R5"]
    D2{"Syarat aturan<br/>terpenuhi?"}
    D3{"Fakta hasilnya<br/>sudah ada?"}
    P3["Tambahkan fakta baru,<br/>catat jejak aturannya,<br/>ada_fakta_baru = Ya"]
    D4{"Masih ada<br/>aturan lain?"}
    P4["Turunkan batasan pencarian:<br/>jalur diblokir, halte dihindari, nilai β"]
    OUT[/"Batasan pencarian +<br/>jejak aturan untuk penjelasan"/]
    E(["Selesai"])

    S --> IN --> P0 --> D1
    D1 -- "Ya" --> P1 --> P2 --> D2
    D2 -- "Ya" --> D3
    D2 -- "Tidak" --> D4
    D3 -- "Tidak" --> P3 --> D4
    D3 -- "Ya" --> D4
    D4 -- "Ya" --> P2
    D4 -- "Tidak" --> D1
    D1 -- "Tidak" --> P4 --> OUT --> E
```

### 6.3 Pencarian rute dengan A\* (`search`)

UCS memakai flowchart yang sama dengan h(n) = 0.

```mermaid
flowchart TB
    S(["Mulai"])
    IN[/"Halte asal, halte tujuan,<br/>jam berangkat, batasan pencarian"/]
    P0["Masukkan state awal ke antrean prioritas<br/>dengan f = g + h, g = 0"]
    D1{"Antrean<br/>kosong?"}
    O1[/"Rute tidak ditemukan"/]
    P1["Ambil state dengan f terkecil"]
    D2{"Sudah pernah<br/>diperiksa?"}
    P2["Tandai sudah diperiksa"]
    D3{"State = berdiri<br/>di halte tujuan?"}
    P3["Telusuri balik jejak state<br/>menjadi langkah perjalanan"]
    O2[/"Rute + biaya + jumlah halte diperiksa"/]
    P4["Bangkitkan aksi berikutnya:<br/>naik bus, lanjut ke halte berikut,<br/>turun, atau jalan kaki"]
    P5["Untuk tiap state tetangga:<br/>g baru = g + waktu + β bila naik bus"]
    D4{"g baru lebih kecil<br/>dari g tercatat?"}
    P6["Simpan g baru, catat asal state,<br/>masukkan ke antrean dengan f = g + h"]
    E(["Selesai"])

    S --> IN --> P0 --> D1
    D1 -- "Ya" --> O1 --> E
    D1 -- "Tidak" --> P1 --> D2
    D2 -- "Ya" --> D1
    D2 -- "Tidak" --> P2 --> D3
    D3 -- "Ya" --> P3 --> O2 --> E
    D3 -- "Tidak" --> P4 --> P5 --> D4
    D4 -- "Ya" --> P6 --> D1
    D4 -- "Tidak" --> D1
```

Keterangan:
- **g(n)**: biaya sejauh ini, yaitu menit perjalanan ditambah β untuk setiap kali naik bus.
- **h(n)**: jarak garis lurus ke tujuan dibagi kecepatan bus. Nilai ini tidak pernah melebihi waktu sebenarnya (admissible), jadi A\* dijamin menemukan rute optimal.

### 6.4 Mode "harus sampai jam X" (`latestDeparture`)

```mermaid
flowchart TB
    S(["Mulai"])
    IN[/"Batas tiba D"/]
    P0["lo = D − 4 jam, hi = D"]
    D1{"Berangkat jam lo<br/>tiba ≤ D?"}
    O1[/"Tidak mungkin tepat waktu:<br/>tampilkan rute paling awal"/]
    D2{"hi − lo > 1 menit?"}
    P1["mid = tengah lo dan hi,<br/>jalankan A* berangkat jam mid"]
    D3{"Tiba ≤ D?"}
    P2["lo = mid"]
    P3["hi = mid"]
    O2[/"Jam berangkat paling lambat = lo"/]
    E(["Selesai"])

    S --> IN --> P0 --> D1
    D1 -- "Tidak" --> O1 --> E
    D1 -- "Ya" --> D2
    D2 -- "Ya" --> P1 --> D3
    D3 -- "Ya" --> P2 --> D2
    D3 -- "Tidak" --> P3 --> D2
    D2 -- "Tidak" --> O2 --> E
```

Binary search bisa dipakai karena berangkat lebih lambat tidak pernah membuat tiba lebih awal.

### 6.5 Penjelasan kontrafaktual (`ask`, `explain`)

```mermaid
flowchart TB
    S(["Mulai"])
    IN[/"Rute terbaik hasil A*"/]
    P1["Pilih jalur yang paling lama dinaiki"]
    P2["Jalankan A* lagi<br/>dengan jalur itu diblokir"]
    D1{"Ada rute lain?"}
    A1["Alasan: tanpa jalur ini,<br/>butuh X menit lebih lama"]
    A2["Alasan: jalur ini kunci rute,<br/>tanpanya tidak ada rute"]
    P3["Jalankan A* lagi dengan<br/>berangkat sesaat setelah<br/>bus pertama lewat"]
    D2{"Terlambat ≥ 2 menit?"}
    A3["Alasan: kalau tertinggal bus,<br/>tiba jam sekian"]
    D3{"BFS punya rute dengan<br/>lebih sedikit naik bus?"}
    A4["Alasan: ada rute lebih sedikit<br/>naik bus tapi lebih lama"]
    OUT[/"Judul, langkah perjalanan,<br/>daftar alasan"/]
    E(["Selesai"])

    S --> IN --> P1 --> P2 --> D1
    D1 -- "Ya" --> A1 --> P3
    D1 -- "Tidak" --> A2 --> P3
    P3 --> D2
    D2 -- "Ya" --> A3 --> D3
    D2 -- "Tidak" --> D3
    D3 -- "Ya" --> A4 --> OUT
    D3 -- "Tidak" --> OUT
    OUT --> E
```

### 6.6 Mode Tantang AI (`judge`)

```mermaid
flowchart TB
    S(["Mulai"])
    P0["Buat misi acak:<br/>asal, tujuan, jam berangkat"]
    IN[/"Pengguna memilih jalur<br/>dan halte turun, langkah demi langkah"/]
    D0{"Pengguna menekan<br/>Nilai rute?"}
    P1["Hitung waktu rute pengguna<br/>dan rute A*"]
    D1{"Rute pengguna<br/>valid dan sampai tujuan?"}
    O1[/"Tampilkan kesalahan,<br/>mis. bus belum beroperasi R1"/]
    D2{"Sama cepat<br/>dengan A*?"}
    O2[/"Skor 100: Sempurna"/]
    O3[/"Skor = waktu A* ÷ waktu pengguna × 100,<br/>tunjukkan langkah yang berbeda"/]
    E(["Selesai"])

    S --> P0 --> IN --> D0
    D0 -- "Tidak" --> IN
    D0 -- "Ya" --> P1 --> D1
    D1 -- "Tidak" --> O1 --> E
    D1 -- "Ya" --> D2
    D2 -- "Ya" --> O2 --> E
    D2 -- "Tidak" --> O3 --> E
```

---

## 7. Penjelasan tiap tahap

### 7.1 Data dan model graf

- **Data:** 359 halte dan 13 jalur Trans Jogja dari OpenStreetMap. Setiap jalur punya urutan halte, interval bus, dan jam operasi 05.30–20.30.
- **State:**
  - `S:halte`: berdiri di halte.
  - `B:jalur:posisi`: sedang di dalam bus.
- **Aksi:** naik bus (menunggu sesuai jadwal), lanjut ke halte berikutnya, turun, dan jalan kaki ke halte lain yang berjarak ≤ 250 m.
- **Waktu tempuh di bus:** (jarak garis lurus × 1,3) ÷ 20 km/jam, ditambah 0,5 menit berhenti di tiap halte.
- **Waktu tunggu:** dihitung dari interval dan jam buka jalur.

### 7.2 Input dan pemahaman

| Yang diambil | Contoh kalimat | Cara |
|---|---|---|
| Asal dan tujuan | "dari UGM ke Malioboro" | Pola "dari … ke …", lalu alias tempat atau kemiripan nama (Levenshtein, skor ≥ 0,55) |
| Jam berangkat | "jam 7 pagi", "sekarang" | Pola jam, atau kata pagi/siang/sore/malam |
| Batas tiba | "harus sampai jam 8" | Pola "sampai/tiba/sebelum jam …" |
| Preferensi | "tanpa transit", "kursi roda" | Pencocokan kata kunci |

### 7.3 Basis pengetahuan

| Aturan | Jika | Maka |
|---|---|---|
| R1 | Jam berangkat di luar jam operasional jalur | Jalur itu tidak dipakai |
| R2 | Satu halte dilewati dua jalur berbeda | Transit mungkin di halte itu |
| R3 | Pengguna kursi roda dan halte tidak ramah difabel | Halte itu dihindari |
| R4 | Pengguna minta tanpa transit | Penalti tiap naik bus (β) naik dari 5 ke 30 menit |
| R5 | Tempat asal/tujuan dikenali | Tempat dipetakan ke halte terdekat |

### 7.4 Pencarian

| Algoritma | Yang dicari | Peran di aplikasi |
|---|---|---|
| A\* | Biaya terkecil, dibantu heuristik | Algoritma utama untuk jawaban |
| UCS | Biaya terkecil, tanpa heuristik | Pembanding: biaya A\* harus sama dengan UCS, membuktikan rute A\* optimal |
| BFS | Paling sedikit naik bus | Pembanding: menunjukkan rute paling sedikit naik bus belum tentu tercepat |

Contoh dari aplikasi (Abadi Hotel Jogja → Ambarrukmo Plaza 1, berangkat 14.15):

| Algoritma | Halte diperiksa | Waktu |
|---|---|---|
| A\* | 146 | 49 menit |
| UCS | 253 | 49 menit |
| BFS | 214 | 71 menit |

### 7.5 Penjelasan

Alasan di kartu jawaban selalu berasal dari pencarian ulang (lihat 6.5), sehingga setiap kalimat punya angka di belakangnya. Contoh:
- "Tanpa Jalur 1A: 78 menit lewat Jalur 1B + Jalur 5B."
- "Tertinggal bus Jalur 3B pukul 14.26: tiba ±15.15."

### 7.6 Output

- **Kartu jawaban:** perkiraan waktu dan transit, garis waktu langkah perjalanan, dan alasan.
- **Peta:** rute dengan warna tiap jalur, halte naik dan turun, serta animasi halte yang diperiksa algoritma.
- **Tab Cara AI berpikir:** yang dipahami AI, aturan yang aktif, dan perbandingan A\*/UCS/BFS beserta animasi pencariannya.
- **Tab Tantang AI:** pengguna menyusun rute sendiri, lalu dinilai dibanding rute A\*.

---

## 8. Pengujian dan hasil eksperimen

Eksperimen dijalankan dengan `node tools/experiments.js`, memakai mesin yang sama dengan aplikasi. Hasil lengkap ada di `results/`.

| Eksperimen | Hasil |
|---|---|
| E1: A\* vs UCS vs BFS pada 300 pasangan asal–tujuan acak | Biaya A\* sama dengan UCS di **300 dari 300** pasangan. Rata-rata halte diperiksa: A\* 119,1; UCS 177,5; BFS 171,2. BFS lebih lambat dari A\* di 191 pasangan |
| E2: brute force semua rute dengan ≤ 2× naik bus | 1.308 rute dievaluasi, **tidak ada** yang lebih cepat dari A\* |
| E3: lima kasus penilaian Tantang AI | Mencakup rute lebih lambat, tidak valid, sama cepat, sama persis, dan di luar jam operasional |

![A* vs UCS](figures/01_astar_vs_ucs.png)

![BFS vs A*](figures/02_bfs_vs_astar.png)

![Brute force vs A*](figures/03_bruteforce_gap.png)
