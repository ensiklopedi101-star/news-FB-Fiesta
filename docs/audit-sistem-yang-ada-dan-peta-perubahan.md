# Audit Sistem yang Ada dan Peta Perubahan

- **Tanggal audit:** 2026-11-16
- **Checkout:** `arena/3b942210-news-fb-fiesta` — `20d3d16` (`feat: update editorial quality v4 scoring`)
- **Metode:** inspeksi statis source, prompt, skema, migrasi, dokumentasi, dan tes lokal.
- **Batas:** ini bukan audit legal, pemeriksaan database produksi, atau pengukuran kualitas sampel konten live. Tidak ada query Neon/Supabase, backup, migrasi, deploy, atau publikasi sosial yang dilakukan.
- **Status perubahan:** dokumen audit ini saja; belum ada perubahan besar pada aplikasi.

## Ringkasan eksekutif

Sistem sudah memiliki pipeline editorial dan publikasi yang cukup matang: panen RSS, pemilihan kandidat, penulisan AI terstruktur, pemeriksaan orisinalitas heuristik, komposisi kartu, jadwal WITA, dan beberapa jalur review manual. Invarian Roundup empat cerita juga dijaga oleh kode dan tes.

Kesenjangan utamanya adalah **kontrol editorial dan hak aset belum menjadi satu alur yang wajib dari sumber sampai publikasi**. Model evidence dan quality v4 sekarang ada, tetapi masih berupa fungsi inti tanpa pemanggil pada route, UI, penyimpanan workflow, atau publisher. Instruksi prompt melarang mengarang, tetapi validasi terutama memeriksa JSON, panjang, jumlah item, dan sebagian orisinalitas—belum memeriksa kebenaran setiap klaim terhadap sumber. Foto pihak ketiga masih dapat masuk ke jalur publikasi tanpa rekam izin yang bisa diverifikasi.

Temuan tentang prompt generik di bawah adalah **risiko yang terlihat dari template/fallback kode**, bukan hasil sampling frekuensi keluaran live. Audit ini tidak menilai kualitas posting yang sudah terbit.

## 1. Fitur yang sudah berjalan baik

| Area | Implementasi dan bukti kode/tes | Catatan audit |
| --- | --- | --- |
| Roundup Hiburan | `src/lib/roundup.ts`, `/api/og/[id]`; `tests/roundup.test.ts`, `tests/ai-caption.test.ts`, `tests/og-render.test.ts` | Menunggu tepat empat cerita layak gambar; urutan cerita, judul, ringkasan dan slide dilindungi tes. Ini harus dipertahankan sebagai alur terpisah. |
| Slot satu gambar Hiburan | `src/lib/publish-slots.ts`, `src/lib/roundup.ts`; `tests/publish-slots.test.ts`, `tests/roundup.test.ts` | Slot 10.00/18.00 WITA diklasifikasikan terpisah; ketika gambar/kandidat tidak tersedia, slot dapat dilewati alih-alih mengambil berita dari channel lain. |
| Ketahanan pembuatan draf | `src/lib/ai.ts`, `src/lib/ai-draft.ts`; tes AI terkait | Ada provider failover, batas waktu/token, parsing JSON, validasi bentuk, dan retry orisinalitas yang dibatasi. Bahan RSS ditandai sebagai data tidak tepercaya di prompt. |
| Penjaga kemiripan teks | `src/lib/originality.ts`, `src/lib/pipeline.ts`; `tests/originality.test.ts` | Mendeteksi sebagian overlap teks/verbatim dan dapat menahan draf setelah retry. Ini bukan pemeriksa fakta, penentu hak cipta, atau penentu kelayakan monetisasi. |
| Review manual terpilih | Route manual review, dashboard, Artis Bio, Quiz; tes masing-masing | Ada preview dan sebagian kontrol revisi/approval. Cakupannya berbeda antarproduk dan belum menjadi gerbang umum untuk Roundup otomatis. |
| Analitik dengan ketersediaan metrik | `src/lib/facebook-insights-core.ts`; `tests/facebook-insights.test.ts` | Tes menjaga agar metrik yang tidak tersedia tidak disajikan sebagai nol dan tidak menyimpulkan pendapatan. Klik Facebook dibedakan dari klik shortlink. |
| Regresi lokal | `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` | Pada checkout audit terakhir: **277/277 tes lulus**, typecheck/lint/build lulus. Ini bukan uji integrasi database atau publish langsung. |

