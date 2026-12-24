# Suruh Hermes kau pasang app ni

[English](TUTORIAL.md)

Kau hantar satu prompt. Hermes kau akan semak Mac, pasang app, dan tanya kau dulu sebelum buat benda penting. Bahagian akhir kau buat sendiri dekat phone.

## Sebelum mula

1. Hermes dah jalan dekat Mac yang sentiasa hidup.
2. [Tailscale](https://tailscale.com/download) ada dekat Mac dan phone, guna akaun yang sama. Dekat halaman admin Tailscale, bahagian DNS, hidupkan MagicDNS dan HTTPS Certificates.
3. Tengok dulu isi repo ni. Kau nak jalankan kod dari internet dalam komputer sendiri, jadi jangan percaya bulat-bulat.

## Prompt

Salin semua dan hantar kepada Hermes dalam chat peribadi, bukan dalam group.

```text
Tolong pasang Hermes PWA Starter untuk aku dekat Mac ni. Ini app phone untuk guna kau.
Sumber: https://github.com/kuwe77/hermes-pwa-starter

Peraturan
- Sebelum pasang atau jalankan apa-apa, clone dan baca README.md, scripts/install.sh, bin/setup.ts, bin/check.ts dan plugin/hermes-pwa/__init__.py. Bagitahu aku secara ringkas apa yang fail tu buat dan apa yang kau risau, lepas tu tunggu aku cakap OK.
- Tanya aku dulu sebelum pasang Node.js, Tailscale atau benda lain dekat Mac ni.
- Tanya aku dulu sebelum restart gateway kau, sebab chat ni akan terputus.
- Jangan guna Tailscale Funnel atau alamat awam. App ni untuk peranti aku sahaja.
- Jangan papar atau hantar password, token atau key. Jangan buka fail yang simpan benda tu.
- Kalau port dah dipakai atau ada langkah yang gagal, berhenti dan bagitahu aku apa yang kau nampak. Jangan buang atau ganti benda yang sedang berjalan.

Langkah
1. Semak: macOS, Node.js 26 ke atas, versi kau 1.0 ke atas, dan Tailscale dah sign in. Senaraikan apa yang belum ada.
2. Clone ke ~/hermes-pwa-starter dan jalankan: npm ci
3. Jalankan: npm run setup
   Lepas tu buka ~/.hermes-pwa/config.json dan tunjuk apa yang dah terisi.
4. Tanya nama aku, nama kau, macam mana kau patut bercakap dengan aku, dan nama untuk setiap topik Telegram yang kau tahu. Isi jawapan aku dalam fail tu. Kalau aku tak guna Telegram, biar kosong.
5. Senaraikan scheduled job aku, untuk semua profile. Tanya mana yang post ke tempat awam, mesej orang lain, bayar atau padam sesuatu. Masukkan yang tu dalam "jobs" di ~/.hermes-pwa/config.json dengan "risk": "blocked", ikut contoh dalam docs/EXTEND.md, supaya tak boleh dimulakan dari phone.
6. Jalankan: npm test
   Bagitahu aku keputusan sebenar.
7. Jalankan: ./scripts/install.sh
   Bagi aku alamat yang keluar.
8. Pilihan, tanya aku dulu: salin plugin/hermes-pwa ke ~/.hermes/plugins/hermes-pwa dan jalankan: hermes plugins enable hermes-pwa
   Plugin ni cuma bagitahu kau yang app boleh lukis jadual, diagram dan carta. Ia mula berfungsi lepas kau restart nanti.
9. Bila aku cakap dah sedia dekat phone, jalankan: npm run pair
   Hantar kod tu dalam chat peribadi kita sahaja. Kod boleh dipakai sekali, dalam masa 10 minit.

Bila siap, bagitahu aku apa yang kau pasang, apa yang kau ubah dan di mana, dan cara nak buang.
```

## Dekat iPhone

1. Hidupkan Tailscale dan buka alamat tu dalam **Safari**.
2. Tekan Share, lepas tu **Add to Home Screen**.
3. Buka Hermes dari Home Screen. Bagitahu Hermes kau dah sedia, dan taip kod yang dia hantar.
4. Pergi More, Settings, **Turn on** di bahagian Notifications, lepas tu **Set up Face ID**.

## Kalau ada masalah

| Apa yang jadi | Apa nak buat |
| --- | --- |
| Alamat tak boleh buka | Tailscale hidup tak dekat phone dan Mac? Mac tengah sleep? |
| Kod ditolak | Kod boleh dipakai sekali, dalam 10 minit. Minta kod baru dan taip dalam app di Home Screen, bukan dalam Safari. |
| "Hermes is restarting" tak hilang | App okay, tapi tak dapat hubungi Hermes. Semak gateway: `hermes gateway status`. |
| Tak dapat notifikasi | Notifikasi cuma jalan dari app di Home Screen. Dalam More, Settings, tekan Test di bahagian Notifications. |
| Nama topik jadi "Topic 12" | Isi nama dalam `topics` di `~/.hermes-pwa/config.json`, atau tukar nama dalam app. |
| Tak boleh buat call | Call guna sign-in ChatGPT dalam Hermes kau. Sign in di situ dulu. |

Log ada di `~/.hermes-pwa/logs/app.log`.

## Nak tambah lagi

Bila dah jalan, Hermes kau boleh ubah app ni untuk kau. Contohnya:

```text
Dalam ~/hermes-pwa-starter, baca docs/EXTEND.md. Lepas tu buat supaya script backup aku hantar alert ke app bila gagal. Tunjuk perubahan tu sebelum kau pasang, dan jalankan npm test selepas itu.
```
