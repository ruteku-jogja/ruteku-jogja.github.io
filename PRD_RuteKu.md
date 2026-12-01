# PRD — RuteKu: Chatbot Rute Trans Jogja yang Explainable

30 November 2026 · Omen
Mini Project Prinsip Kecerdasan Artifisial · Tenggat Jumat, 4 Desember 2026
Versi live (bisa diedit dan dikomentari): https://claude.ai/artifact/87bmM9VNWPXU1gFPWuJoWo

## Ringkasan

RuteKu adalah asisten rute Trans Jogja yang menjawab "naik jalur apa, dari halte mana, jam berapa", lalu menjelaskan **mengapa** rute itu yang dipilih. Ada dua mode: **Tanya** (chat biasa) dan **Tantang AI** (pemain menyusun rute sendiri, lalu AI membandingkannya dengan rute optimal dan menjelaskan bedanya).

**Prinsip lingkup:** satu masalah nyata, tiga teknik inti yang benar-benar dibutuhkan, dikerjakan dalam 4 hari (tenggat Jumat, 4 Desember 2026). Yang "canggih" ada di explainability dan visualisasinya, bukan di jumlah algoritma. Ini sejalan dengan contoh mini project dari dosen, yang masing-masing fokus pada satu atau dua teknik.

| Teknik inti | Materi | Perannya |
| --- | --- | --- |
| Search: A\*, UCS, BFS | P4–5 | Mencari rute; otak proyek |
| Aturan (knowledge base) | P6 | Jam operasional, transit, preferensi; jadi bahan penjelasan |
| LLM + RAG, grounded | P9 | Memahami pertanyaan bebas dan menyusun jawaban dari fakta hasil search (opsional, ada fallback offline) |

**Pernyataan masalah:** bagaimana agen cerdas mencari rute bus yang optimal terhadap waktu dan jumlah transit dari data jalur yang nyata, lalu menjelaskan keputusannya secara jujur dan bisa diperiksa?

## Tujuan dan ukuran keberhasilan

| ID | Tujuan | Ukuran keberhasilan | Prioritas |
| --- | --- | --- | --- |
| G1 | Rute optimal dari data nyata | Biaya A\* = biaya UCS di semua kueri uji (≥ 20 pasangan asal–tujuan) | Wajib |
| G2 | Pilihan yang bermakna | Menampilkan rute tercepat dan rute paling sedikit transit bila keduanya berbeda | Wajib |
| G3 | Penjelasan jujur | 100% jawaban hanya menyebut halte, jalur, dan jam yang ada di hasil search (dicek validator) | Wajib |
| G4 | Proses AI terlihat | Animasi node yang diekspansi A\* di peta; tabel A\* vs UCS vs BFS | Wajib |
| G5 | Mode Tantang AI | Pemain bisa menyusun rute, mendapat skor, dan penjelasan beda dengan rute AI | Bonus |

**Non-tujuan:** posisi bus real-time, seluruh 13 jalur (cukup 4–5 jalur), klasifikasi intent dengan ML, aplikasi mobile.

## Pengguna dan contoh interaksi

Pengguna utama adalah mahasiswa, pendatang, dan wisatawan yang belum hafal jalur Trans Jogja. Penilai (dosen) melihat bukti cara kerja AI lewat panel penjelasan dan tabel eksperimen.

**Mode Tanya** (angka di bawah ilustrasi; nilai asli dihitung dari data):

> **Pengguna:** dari GIK UGM mau ke Malioboro jam 7 pagi
>
> **RuteKu:** Naik **Jalur 3A** dari Halte GIK UGM, turun di Malioboro 1. Tanpa transit, perkiraan 25 menit.
>
> **Kenapa rute ini?** Alternatif lewat Jalur 4A lalu transit ke 2A di Kridosono hanya 2 menit lebih lama di jalan, tetapi menunggu bus kedua ± 10 menit. Jalur 3A menang karena tanpa transit.

Di peta, titik-titik halte menyala satu per satu mengikuti urutan A\* menjelajah, lalu rute final digambar tebal.

**Mode Tantang AI** (bonus):

