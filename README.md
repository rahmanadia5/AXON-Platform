# Axon Platform

Aplikasi kasir, stok & gudang buat Axon Coffee (gerobak + inhouse bimbel). Next.js, bisa di-install di HP (PWA).

## Status sekarang
- **Kasir**: login username + PIN, buka/tutup shift, harga per lokasi & tipe pembeli, diskon, Tunai/QRIS/Kasbon, poin inhouse, stamp gerobak, void + alasan, target harian, setoran & selisih kas, lapor masalah.
- **Stok & gudang**: stok per lokasi (otomatis kepotong dari resep), kirim/balik stok, opname, waste, pengajuan pembelian → approve → bayar → terima, restock dari lokasi, resep & HPP otomatis, peringatan stok tipis & kadaluarsa.
- **Data masih disimpan lokal di browser** (`lib/local-db.js`). Tiap HP/laptop punya data sendiri. Nanti diganti database server (draft skema Supabase ada di riwayat diskusi) tanpa ubah layar.
- Menu, harga, bahan, dan resep diambil dari spreadsheet "[2026] Formula Menu Axon" dan pricelist di "[2026] Laporan Sales Axon" (`data/`). Stok awal masih contoh.

Akun awal: `nadia` / PIN `0000` (owner); `atar`, `fakhri`, `dafi`, `riefky` / PIN sementara `1234`. Ganti PIN di Stok → Akun & member.

## Jalanin lokal
```bash
npm install
npm run dev
```
Buka http://localhost:3000.

## Ganti nama aplikasi
Set env `NEXT_PUBLIC_APP_NAME` di Vercel, dan ubah `appName` di `data/menu-contoh.json`.

## Struktur
- `app/` halaman Next.js (cuma kerangka, layar dirender `lib/app.js`)
- `lib/app.js` seluruh layar kasir + stok
- `lib/local-db.js` penyimpanan lokal (API mirip Firestore: `doc`, `collection`, `where`, `onSnapshot`)
- `data/` data contoh awal
- `public/` ikon, manifest PWA, service worker (biar tetap kebuka pas offline)
