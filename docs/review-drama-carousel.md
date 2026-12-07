# Alur Drama Review PopBeez

Tab **Review Drama** membuat review satu judul dalam enam slide portrait (1080×1350): cover, info/sinopsis, tiga highlight, analisis dan catatan, verdict/rekomendasi, lalu CTA komentar. Poster opsional hanya untuk cover; slide lain memakai latar vektor PopBeez yang dibuat untuk alur ini. Tab Studio Visual tetap alur terpisah dan tidak menerima poster.

## Isi editorial

- Redaksi mengisi fakta, sinopsis dengan kata-kata sendiri, alasan, analisis, verdict, dan pertanyaan diskusi. Form tidak meminta label atau tautan sumber fakta; review editorial manusia tetap wajib.
- Rating dibedakan antara opini PopBeez dan rating eksternal. Rating eksternal wajib menyertakan penerbit, URL, serta tanggal/periode, dan tetap diatribusikan.
- Mockup hanya referensi tata letak. Angka, sumber rating, sinopsis, tanggal, genre, atau opini di dalamnya tidak otomatis menjadi fakta.
- URL poster/rating yang masih digunakan dan format data divalidasi; validasi ini tidak membuktikan bahwa fakta benar. Pratinjau wajib ditinjau manusia sebelum publikasi.

## Poster dan provenance aset

Form poster hanya meminta satu tautan gambar HTTPS. Sistem mencatat URL itu sebagai sumber aset, mengambil host sebagai atribusi kredit, dan menyimpan checksum; poster hanya dipakai pada cover. Tidak ada kolom tambahan untuk halaman sumber/kredit atau gate persetujuan hak poster. Editor tetap wajib meninjau seluruh fakta, atribusi aset yang tersedia, dan enam slide sebelum menerbitkan.

Tanpa poster, editor dapat memakai ilustrasi vektor atau ilustrasi AI asset-only. Draf preview disimpan pada `editorial_drafts` dengan TTL 24 jam; gambar poster mentah tidak disimpan dalam draf. Checksum poster dicatat, lalu diperiksa ulang saat publish agar gambar yang berubah tidak menggantikan aset yang dilihat editor. Saat editor mengonfirmasi publikasi, keenam slide akhir disimpan di Vercel Blob dan dikirim melalui publisher Hiburan yang sudah dikonfigurasi.

## Sistem

- Endpoint: `POST /api/admin/drama-review` dengan aksi `preview` atau `publish`; keduanya memerlukan autentikasi admin.
- Draft memakai kind `drama_review`, dan artikel yang benar-benar dikirim memakai segment `drama_review`.
- Penambahan ini memakai tabel `editorial_drafts` serta kolom teks `articles.segment` yang sudah dipakai aplikasi; tidak menambahkan migrasi database.
- Publikasi memerlukan konfigurasi penyimpanan Blob dan jalur Facebook/Buffer yang tersedia. Preview tidak menerbitkan apa pun.