## 2. Fitur yang perlu diperbaiki

### A. Skor kualitas v4 belum terhubung ke workflow

`src/lib/editorial-quality.ts` kini menggunakan bobot v4:

- Orisinalitas **25**
- Akurasi fakta **25**
- Kepatuhan aset **20**
- Kualitas visual **15**
- Nilai audiens **10**
- Kualitas bahasa **5**

Evaluator menggabungkan status verifikasi klaim dan reliabilitas sumber pada dimensi akurasi. Rating manusia visual/nilai audiens/bahasa memerlukan skor 0–100, reviewer, dan waktu review. Kegagalan kritis tetap memblokir tanpa memedulikan jumlah skor; lolos skor hanya berarti layak masuk review manusia. Namun pencarian pemakaian di `src` menunjukkan evaluator belum dipanggil oleh aplikasi. Dengan demikian skor ini belum menahan publikasi di produksi.

### B. Persetujuan belum seragam

Review manual dan beberapa panel mempunyai preview atau kontrol revisi. Tetapi `src/lib/pipeline.ts` masih mempunyai jalur otomatis yang membuat dan menerbitkan draf pipeline tanpa persetujuan editor atas revisi dan media persisnya. Belum ada state-machine bersama untuk `draft → researched → checked → previewed → approved → scheduled → published`, termasuk status hasil publish yang tidak diketahui.

### C. Prompt dan validasi belum mengikat klaim ke bukti

Prompt sering meminta model untuk “jangan mengarang” dan “gunakan fakta yang ada”, tetapi tidak menyertakan ID klaim/sumber yang dapat diperiksa bersama hasil. Validator `src/lib/ai-draft.ts` memvalidasi struktur, panjang, jumlah judul/ringkasan, hashtag, dan beberapa aturan teks; ia tidak menentukan apakah tanggal, angka, status proyek, kutipan, rating, hubungan antarorang, atau klaim tren benar-benar didukung sumber.

### D. Model data dan operasi migrasi

Temuan statis terdahulu tetap terbuka: nomor migrasi ganda (`0004_*`, `0019_*`), `drizzle.config.ts` menunjuk `drizzle/migrations` sementara SQL berada di root `drizzle/`, `drizzle/schema.sql` tidak sepenuhnya mencerminkan `src/lib/schema.ts`, dan beberapa modul menjalankan DDL saat runtime. Tidak ditemukan prosedur backup/restore yang telah diuji di repository. Keadaan database live tidak diketahui.

### E. Analitik dan UI

- Jendela performa Content Manager perlu dicocokkan dengan timestamp publikasi/peristiwa; artikel yang diperbarui dan link yang baru dibuat belum tentu diterbitkan/diklik pada periode yang sama.
- `ArtistContentPanel` mempunyai komponen dan API, tetapi tidak ditemukan caller komponen di `src`; dashboard aktif menampilkan Artis Bio. Dokumentasi dan UI perlu menjelaskan jalur aktif dengan tepat.
- V4 tidak seharusnya mengubah metrik yang tidak tersedia menjadi nol atau mengklaim pendapatan/kelayakan monetisasi.

## 3. Fitur yang belum tersedia atau belum terbukti tersedia

“Belum tersedia” di tabel berarti belum ditemukan sebagai workflow operasional terhubung di checkout; bukan klaim bahwa provider eksternal sama sekali tidak memiliki fitur tersebut.

| Kebutuhan | Status saat audit |
| --- | --- |
| Alur klaim–sumber bersama yang tersimpan dan direview manusia | Model evidence ada (`src/lib/editorial-evidence.ts`), tetapi belum terhubung ke route/UI/persistence/publisher. |
| Registry izin aset yang menyimpan bukti, pemilik/pemberi izin, masa berlaku, channel, turunan, atribusi, dan reviewer | Belum ada registry/publish gate bersama. `rightsConfirmed` di Artist Content adalah checkbox, bukan bukti lisensi. |
| Pemeriksaan evidence dan hak aset pada revisi persis saat preview, approval, dan tepat sebelum publish | Belum ada lintas alur; v4 core sendiri tidak menegakkan publikasi. |
| Format Actor Trivia enam slide sebagai alur terpisah | Belum ditemukan sebagai fitur/editorial workflow; nama format pada evaluator tidak sama dengan implementasi UI/publisher. |
| Penjadwalan per draf yang disetujui | Tidak ditemukan sebagai workflow per item. Slot publisher saat ini adalah cadence umum. |
| Workflow AI Agent berizin minimum, bertahap, tercatat, dan wajib mendapat persetujuan manusia untuk keputusan berisiko | Belum ditemukan sebagai orchestration editorial. Router provider multi-model yang ada bukan workflow Agent dengan bukti, approval, dan batas aksi. |
| A/B test editorial terukur dan proses backup/restore yang diuji | Tidak ditemukan implementasi A/B test; backup/restore belum terverifikasi. |

