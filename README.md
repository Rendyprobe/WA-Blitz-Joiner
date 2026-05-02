# WA Joiner Runner

Proyek ini sekarang khusus untuk runner Playwright lokal. Script membuka WhatsApp Web di Chromium, membaca `links.txt`, lalu memproses invite grup satu per satu dengan delay acak.

## Struktur

- `joiner.js` - script utama Playwright.
- `links.txt` - daftar link grup WhatsApp, satu link per baris.
- `results.csv` - hasil proses, dibuat otomatis.
- `screenshots/` - screenshot saat item butuh cek manual.
- `wa-profile/` - profil Chromium untuk menyimpan session login WhatsApp Web.

## Install

```bash
cd "/home/rendy/PROJEK/WA Blitz Joiner"
npm install
npm run install-browser
```

Di Kali Linux, Playwright bisa menampilkan warning OS tidak resmi didukung. Selama Chromium berhasil terbuka, warning itu bisa diabaikan.

## Isi Link

Edit `links.txt`:

```bash
nano links.txt
```

Isi satu link per baris:

```txt
https://chat.whatsapp.com/xxxxx
https://chat.whatsapp.com/yyyyy
```

Baris kosong dan baris yang diawali `#` akan diabaikan.

## Jalankan

```bash
npm start
```

Saat Chromium terbuka:

1. Scan QR WhatsApp Web kalau diminta.
2. Tunggu sampai daftar chat terbuka.
3. Runner akan memproses link otomatis.

Session login tersimpan di `wa-profile/`, jadi biasanya tidak perlu scan QR ulang di run berikutnya.

## Stop

Tekan `Ctrl+C` di terminal yang menjalankan `npm start`.

Kalau proses tidak berhenti normal:

```bash
pkill -f "node joiner.js"
```

## Hasil

Cek hasil:

```bash
cat results.csv
```

Status umum:

- `joined` - berhasil bergabung atau WhatsApp menampilkan konfirmasi sudah bergabung.
- `already_joined` - akun sudah menjadi anggota grup.
- `expired` - link invalid atau kedaluwarsa.
- `manual_action_required` - perlu dicek manual; lihat screenshot di `screenshots/`.
- `failed` - error runtime.

## Catatan

Jangan jalankan batch terlalu agresif. Join banyak grup dalam waktu singkat bisa memicu pembatasan dari WhatsApp. Delay default ada di `joiner.js` pada bagian `SETTINGS`.
