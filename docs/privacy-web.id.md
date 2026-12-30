# Privasi aplikasi web Timeline Visualizer

[English](privacy-web.md) · [Bahasa Melayu](privacy-web.ms.md)

**Tanggal berlaku:** 30 Desember 2026

**Pengembang:** MahlerLab

**Kontak:** [mahlerlabdiy@gmail.com](mailto:mahlerlabdiy@gmail.com)

Timeline Visualizer memproses riwayat lokasi yang sensitif secara lokal di browser.

## Data Linimasa

Aplikasi web hanya membaca file `Timeline.json` yang Anda pilih secara eksplisit. File, koordinat rute, tanggal yang dipilih, judul, frame video, dan MP4 yang dihasilkan tidak diunggah ke pengembang atau ke server aplikasi. Pemrosesan video dan pembuatan MP4 berlangsung di tab browser.

Aplikasi web tidak meminta akun Google, lokasi perangkat, kontak, foto, pengidentifikasi iklan, atau izin file luas.

## Hosting dan analitik trafik agregat

Situs publik di-host dengan GitHub Pages dan disajikan melalui Cloudflare. Permintaan web normal memperlihatkan informasi jaringan standar seperti alamat IP, agen pengguna, halaman yang diminta, dan waktu permintaan kepada penyedia hosting tersebut.

Cloudflare Web Analytics dapat mengukur trafik situs agregat. Aplikasi web tidak berisi kode Google Analytics, tidak menyetel cookie analitik, dan tidak mengirim peristiwa alur kerja.

## Permintaan peta

Setelah Anda menyetujui pemberitahuan privasi peta, aplikasi web meminta petak peta vektor dari CARTO secara default. Anda dapat memilih peta gambar sebagai opsi kompatibilitas. Jika peta vektor gagal dimuat saat pratinjau atau ekspor, aplikasi web beralih sekali secara otomatis ke petak peta gambar CARTO dan menampilkan pemberitahuan. Perender vektor juga meminta sumber daya gaya, font, dan simbol dari CARTO. Permintaan petak peta berisi pengidentifikasi petak zoom, x, dan y ditambah informasi jaringan normal seperti alamat IP dan agen pengguna. Pengidentifikasi petak peta sesuai dengan area geografis dalam perjalanan yang dipilih dan dapat mengungkapkan area tersebut kepada CARTO.

Aplikasi web tidak mengirim JSON Linimasa, daftar rute lengkap, judul, frame video, atau video yang dihasilkan ke CARTO. Anda dapat memuat dan memeriksa file Linimasa tanpa menyetujui pemberitahuan atau meminta petak peta.

Berdasarkan Ketentuan Peta Dasar CARTO saat ini, CARTO memproses informasi permintaan atas nama pengembang, memotong alamat IP saat permintaan masuk, dan menyimpan log permintaan yang dihasilkan di Amerika Serikat selama 30 hari. CARTO juga dapat memproses informasi ini berdasarkan pemberitahuan privasi dan perjanjian pemrosesan datanya.

## Iklan

Aplikasi web tidak berisi kode iklan dan tidak menampilkan iklan.

## Penyimpanan browser

Data Linimasa yang dipilih tetap berada di halaman browser saat ini. Di browser yang mendukung Origin Private File System (OPFS), aplikasi web dapat menulis MP4 yang dihasilkan ke file OPFS lokal sementara agar pratinjau, unduhan, dan berbagi tidak perlu menyimpan seluruh video di memori halaman. File sementara tersebut hanya tetap berada di perangkat Anda selama hasil tersedia untuk pratinjau, unduhan, atau berbagi. File dihapus saat diganti, dan aplikasi web berupaya menghapus file yang tidak aktif saat halaman ditutup. Karena penghentian halaman oleh browser dapat mengganggu pembersihan dan unduhan atau berbagi yang sedang berlangsung dibiarkan utuh, setiap file yang tersisa akan dihapus pada kunjungan berikutnya. Di browser lain, MP4 yang dihasilkan tetap berada di memori halaman hingga diganti atau ditutup.

Service worker dapat meng-cache file aplikasi statis agar antarmuka dapat dimuat dengan andal. Service worker tidak meng-cache JSON Linimasa yang dipilih atau MP4 yang dihasilkan. Menutup atau memuat ulang halaman akan menghapus data Linimasa yang aktif. Setelan situs browser dapat digunakan untuk menghapus file aplikasi yang di-cache dan penyimpanan lokal sementara.

Perender menyimpan sumber daya peta dan gambar latar belakang yang dapat digunakan kembali di memori halaman saat menyiapkan atau merender perjalanan, lalu melepaskannya saat pekerjaan selesai atau dibatalkan. Service worker aplikasi tidak menyimpan sumber daya CARTO. Browser dapat meng-cache respons jaringan sesuai header HTTP penyedia.

## Pihak ketiga

- [Pernyataan Privasi GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)
- [Kebijakan Privasi Cloudflare](https://www.cloudflare.com/privacypolicy/)
- [Cloudflare Web Analytics](https://www.cloudflare.com/web-analytics/)
- [Pemberitahuan Privasi CARTO](https://carto.com/privacy/)
- [Ketentuan Peta Dasar CARTO](https://carto.com/legal/basemap-terms/)
- [Kebijakan Privasi OpenStreetMap](https://osmfoundation.org/wiki/Privacy_Policy)