## 4. Prompt yang berisiko menghasilkan keluaran generik

Prompt utama sudah memiliki banyak instruksi anti-filler dan anti-clickbait. Risiko berikut muncul karena contoh/fallback tetap berpola dan tidak ada pemeriksaan semantik yang menolaknya:

1. **Narasi fallback Roundup** — `src/lib/ai-draft.ts` dapat menyusun “Beezers, ini rangkuman cepat…” dan menyatakan kabar “paling ramai dibahas pekan ini”. Klaim popularitas itu tidak otomatis berasal dari bukti performa, sehingga generik sekaligus berpotensi tidak akurat.
2. **CTA fallback** — ketika pertanyaan tidak tersedia, Roundup memakai bentuk umum “Dari N kabar ini, mana yang paling bikin kamu antusias?”. Bentuk ini tidak bergantung pada isi tiap berita.
3. **Narasi fallback single** — “Beezers, ada kabar menarik nih” (`src/lib/ai-draft.ts`) adalah pembuka yang mudah berulang; batas panjang minimal narasi tidak menjamin variasi atau nilai baru.
4. **Pola voice** — `src/lib/editorial-voices.ts` memberi persona dengan pola seperti “Menurut PopBeez sih…” atau “PopBeez rasa…”. Di `src/lib/ai.ts`, prompt Roundup sekaligus menyuruh menghindari “Menurut PopBeez sih”. Kontradiksi dan contoh yang berulang dapat membuat suara antarpost terasa formulaik.
5. **Brief deterministik Content Manager** — `src/lib/content-manager-core.ts` membuat `writerBrief` dan tema fallback generik berdasarkan slot/pilar. Ini berguna agar pipeline tetap jalan saat AI gagal, tetapi bukan insight yang diturunkan dari fakta spesifik kandidat.
6. **Brief singkat dan aturan gaya kualitatif** — Content Manager menyajikan kandidat dengan cuplikan ringkas; prompt penulis membatasi isi sumber pada 800 karakter per berita roundup atau 1.400 karakter single. Arahan seperti “menarik”, “ringan”, dan “konteks berguna” sulit dibuktikan oleh validator yang terutama mengecek bentuk dan panjang.

**Kesimpulan prompt:** masalah yang dapat dibuktikan adalah template fallback/ketidakkonsistenan instruksi dan ketiadaan pemeriksa mutu semantik—bukan bukti bahwa setiap draf live generik. Perlu sampling draf nyata (dengan data disamarkan) sebelum mengukur frekuensinya.

## 5. Proses dengan risiko copyright/hak penggunaan

Ini adalah identifikasi risiko, bukan penentuan hukum atas tiap aset.

- **Foto RSS dan Roundup otomatis:** `selectedRoundupImage()` di `src/lib/roundup.ts` memilih foto manual, gambar utama, lalu galeri. Jalur publik mengirim foto yang layak teknis; kelayakan URL/ukuran dan pemindahan ke Blob tidak menunjukkan izin publikasi.
- **Foto Soompi:** dokumentasi menyatakan tidak ada lisensi foto Soompi tertulis. Gambar Roundup dan slot single-image Hiburan tetap memakai perilaku RSS sementara berdasarkan keputusan sebelumnya. Status ini harus dipandang belum jelas, bukan “sudah diizinkan”.
- **Foto review manual dan Artist Content:** adanya sumber/kredit dan `rightsConfirmed` tidak sama dengan izin tertulis untuk penggunaan Facebook/Instagram, penyimpanan Blob, pemotongan, atau carousel. `src/app/api/admin/artist-content/route.ts` mengunduh foto dan menyimpan render publik ke Blob.
- **Poster Quiz dan siluet:** Quiz memakai poster/crop; helper siluet dapat memproses poster menjadi turunan. Menghapus judul/wajah pada render tidak otomatis menjawab hak atas poster atau hak atas karya turunan.
- **Orisinalitas teks:** ambang overlap/larangan run kata berurutan adalah sinyal heuristik, bukan safe harbor hukum. Atribusi atau tautan sumber membantu provenance tetapi bukan izin.
- **Belum ada pemeriksaan izin sebelum publikasi** yang memeriksa aset, channel, turunan, masa berlaku, dan bukti untuk media yang benar-benar dipratinjau.