1. Pemain mendapat misi, misalnya "Dari Terminal Giwangan ke Bandara Adisutjipto, berangkat 07.00".
2. Pemain menyusun rute seperti penumpang sungguhan: pilih halte naik dan jalur, lalu halte turun (atau halte transit dan jalur berikutnya). Tidak perlu mengklik setiap halte, karena bus yang mengantar; keputusan pemain adalah naik jalur yang mana dan turun di mana.
3. AI menunjukkan rute optimal dan skor pemain (selisih menit).
4. AI menjelaskan di mana keputusan pemain berbeda, misalnya "Kamu transit di Kridosono dan menunggu 14 menit; saya tetap di jalur 3A."

Kenapa tetap perlu "rute" padahal di halte tinggal menunggu? Karena satu halte bisa dilewati beberapa jalur dengan arah berbeda (Kridosono dilewati 1A, 2A, 3A, 4A), dan jalur Trans Jogja berbentuk putaran: salah naik berarti memutar jauh. Yang dicari AI adalah keputusan penumpang: naik jalur apa, di mana, dan turun atau transit di mana.

**Penilaian rute pemain.** Rute pemain dihitung ulang dengan fungsi biaya yang sama persis dengan AI (menit di bus + menit menunggu + β × transit), lalu masuk salah satu dari lima kasus:

| Kasus | Kapan terjadi | Respons AI |
| --- | --- | --- |
| Tidak valid | Jalur tidak berhenti di halte itu, transit di halte yang bukan titik temu, atau jalur sudah tutup | Sebut aturan yang dilanggar dan saran perbaikan, misalnya "Jalur 4A tidak berhenti di Malioboro (R2). Coba transit di Kridosono." Tanpa skor |
| Sama persis | Pemain menemukan rute optimal | "Sempurna! Rutemu sama dengan rute terbaik saya." Tampilkan juga berapa halte yang diperiksa A\* untuk memastikannya |
| Beda rute, waktu sama | Ada lebih dari satu rute optimal | "Rutemu berbeda tapi sama cepatnya. Ada dua rute terbaik; saya memilih yang transitnya lebih sedikit." Skor penuh |
| Lebih lambat | Kasus paling umum | Tunjukkan langkah pertama di mana pilihan pemain berbeda dan berapa menit hilang di situ |
| Lebih cepat dari AI | Seharusnya mustahil; berarti ada bug (heuristik tidak admissible atau transisi terlewat) | Jujur: "Rutemu 3 menit lebih cepat. Berarti ada yang salah dalam perhitungan saya; kasus ini dicatat." Kasus disimpan ke log |

**Skor:** skor = min(100, waktu_AI ÷ waktu_pemain × 100). Label: Sempurna (100), Hampir optimal (≥ 90), Lumayan (≥ 70), Coba lagi (< 70).

**Bukti optimalitas untuk presentasi:** jalankan ribuan rute acak sebagai "pemain"; biaya pemain tidak boleh pernah lebih kecil dari biaya A\*. Ini melengkapi bukti A\* = UCS.

**Batas data:** bila pemain merasa rutenya lebih cepat di dunia nyata (jalan pintas, bus sepi), AI menjawab apa adanya: "Menurut jadwal perkiraan, rutemu 52 menit. Kondisi lapangan bisa berbeda dari data saya."

## Desain agen (P1–2)

| Komponen | Isi |
| --- | --- |
| Performance | Total waktu (di bus + menunggu), jumlah transit, kejujuran penjelasan |
| Environment | Graf halte dan jalur Trans Jogja, interval bus, jam operasional |
| Actuators | Jawaban teks, rute di peta, tabel alternatif, skor tantangan |
| Sensors | Pesan chat atau klik halte (asal, tujuan, jam, preferensi) |

**Sifat lingkungan:** deterministik, sequential, discrete, single-agent, static selama perencanaan. Jadwal hanya perkiraan dari interval, jadi agen menyebutnya "perkiraan".

**Jenis agen:** *utility-based*, dengan U = −(total menit + β × jumlah transit). β naik bila pengguna bilang "tidak mau transit".

## Arsitektur dan pemetaan materi

Tiga tahap; tiap tahap meninggalkan jejak untuk penjelasan.

