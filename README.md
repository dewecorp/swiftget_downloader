# SwiftGet

Download manager desktop (Electron) + grabber video + bridge ekstensi browser. Fungsi inti setara IDM: unduhan terpecah ke banyak koneksi, resume, antrean, batas kecepatan.

## Jalankan

```
npm install
npm start
```

Kalau `npm install` memblokir postinstall Electron (npm allow-scripts):

```
node node_modules/electron/install.js
```

## Fitur

- Unduhan segmented: 1-16 koneksi paralel per file (HTTP Range).
- Resume setelah jeda, putus koneksi, atau restart app (metadata di `userData/state.json`).
- Pause / lanjut / hapus, antrean dengan batas unduhan bersamaan.
- Batas kecepatan per file (KB/s).
- Redirect follow, nama file dari `Content-Disposition`, fallback server tanpa Range.
- Retry dengan backoff, timeout 45 detik, deteksi file tidak lengkap.
- Buka file / buka folder dari UI; menu klik kanan pada baris.
- Grabber video via `yt-dlp` (unduh otomatis saat pertama dipakai, ~17 MB, ke `userData/bin`).
- `ffmpeg` dibundel (bawaan, ~79 MB) untuk menggabungkan video+audio.
- URL YouTube/halaman video otomatis dialihkan ke jendela Video (bukan disimpan sebagai HTML).
- Halaman HTML yang bukan file unduhan ditolak.
- Bridge lokal untuk ekstensi browser di `127.0.0.1:46521` + ekstensi MV3.
- Dialog unduh bergaya IDM: nama file, folder, kategori, jadwal, mulai sekarang.
- Folder per jenis file (Gambar, Dokumen, Musik, Video, Arsip, Program, Lainnya) di Pengaturan.
- Penjadwalan unduhan (mulai pada waktu tertentu).
- Unduh banyak URL (Batch).
- Pantau clipboard, auto-resume, auto-start Windows.
- Ikon tray + progress di taskbar.
- UI modern dark dengan gradien.

## Ekstensi browser

Folder `extension/` (Manifest V3, Chrome/Edge/Brave):

1. Buka `chrome://extensions`, aktifkan Developer mode.
2. Load unpacked, pilih folder `extension/`.
3. Jalankan aplikasi SwiftGet, klik ikon ekstensi: status "Aplikasi terhubung".

Perilaku:
- Unduhan browser ditangkap dan dialihkan ke SwiftGet (bisa dimatikan di popup).
- Klik kanan link > "Unduh dengan SwiftGet".
- Tombol "Unduh tab ini" untuk URL halaman aktif.

Bridge hanya bind ke `127.0.0.1`, POST dari origin web biasa ditolak (hanya `chrome-extension://`, `moz-extension://`, dll).

## Video

Klik tombol **Video** di header, tempel URL, **Ambil format**, pilih format, **Unduh video**.

- Format progresif (audio+video satu file) jalan tanpa dependency tambahan.
- Format video-only butuh `ffmpeg` di PATH untuk merge audio; UI menandai "butuh ffmpeg".

## Test

```
npm test           # engine: segmented, redirect, no-range, 404, pause/resume, speed limit, antrean
npm run test:bridge  # bridge: ping, CORS, origin, validasi payload
npm run test:ytdlp   # yt-dlp: unduh binary, probe, unduh, format invalid
```

E2E jendela Electron + bridge (unduh 4 MB via HTTP bridge):

```
$env:SWIFTGET_SMOKE='1'; $env:SWIFTGET_E2E='1'; npx electron .
```

## Build installer

```
npm run icon     # regenerate build/icon.png + build/icon.ico
npm run dist     # NSIS (.exe) + MSI
npm run dist:nsis
npm run dist:msi
```

Hasil di `dist/`:

| File | Jenis | Scope | Ukuran |
| --- | --- | --- | --- |
| `SwiftGet-Setup-0.3.0.exe` | NSIS, assisted (pilih folder) | per-user, tanpa admin | ~119 MB |
| `SwiftGet-0.3.0.msi` | MSI | per-user, tanpa admin | ~127 MB |
| `win-unpacked/` | portable folder | - | - |

Install/uninstall senyap:

```
dist\SwiftGet-Setup-0.2.0.exe /S /D=C:\path\install
"C:\path\install\SwiftGet.exe" --smoke
"C:\path\install\Uninstall SwiftGet.exe" /S

msiexec /i dist\SwiftGet-0.2.0.msi /qn
msiexec /x {ProductCode} /qn
```

Catatan: build belum ditandatangani (tanpa sertifikat code signing), jadi SmartScreen/antivirus bisa memperingatkan saat install. Untuk hilangkan peringatan, perlu sertifikat OV/EV dan konfigurasi `win.certificateFile` + `CSC_KEY_PASSWORD`.

## Struktur

```
src/main/main.js        Electron main + IPC + bridge + yt-dlp
src/main/manager.js     antrean, persistensi, statistik, task video
src/main/segmented.js   engine HTTP segmented + probe + resume
src/main/limiter.js     token bucket untuk speed limit
src/main/bridge.js      server lokal untuk ekstensi browser
src/main/ytdlp.js       download/probe yt-dlp
src/preload/preload.js  contextBridge API
src/renderer/           UI (HTML/CSS/JS vanilla)
extension/              ekstensi browser MV3
scripts/make-icon.js    generator ikon (tanpa dependency)
test/                   engine, bridge, yt-dlp, smoke/E2E
```

## Roadmap

- Kategori, scheduler, batch URL, mirror/failover.
- Auto-update (electron-updater) + code signing.
- dukungan ffmpeg otomatis untuk format video-only.

Proyek ini implementasi mandiri. Tidak memakai kode, nama, ikon, atau aset IDM.