## 6. Proses yang berpotensi menghasilkan informasi tidak akurat

- **Ekstraksi RSS/halaman tidak selalu menyajikan konteks utuh.** `src/lib/article-page.ts` membatasi teks yang diekstrak; prompt juga memotong bahan. Klaim yang butuh konteks artikel penuh dapat terlewat.
- **Content Manager mengkurasi kandidat, bukan memverifikasi fakta.** Data kandidat dan similarity judul membantu variasi/deduplikasi, tetapi tidak membuktikan bahwa sumber mendukung klaim atau berita masih terbaru.
- **Draf AI tidak memiliki claim-to-source trace.** Instruksi anti-halusinasi tidak sama dengan verifikasi. Angka, tanggal, rating, urutan prestasi, kutipan, konfirmasi, tren, dan hubungan sebab-akibat sangat rentan bila hanya ada di judul atau cuplikan.
- **Roundup bisa mencampur konteks ant cerita.** Urutan dan jumlah item divalidasi, tetapi pasangan klaim tertentu dengan sumber tertentu belum dicek secara semantik.
- **Fallback “paling ramai dibahas”** dapat membuat klaim popularitas tanpa pengukuran yang sesuai.
- **Naskah Reel menggunakan turunan draf editorial**; kesalahan di caption/bahan dapat berulang dalam narasi suara dan visual.
- **Originality score tidak mengukur akurasi.** Skor tinggi tidak menandakan klaim benar; skor rendah juga bukan vonis resmi platform.

## 7. Peningkatan yang dapat dilakukan dengan AI Agent

AI Agent bernilai jika menjalankan tugas terbatas dan mengembalikan bukti/ketidakpastian, bukan jika diberi kewenangan menerbitkan sendiri.

1. **Research & claim-mapping agent:** pecah draf menjadi klaim atomik; usulkan sumber resmi/primer dan sumber independen; simpan URL, waktu akses, cuplikan ringkas/hash, dan klaim yang didukung. Tandai `pending`; hanya editor yang menetapkan `verified`/`disputed`.
2. **Fact-gap agent:** tandai klaim tanpa dukungan, sumber yang saling bertentangan, tanggal lama, angka tanpa konteks, atau pemakaian kata “resmi/terbesar/terpopuler”. Jangan mengisi kekosongan dengan tebakan.
3. **Style/anti-template agent:** deteksi pembuka, CTA, dan frasa yang berulang pada arsip draf; usulkan variasi berbasis fakta khusus berita. Beri editor opsi dan jelaskan alasan, bukan menulis ulang otomatis tanpa review.
4. **Rights-evidence assistant:** hubungkan fingerprint aset dengan catatan izin, cakupan channel/turunan, kredit, dan expiry; beri alarm jika bukti tidak ada atau kedaluwarsa. Agent tidak menetapkan hak legal dan tidak dapat mengubah status `unknown` menjadi `cleared` sendiri.
5. **Visual/editorial QA agent:** bandingkan isi slide dengan sumber, cek urutan, keterbacaan, keberadaan logo/kredit yang diwajibkan, dan kecocokan image-caption. Hasilnya rekomendasi/blocker yang dapat ditinjau manusia.
6. **Analytics assistant:** rangkum metrik yang tersedia dengan timestamp dan ukuran sampel yang benar; pisahkan klik Meta dan shortlink; jangan memperkirakan penghasilan atau mengubah jadwal otomatis dari sampel kecil.
7. **Orchestrator berscope minimum:** jalankan langkah sequential (research → draft → QA → preview) dengan log dan batas tool. Agent boleh menyarankan, tetapi approval, status hak, jadwal, dan publish tetap membutuhkan editor/otorisasi eksplisit.

## 8. Peta perubahan sebelum modifikasi besar

