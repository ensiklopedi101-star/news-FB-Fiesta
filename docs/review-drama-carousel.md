# Alur Drama Review PopBeez

Tab **Review Drama** membuat review satu judul dalam enam slide portrait (1080×1350): cover, info/sinopsis, tiga highlight, analisis dan catatan, verdict/rekomendasi, lalu CTA komentar. Poster aktif secara default sebagai elemen cover; slide lain memakai latar vektor PopBeez yang dibuat untuk alur ini. Tab Studio Visual tetap alur terpisah dan tidak menerima poster.

## Isi editorial

- Redaksi mengisi fakta dan tautannya, sinopsis dengan kata-kata sendiri, alasan, analisis, verdict, dan pertanyaan diskusi.
- Rating dibedakan antara opini PopBeez dan rating eksternal. Rating eksternal wajib menyertakan penerbit, URL, serta tanggal/periode.
- Mockup hanya referensi tata letak. Angka, sumber, sinopsis, tanggal, genre, atau opini di dalamnya tidak otomatis menjadi fakta.
- URL aman dan format data divalidasi; validasi ini tidak membuktikan bahwa fakta benar. Pratinjau wajib ditinjau manusia sebelum publikasi.

## Poster dan hak aset

Catat URL gambar, halaman sumber, kredit, status/dasar hak, izin komersial, cakupan penggunaan, referensi bukti internal, editor peninjau, dan tanggal/masa berlaku bila ada. Preview boleh menampilkan poster yang haknya belum jelas, tetapi itu **bukan** persetujuan untuk menyimpan atau mempublikasikannya. Server menahan publikasi sampai catatan hak berstatus cleared, bukti dan pemeriksaan editor lengkap, serta izin mencakup penyimpanan slide di Blob, turunan carousel, Facebook, dan Instagram. Pemeriksaan hanya menguji catatan yang dimasukkan—bukan mengautentikasi lisensi.

Tanpa poster, editor tetap dapat membuat versi ilustrasi vektor. Draf preview disimpan pada `editorial_drafts` dengan TTL 24 jam; gambar poster mentah tidak disimpan dalam draf. Checksum poster dicatat, lalu diperiksa ulang saat publish agar gambar yang berubah tidak menggantikan aset yang dilihat editor. Saat editor mengonfirmasi publikasi, keenam slide akhir disimpan di Vercel Blob dan dikirim melalui publisher Hiburan yang sudah dikonfigurasi.

## Sistem

- Endpoint: `POST /api/admin/drama-review` dengan aksi `preview` atau `publish`; keduanya memerlukan autentikasi admin.
- Draft memakai kind `drama_review`, dan artikel yang benar-benar dikirim memakai segment `drama_review`.
- Penambahan ini memakai tabel `editorial_drafts` serta kolom teks `articles.segment` yang sudah dipakai aplikasi; tidak menambahkan migrasi database.
- Publikasi memerlukan konfigurasi penyimpanan Blob dan jalur Facebook/Buffer yang tersedia. Preview tidak menerbitkan apa pun.
