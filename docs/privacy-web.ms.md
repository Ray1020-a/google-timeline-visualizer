# Privasi aplikasi web Timeline Visualizer

[English](privacy-web.md) · [Bahasa Indonesia](privacy-web.id.md)

**Tarikh kuat kuasa:** 30 Disember 2026

**Pembangun:** MahlerLab

**Hubungi:** [mahlerlabdiy@gmail.com](mailto:mahlerlabdiy@gmail.com)

Timeline Visualizer memproses sejarah lokasi yang sensitif secara setempat dalam pelayar.

## Data Garis Masa

Aplikasi web hanya membaca fail `Timeline.json` yang anda pilih secara eksplisit. Fail, koordinat laluan, tarikh yang dipilih, tajuk, bingkai video dan MP4 yang dijana tidak dimuat naik kepada pembangun atau pelayan aplikasi. Pemprosesan video dan penciptaan MP4 berlaku dalam tab pelayar.

Aplikasi web tidak meminta akaun Google, lokasi peranti, kenalan, foto, pengecam pengiklanan atau kebenaran fail luas.

## Pengehosan dan analitik trafik agregat

Laman awam dihoskan dengan GitHub Pages dan disiarkan melalui Cloudflare. Permintaan web biasa mendedahkan maklumat rangkaian standard seperti alamat IP, ejen pengguna, halaman yang diminta dan masa permintaan kepada penyedia pengehosan tersebut.

Cloudflare Web Analytics boleh mengukur trafik laman agregat. Aplikasi web tidak mengandungi kod Google Analytics, tidak menetapkan kuki analitik dan tidak menghantar peristiwa aliran kerja.

## Permintaan peta

Selepas anda menerima notis privasi peta, aplikasi web meminta petak peta vektor daripada CARTO secara lalai. Anda boleh memilih peta imej sebagai pilihan keserasian. Jika peta vektor gagal dimuatkan semasa pratonton atau eksport, aplikasi web beralih sekali secara automatik kepada petak peta imej CARTO dan memaparkan notis. Pemapar vektor juga meminta sumber gaya, fon dan simbol daripada CARTO. Permintaan petak peta mengandungi pengecam petak zoom, x dan y ditambah maklumat rangkaian biasa seperti alamat IP dan ejen pengguna. Pengecam petak peta sepadan dengan kawasan geografi dalam perjalanan yang dipilih dan mungkin mendedahkan kawasan tersebut kepada CARTO.

Aplikasi web tidak menghantar JSON Garis Masa, senarai laluan lengkap, tajuk, bingkai video atau video yang dijana kepada CARTO. Anda boleh memuatkan dan memeriksa fail Garis Masa tanpa menerima notis atau meminta petak peta.

Di bawah Terma Peta Asas CARTO semasa, CARTO memproses maklumat permintaan bagi pihak pembangun, memotong alamat IP apabila permintaan tiba dan menyimpan log permintaan yang terhasil di Amerika Syarikat selama 30 hari. CARTO juga boleh memproses maklumat ini di bawah notis privasi dan perjanjian pemprosesan datanya.

## Iklan

Aplikasi web tidak mengandungi kod pengiklanan dan tidak memaparkan iklan.

## Storan pelayar

Data Garis Masa yang dipilih kekal dalam halaman pelayar semasa. Dalam pelayar yang menyokong Origin Private File System (OPFS), aplikasi web boleh menulis MP4 yang dijana ke fail OPFS setempat sementara supaya pratonton, muat turun dan perkongsian tidak perlu menyimpan keseluruhan video dalam memori halaman. Fail sementara itu hanya kekal pada peranti anda sementara hasil tersedia untuk pratonton, muat turun atau perkongsian. Ia dipadamkan apabila diganti, dan aplikasi web cuba memadamkan fail yang melahu apabila halaman ditutup. Oleh sebab penutupan halaman pelayar boleh mengganggu pembersihan dan muat turun atau perkongsian yang aktif dibiarkan utuh, sebarang fail yang tertinggal akan dibuang pada lawatan seterusnya. Dalam pelayar lain, MP4 yang dijana kekal dalam memori halaman sehingga diganti atau ditutup.

Pekerja perkhidmatan (service worker) boleh mencache fail aplikasi statik supaya antara muka dapat dimuatkan dengan stabil. Ia tidak mencache JSON Garis Masa yang dipilih atau MP4 yang dijana. Menutup atau memuat semula halaman akan mengosongkan data Garis Masa yang aktif. Tetapan laman pelayar boleh digunakan untuk membuang fail aplikasi yang dicache dan storan setempat sementara.

Pemapar menyimpan sumber peta dan imej latar belakang yang boleh digunakan semula dalam memori halaman semasa menyediakan atau memaparkan perjalanan, kemudian melepaskannya apabila kerja selesai atau dibatalkan. Pekerja perkhidmatan aplikasi tidak menyimpan sumber CARTO. Pelayar boleh mencache respons rangkaian mengikut pengepala HTTP penyedia.

## Pihak ketiga

- [Kenyataan Privasi GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)
- [Dasar Privasi Cloudflare](https://www.cloudflare.com/privacypolicy/)
- [Cloudflare Web Analytics](https://www.cloudflare.com/web-analytics/)
- [Notis Privasi CARTO](https://carto.com/privacy/)
- [Terma Peta Asas CARTO](https://carto.com/legal/basemap-terms/)
- [Dasar Privasi OpenStreetMap](https://osmfoundation.org/wiki/Privacy_Policy)