```
1. Memahami pertanyaan
   [Masukan pengguna]      -> [Cocokkan nama halte]       -> [Ekstraksi slot]
    chat / klik halte          alias tempat + fuzzy match     asal, tujuan, jam, preferensi
    Mode Tanya / Tantang AI    data halte dari OSM            regex; LLM opsional (P9)
                                                                   |
2. Menalar dan mencari rute                                        v
   [Knowledge base]        -> [Search rute]               -> [Pilih rute terbaik]
    aturan R1–R5,              A*, UCS, BFS                    menit + β × transit
    forward chaining (P6)      (P4–5)                          agen utility-based (P1–2)
                                                                   |
3. Menjelaskan dengan jujur                                        v
   [Susun penjelasan]      -> [Validator]                 -> [Jawaban + peta]
    template; LLM + RAG        cek halte, jalur, jam           animasi A*, alternatif, skor
    opsional (P9)              gagal -> template offline       UI Streamlit
```

Masukan dipahami dulu, lalu dinalar dan dicari rutenya, baru dijelaskan. Keluaran setiap tahap menjadi masukan tahap berikutnya sekaligus bahan penjelasan.

| Materi | Dipakai? | Modul |
| --- | --- | --- |
| P1–2 Agen | Ya | `agent.py`: alur perceive → think → act, pemilihan rute |
| P4–5 Search | Ya, inti | `search.py`: A\*, UCS, BFS |
| P6 Representasi pengetahuan | Ya, inti | `knowledge.py`: aturan R1–R5, frame halte |
| P9 LLM | Ya, opsional saat demo | `llm_interface.py`, `rag.py`: parser + jawaban grounded |
| P3 ML, P8 DL | Tidak dipakai | Disebut di slide sebagai pengembangan lanjutan (misalnya prediksi keterlambatan) |

## Data

