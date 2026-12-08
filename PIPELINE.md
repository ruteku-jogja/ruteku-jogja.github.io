# Pipeline RuteKu: dari input sampai output

> Versi lengkap dengan diagram arsitektur dan flowchart ada di [DOKUMENTASI.md](DOKUMENTASI.md).

Catatan ini menjelaskan cara kerja RuteKu tahap demi tahap, sebagai bahan slide presentasi. Kodenya ada di `js/engine.js` (otak AI) dan `js/app.js` (tampilan).

Alur singkat:

**Input → Pahami → Menalar → Cari rute → Jelaskan → Output**

Ini mengikuti pola agen AI: *perceive* (input dan pahami), *think* (menalar, cari rute, jelaskan), lalu *act* (output). Semua proses berjalan di browser, tanpa server.

---

## 0. Data dan model (disiapkan sebelum aplikasi dipakai)

- **Sumber data:** OpenStreetMap, diambil dengan skrip di folder `tools/` lalu disimpan di `js/data.js`.
- **Isi data:**
  - 359 halte, lengkap dengan koordinat.
  - 13 jalur Trans Jogja, masing-masing dengan urutan halte, interval bus, dan jam operasi 05.30–20.30.
- **Bentuk graf:**
  - **Simpul (state):** berdiri di halte (`S:halte`) atau sedang di dalam bus (`B:jalur:posisi`).
  - **Aksi:** naik bus, lanjut ke halte berikutnya, turun, atau jalan kaki ke halte lain yang berjarak ≤ 250 m.
- **Waktu tempuh:**
  - Di dalam bus: (jarak garis lurus × 1,3) ÷ 20 km/jam, ditambah 0,5 menit berhenti di tiap halte.
  - Waktu tunggu: dihitung dari interval dan jam operasi jalur.

## 1. Input

Pengguna bisa memberi input dengan dua cara:

- **Chat bebas**, misalnya: *"dari UGM ke Malioboro jam 7 pagi tanpa transit"*.
- **Form Pilih halte:** pilih halte asal, halte tujuan, lalu jam berangkat atau batas tiba ("Tiba sebelum").

## 2. Pahami (memproses bahasa)

Fungsinya `parseQuestion` dan `matchPlace`. Dari kalimat pengguna, yang diambil adalah:

| Yang diambil | Cara |
|---|---|
| Asal dan tujuan | Pola "dari … ke …". Nama tempat dicocokkan ke halte: lewat alias dulu (mis. "UGM" ke halte terdekat), kalau tidak ada lewat kemiripan nama (jarak Levenshtein, skor ≥ 0,55) |
| Jam berangkat | "jam 7 pagi", "pukul 16.30", "sekarang", atau kata pagi/siang/sore/malam |
| Batas tiba | "harus sampai jam 8", "sebelum pukul 9" |
| Preferensi | "tanpa transit", "kursi roda" |

Hasilnya berupa **fakta awal**, misalnya `jam_berangkat(420)`, `halte_terdekat(asal, …)`, dan `preferensi(tanpa_transit)`.

## 3. Menalar (basis pengetahuan dan forward chaining)

Aturan diterapkan berulang pada fakta awal sampai tidak ada fakta baru lagi (forward chaining).

| Aturan | Jika | Maka |
|---|---|---|
| R1 | Jam berangkat di luar jam operasional jalur | Jalur itu tidak dipakai |
| R2 | Satu halte dilewati dua jalur berbeda | Transit mungkin di halte itu |
| R3 | Pengguna kursi roda dan halte tidak ramah difabel | Halte itu dihindari |
| R4 | Pengguna minta tanpa transit | Penalti tiap naik bus (β) naik dari 5 ke 30 menit |
| R5 | Tempat asal/tujuan dikenali | Tempat dipetakan ke halte terdekat |

Fakta hasil penalaran menjadi **batasan pencarian**: jalur yang diblokir, halte yang dihindari, dan nilai β.

## 4. Cari rute (algoritma pencarian)

- **Biaya yang diminimalkan:** menit perjalanan (tunggu + di bus + jalan kaki) + β × jumlah naik bus.
- **Tiga algoritma dijalankan, lalu dibandingkan:**
  - **A\*** (algoritma utama): memakai heuristik jarak garis lurus ke tujuan ÷ kecepatan bus. Heuristik ini tidak pernah melebihi waktu sebenarnya (admissible), jadi hasil A\* tetap optimal.
  - **UCS:** pencarian tanpa heuristik. Dipakai sebagai pembanding untuk membuktikan rute A\* optimal (biaya keduanya harus sama).
  - **BFS:** mencari rute dengan **paling sedikit naik bus**, bukan yang tercepat.
- **Mode "harus sampai jam X":** A\* dijalankan berulang dengan *binary search* untuk menemukan jam berangkat paling lambat yang masih tiba tepat waktu.

Contoh hasil dari aplikasi (Abadi Hotel Jogja → Ambarrukmo Plaza 1, berangkat 14.15):

| Algoritma | Halte diperiksa | Waktu |
|---|---|---|
| A\* | 146 | 49 menit |
| UCS | 253 | 49 menit |
| BFS | 214 | 71 menit |

Waktu A\* sama dengan UCS, jadi rute A\* optimal. A\* memeriksa 42% lebih sedikit halte.

## 5. Jelaskan (explainable AI, kontrafaktual)

Setelah rute terbaik ditemukan, A\* **dijalankan ulang dengan satu kondisi diubah**. Selisih hasilnya menjadi alasan di kartu jawaban, jadi alasannya berdasar angka, bukan karangan.

- **Tanpa jalur utama:** jalur yang paling lama dinaiki diblokir. Contoh: "Tanpa Jalur 1A: 78 menit lewat Jalur 1B + Jalur 5B."
- **Tertinggal bus:** berangkat sesaat setelah bus pertama lewat. Contoh: "Tertinggal bus Jalur 3B pukul 14.26: tiba ±15.15."
- **Perbandingan BFS:** kalau ada rute dengan lebih sedikit naik bus tapi lebih lama, rute itu disebutkan beserta selisih waktunya.

## 6. Output

- **Kartu jawaban:** perkiraan waktu dan jumlah transit, langkah naik/turun bus beserta jamnya, dan alasan pemilihan rute.
- **Peta (MapLibre):** rute digambar dengan warna tiap jalur, plus halte naik dan turun.
- **Tab "Cara AI berpikir":**
  - Yang dipahami AI dari input.
  - Aturan yang aktif.
  - Perbandingan A\*/UCS/BFS beserta animasi pencariannya.
- **Tab "Tantang AI":** pengguna menyusun rute sendiri, lalu dinilai dengan membandingkannya dengan rute A\*.

Aplikasi: https://ruteku-jogja.github.io/