| Fase | Perubahan yang diusulkan | Batas/acceptance gate |
| --- | --- | --- |
| **0. Baseline dan keselamatan skema** | Dokumentasikan urutan migrasi kanonis; rekonsiliasi benturan `0004`/`0019`, `schema.sql` vs ORM, dan DDL runtime. Susun runbook backup/restore dan rollback yang dapat diuji. | Jangan query/write DB, `db:push`, apply SQL, atau deploy sebelum target skema dan backup disetujui. Uji migrasi hanya pada salinan/staging setelah otorisasi. |
| **1. Evidence workflow** | Hubungkan klaim fakta/opini/interpretasi, sumber, status verifikasi, reviewer, dan alasan ke editorial draft. AI boleh menyarankan klaim/sumber, tidak boleh mengesahkan sendiri. | Tes parsing, keterkaitan klaim-sumber, status pending/disputed, route dan UI. Fakta material tanpa bukti/approval tidak bisa lanjut. |
| **2. Prompt dan mutu draf** | Hilangkan klaim/fallback generik yang tidak berbukti; selaraskan `editorial-voices.ts` dengan prompt di `ai.ts`; isi brief dari fakta kandidat; pertahankan fallback netral yang tidak mengklaim popularitas. Tambahkan pemeriksa anti-pengulangan semantik. | Tes kasus sumber tipis, field hilang, instruksi berbahaya di teks sumber, fakta angka/tanggal, pemetaan empat cerita, dan pemakaian fallback. Lolos JSON saja tidak dianggap lolos fakta. |
| **3. Hak aset dan provenance** | Buat rekam aset berbasis ID/hash dengan pemilik/pemberi izin, bukti, cakupan channel/turunan/storage, atribusi, wilayah/masa berlaku, reviewer, dan status. Periksa aset yang sama pada preview dan sebelum publish. | `unknown`, ditolak, kedaluwarsa, atau di luar cakupan selalu memblokir format baru; tidak ada pengecualian berdasarkan nama publisher. Soompi tetap `unknown` kecuali ada bukti izin spesifik. |
| **4. Approval dan format** | Terapkan approval yang terikat revisi/render. Pertahankan Top Five; implementasikan Actor Trivia terpisah jika disetujui. Pastikan tombol/route tidak melewati blocker. | Tes enam slide masing-masing format, media/revisi stale, approve berulang, status publish unknown, dan jalur otorisasi. Roundup tetap empat cerita/empat foto dan tidak dicampur template baru. |
| **5. Jadwal dan analitik** | Tambahkan penjadwalan per draf terverifikasi bila diperlukan; rapikan timestamp/periode analytics dan tampilkan sampel/ketersediaan. | Tidak menjadwalkan draft pending/ditolak/stale; timezone WITA eksplisit; tak ada inferensi pendapatan atau keputusan statistik dari sampel kecil. Cadence Roundup lama tetap terpisah. |
| **6. Rollout** | Feature flag, staging, backup yang dipulihkan untuk uji, pre/post-check skema/row count, health/render QA, lalu cohort editorial kecil. | Tahapan produksi dan penerbitan memerlukan persetujuan tersendiri. Rollback awal menonaktifkan fitur dan mengembalikan kode kompatibel; jangan menghapus data lama otomatis. |

## 9. Batas yang dipertahankan dan keputusan yang diperlukan

- Jangan mengubah Roundup empat cerita, urutan gambar/caption, atau enam slot yang ada sebagai bagian dari workflow baru tanpa permintaan terpisah.
- Perilaku foto RSS lama—termasuk Soompi—belum merupakan rights clearance; jangan membuat pengecualian atau melabelinya berizin.
- `PENDING`/`REJECTED` dan bukti yang tidak lengkap tidak boleh melewati gerbang publikasi otomatis.
- Skor v4 adalah alat triase editorial, bukan prediksi monetisasi, pemeriksa hukum, atau izin publish.
- Sebelum perubahan besar, minta persetujuan atas urutan fase dan batas fitur; perubahan skema/produksi memerlukan persetujuan backup dan migrasi tersendiri.

## Lampiran: checkout dan validasi

Checkout audit ini ada pada commit `20d3d16`. Validasi lokal yang tercatat setelah perubahan core v4: `npm test` **277/277**, `npm run typecheck`, `npm run lint`, `npm run build`, dan `git diff --check` lulus. Worktree bersih saat audit dimulai. Tidak ada kredensial live, data database, posting sosial, atau deployment yang diperiksa.