Data halte dan jalur diambil otomatis dari **OpenStreetMap (OSM)**, tidak diketik manual. Jalur Trans Jogja di OSM dipetakan ulang oleh proyek [SpaceTime UGM](https://wiki.openstreetmap.org/wiki/SpaceTime_UGM:_Improving_the_Quality_and_Utilization_of_WebGIS-based_OpenStreetMap_Data_in_Updating_Information_on_Routes_and_Facilities_for_Trans_Jogja_Bus_Stops) (Fakultas Geografi UGM). Setiap jalur adalah satu *route relation* yang memuat daftar halte berurutan, koordinat, akses kursi roda, interval bus, dan jam operasional. Contoh: [Jalur 1A](https://www.openstreetmap.org/relation/5332612).

Sudah dicek pada 30 November 2026 lewat OSM API: 13 jalur, 611 entri halte-per-jalur, semua halte bernama.

| Jalur | Rute (nama di OSM) | Interval (menit) | Relation ID |
| --- | --- | --- | --- |
| 1A | Terminal Prambanan → Malioboro | 11 | 5332612 |
| 1B | Bandara Adisucipto → Ngabean | 16 | 5334914 |
| 2A | Terminal Condongcatur → XT Square | 21 | 1913445 |
| 2B | Terminal Condongcatur → XT Square | 16 | 1761302 |
| 3A | Terminal Giwangan → Terminal Condongcatur | 12 | 5334915 |
| 3B | Terminal Giwangan → Terminal Condongcatur | tidak ada | 5334916 |
| 4A | Terminal Giwangan → Terminal Condongcatur | 25 | 5334917 |
| 4B | Terminal Giwangan → Terminal Condongcatur | 25 | 5334918 |
| 5B | Terminal Jombor → Bandara Adisutjipto | 25 | 9427228 |
| 8 | Terminal Jombor → Malioboro | 15 | 9215878 |
| 10 | Gamping → Kusumanegara | 20 | 15567400 |
| 11 | Terminal Giwangan → Cik di Tiro | 25 | 15583919 |
| 15 | Terminal Palbapang → Malioboro | 10 | 15570596 |

Jam operasional di OSM untuk jalur yang diisi: setiap hari 05.30–20.30.

**Usulan jalur untuk MVP:** 1A, 2A, 3A (sudah dipakai di aplikasi). Ketiganya melewati UGM, Malioboro, atau Bandara, dan bertemu di halte Kridosono. Jalur 4A ditunda karena urutan otomatisnya belum rapi.

**Pengolahan (`fetch_osm.py`):**

1. Ambil `relation/<id>/full.json` dari OSM API untuk tiap jalur terpilih.
2. **Rapikan urutan halte.** Halte yang baru ditambahkan di OSM sering tertempel di akhir daftar, bukan di posisinya. Contoh di 1A: Bandara Adisutjipto ada di urutan 24. Solusinya, proyeksikan setiap halte ke garis rute (urutan *way* di relation) dan urutkan berdasarkan jarak sepanjang rute.
3. Simpan `halte.csv` (id, nama, lat, lon, kursi roda) dan `jalur.csv` (jalur, urutan, id halte, interval, jam operasional).
4. Jadwal = 05.30 + k × interval, ditandai **perkiraan** di UI. Waktu antarhalte = jarak sepanjang rute ÷ kecepatan rata-rata (asumsi 20 km/jam, bisa dikalibrasi).

**Catatan kejujuran:** OSM adalah data komunitas, bukan data resmi Dishub. Sebutkan ini di slide, dan cocokkan 4 jalur terpilih dengan info resmi Trans Jogja sebagai pengecekan cepat. `dokumen_jalur.md` untuk RAG dibangkitkan dari data yang sama, bukan dikarang LLM.

## Formulasi search (P4–5) dan aturan (P6)

**Masalah pencarian**

- **State:** (halte, jalur yang sedang dinaiki). Jalur dimasukkan ke state supaya transit punya biaya.
- **Initial state:** halte asal + jam berangkat.
- **Actions:** lanjut ke halte berikutnya di jalur yang sama, atau turun dan naik jalur lain di halte yang sama.
- **Goal test:** halte = tujuan.
- **Path cost:** menit di bus + menit menunggu bus berikutnya (dari interval) + β × transit.
- **Heuristik A\*:** jarak garis lurus ke tujuan ÷ kecepatan maksimum bus. Admissible karena tidak pernah melebihi waktu sebenarnya.

| Algoritma | Yang dioptimalkan | Peran |
| --- | --- | --- |
| A\* | Total waktu, dengan node lebih sedikit | Jawaban utama + animasi di peta |
| UCS | Total waktu | Bukti bahwa A\* optimal (biaya harus sama) |
| BFS | Jumlah perpindahan paling sedikit | Opsi "paling sedikit transit" |

DFS, IDS, dan Greedy cukup disebut sebagai pembanding di slide (kode bisa diambil dari SIGAP bila sempat).

**Aturan (forward chaining sebelum search, jejaknya ditampilkan)**

```
R1: jam_berangkat > jam_terakhir(J)            → jalur_tidak_tersedia(J)
R2: halte_di(H, J1) ∧ halte_di(H, J2)          → transit_mungkin(H, J1, J2)
R3: pengguna_kursi_roda ∧ ¬ramah_difabel(H)     → hindari(H)
R4: preferensi(tanpa_transit)                  → beta(tinggi)
R5: tujuan_tempat(P) ∧ halte_terdekat(P, H)     → halte_tujuan(H)
```

R3 memakai data kursi roda dari OSM. R5 memetakan nama tempat ("Malioboro", "UGM") ke halte lewat tabel alias kecil dan pencocokan string fuzzy, tanpa ML.

## Explainability

Setiap jawaban bisa ditelusuri ke data dan aturan. LLM hanya merangkai kata dari fakta yang sudah dihitung; ia bukan sumber kebenaran.

| Pertanyaan pengguna | Yang ditampilkan | Sumber |
| --- | --- | --- |
| "Kenapa rute ini?" | Rute terpilih vs 1–2 alternatif: menit di bus, menit menunggu, transit, alasan kalah | Search |
| "Kenapa jalur itu tidak dipakai?" | Aturan yang aktif, misalnya R1 jalur sudah tutup | Aturan |
| "Bagaimana AI mencarinya?" | Animasi node A\* di peta; tabel A\* vs UCS vs BFS (node diekspansi, biaya) | Search |
| "Kalau berangkat jam 8?" | Search diulang dengan parameter baru; yang berubah ditandai | Kontrafaktual |
| "Kenapa rute saya kalah?" (Tantang AI) | Langkah pertama di mana rute pemain dan AI berbeda, plus selisih menitnya | Search |

**Penjaga kejujuran:** keluaran LLM dicek otomatis. Setiap halte, jalur, dan jam yang disebut harus ada di hasil search. Bila gagal, atau tanpa API key, dipakai template offline. Jadi demo tidak bergantung internet.

## Kebutuhan fungsional dan non-fungsional

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| F1 | `fetch_osm.py`: ambil 4 jalur dari OSM, rapikan urutan, simpan CSV | Wajib |
| F2 | Bangun graf (halte, jalur) dengan waktu tempuh dan waktu tunggu | Wajib |
| F3 | A\*, UCS, BFS + metrik (node diekspansi, biaya, waktu komputasi) | Wajib |
| F4 | Aturan R1–R5 dengan forward chaining dan jejak inferensi | Wajib |
| F5 | Parser pertanyaan: regex + alias tempat; LLM opsional | Wajib |
| F6 | Generator jawaban: template offline; LLM + RAG opsional; validator | Wajib |
| F7 | Web statis mobile-first (HTML + JavaScript + Leaflet) di GitHub Pages: chat, peta, animasi A\*, panel "Cara AI berpikir" | Wajib |
| F8 | Eksperimen: ≥ 20 pasangan asal–tujuan → CSV + grafik | Wajib |
| F9 | Mode Tantang AI: pilih jalur serta halte naik, transit, dan turun; validasi; skor; penjelasan 5 kasus | Bonus |
| F10 | Kontrafaktual ("kalau jam 8?", "tanpa transit?") | Bonus |

**Non-fungsional:** aplikasi berjalan sepenuhnya di browser (HP dan laptop) tanpa server dan tanpa API key; A\*, aturan, dan penjelasan ada di `js/engine.js`. Python dipakai untuk mengambil data OSM dan membuat grafik; eksperimen memakai `engine.js` yang sama lewat Node supaya konsisten. Penjelasan memakai template yang 100% grounded; LLM menjadi bonus karena API key tidak boleh diletakkan di web statis.

## Rencana 4 hari, tugas, dan risiko

**Rencana** (aturan main: Mode Tanya harus jalan penuh sebelum menyentuh Tantang AI)

| Hari | Target | Selesai jika |
| --- | --- | --- |
| Senin 30 Nov (malam) | Tetapkan jalur MVP; jalankan `fetch_osm.py`; cek urutan halte 4 jalur | `halte.csv` dan `jalur.csv` terisi dan urutannya masuk akal di peta |
| Selasa 1 Des | Graf + A\*/UCS/BFS + aturan R1–R5 | Kueri UGM → Malioboro menghasilkan rute dari terminal; biaya A\* = UCS |
| Rabu 2 Des | Parser, generator jawaban + validator, UI Streamlit + peta + animasi A\* | Demo Mode Tanya jalan end-to-end tanpa internet |
| Kamis 3 Des | Eksperimen 20 pasangan; slide; video demo; Tantang AI bila Rabu beres | Slide dan video siap |
| Jumat 4 Des | Gladi presentasi, perbaikan kecil | Presentasi |

**Pembagian tugas** (asumsi 3 orang; sesuaikan)

| Peran | Tugas |
| --- | --- |
| Data & search | `fetch_osm.py`, graf, A\*/UCS/BFS, eksperimen |
| Aturan & bahasa | Aturan R1–R5, parser, alias tempat, generator jawaban, LLM/RAG opsional |
| UI & presentasi | Streamlit, peta + animasi, Tantang AI (bonus), slide, video |

**Risiko**

| Risiko | Mitigasi |
| --- | --- |
| Urutan halte OSM tidak rapi | Proyeksi ke garis rute (F1); cek visual di peta; koreksi manual bila perlu |
| Jadwal bukan data resmi | Diturunkan dari interval OSM; ditulis "perkiraan" di UI dan slide |
| LLM mengarang halte | Validator + template offline |
| Waktu tidak cukup | Tantang AI dan kontrafaktual dipotong lebih dulu; inti tetap utuh |

**Deliverables:** kode + README, `results/` (CSV eksperimen) dan `figures/`, slide ± 12 halaman, video demo 5–10 menit, tabel pembagian tugas.

**Pertanyaan terbuka**

- [ ] Berapa orang di tim, dan siapa mengambil peran apa?
- [ ] Setuju dengan jalur MVP 1A, 2A, 3A, 4A?
- [ ] Format pengumpulan: slide saja, atau juga video dan kode?

**Sumber:** [OSM relation Jalur 1A](https://www.openstreetmap.org/relation/5332612) · [Halte Malioboro 2 di OSM](https://www.openstreetmap.org/node/3628566585) · [SpaceTime UGM di OSM Wiki](https://wiki.openstreetmap.org/wiki/SpaceTime_UGM:_Improving_the_Quality_and_Utilization_of_WebGIS-based_OpenStreetMap_Data_in_Updating_Information_on_Routes_and_Facilities_for_Trans_Jogja_Bus_Stops)
