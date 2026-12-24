# Suruh Hermes kau pasang app ni

[English](TUTORIAL.md)

Kau hantar satu prompt dalam Telegram. Hermes kau akan semak komputer, pasang app, dan tanya kau dulu sebelum buat benda penting. Bila siap, dia terus hantar alamat app dan kod sign-in kepada kau. Tak perlu buka terminal, kecuali untuk satu arahan di Linux.

Boleh guna di Linux, macOS dan Windows.

## Sebelum mula

1. Hermes dah jalan dekat komputer yang sentiasa hidup, bukan dalam Docker.
2. [Tailscale](https://tailscale.com/download) ada dekat komputer tu dan dekat phone, guna akaun yang sama. Dekat halaman admin Tailscale, bahagian DNS, hidupkan MagicDNS dan HTTPS Certificates.
3. Untuk Linux sahaja: buka terminal sekali, sebagai user yang jalankan Hermes kau, dan taip `sudo tailscale set --operator=$USER`. Ini benarkan user tu buka alamat peribadi untuk app.
4. Tengok dulu isi repo ni. Kau nak jalankan kod dari internet dalam komputer sendiri, jadi jangan percaya bulat-bulat.

## Prompt

Salin semua dan hantar kepada Hermes dalam chat peribadi, bukan dalam group.

```text
Tolong pasang Hermes PWA Starter untuk aku dekat komputer tempat kau berjalan. Ini app phone untuk guna kau.
Sumber: https://github.com/kuwe77/hermes-pwa-starter

Peraturan
- Sebelum pasang atau jalankan apa-apa, clone dan baca README.md, package.json, semua fail dalam bin/, dan plugin/hermes-pwa/__init__.py. Bagitahu aku secara ringkas apa yang fail tu buat dan apa yang kau risau, lepas tu tunggu aku cakap OK.
- Tanya aku dulu sebelum pasang Node.js, Tailscale atau benda lain, dan sebelum buat apa-apa yang perlukan administrator (sudo).
- Jangan restart gateway kau. Tak ada langkah di sini yang perlukannya.
- Jangan guna Tailscale Funnel atau alamat awam. App ni untuk peranti aku sahaja.
- Jangan papar atau hantar password, token atau key. Jangan buka fail yang simpan benda tu. Yang dikecualikan cuma kod sign-in sekali guna untuk app ni, dan hanya dalam chat peribadi kita.
- Kalau port dah dipakai atau ada langkah yang gagal, berhenti dan bagitahu aku apa yang kau nampak. Jangan buang atau ganti benda yang sedang berjalan.

Langkah
1. Semak: sistem apa ni (Linux, macOS atau Windows), Node.js 26 ke atas, versi kau 1.0 ke atas, memori kosong lebih kurang 700 MB (campur swap), dan Tailscale dah sign in. Senaraikan apa yang belum ada. Kalau Linux, tanya sama ada aku dah jalankan arahan ni, sebab hanya aku yang boleh: sudo tailscale set --operator=$USER
2. Clone ke folder hermes-pwa-starter dalam home folder aku, dan di dalamnya jalankan: npm ci
3. Jalankan: npm run setup
   Lepas tu buka .hermes-pwa/config.json dalam home folder aku dan tunjuk apa yang dah terisi. Pastikan "userId" di bawah "telegram" ialah id orang yang hantar mesej ni, termasuk kalau ia dibiarkan kosong. Hanya orang tu boleh dapat kod sign-in.
4. Tanya nama aku, nama kau, macam mana kau patut bercakap dengan aku, dan nama untuk setiap topik Telegram yang kau tahu. Isi jawapan aku dalam fail tu.
5. Senaraikan scheduled job aku, untuk semua profile. Tanya mana yang post ke tempat awam, mesej orang lain, bayar atau padam sesuatu. Masukkan yang tu dalam "jobs" di fail yang sama dengan "risk": "blocked", ikut contoh dalam docs/EXTEND.md, supaya tak boleh dimulakan dari phone.
6. Jalankan: npm test
   Bagitahu aku keputusan sebenar.
7. Jalankan: npm run app:install
   Bagi aku alamat yang keluar.
8. Tanya aku dulu, lepas tu jalankan: npm run plugin
   Dengan ni kau boleh bagi aku kod sign-in baru bila-bila aku minta, dan ada satu arahan, /pwa, yang buat benda sama. Ia juga bagitahu kau yang app boleh lukis jadual, diagram dan carta.
9. Bagitahu aku apa yang kau pasang, apa yang kau ubah dan di mana, dan cara nak buang.
10. Paling akhir, tanpa tunggu aku minta, jalankan: npm run pair
   Hantar alamat, kod dan langkah untuk phone aku yang keluar tu, di sini dalam chat peribadi kita sahaja. Kod tu sah 10 minit. Kalau aku cakap dah tamat, buat yang baru.
```

## Dekat phone

Hidupkan Tailscale dulu.

**iPhone atau iPad**

1. Buka alamat tu dalam **Safari**. Tekan Share, lepas tu **Add to Home Screen**.
2. Salin kod yang Hermes hantar dalam Telegram.
3. Buka Hermes **dari Home Screen** dan tampal kod tu.

**Android**

1. Buka alamat tu dalam Chrome.
2. Salin kod yang Hermes hantar dalam Telegram, dan tampal dalam app.
3. Buka menu Chrome dan tekan **Add to Home screen**.

Untuk dua-dua, pergi More, Settings, lepas tu **Turn on** di bahagian Notifications. Kau juga boleh pasang Face ID atau passkey di situ.

Kod dah tamat, atau nak tambah phone lain atau komputer? Minta je dengan Hermes dalam chat peribadi: "Bagi aku kod untuk app". Guna ayat apa pun boleh. Kalau Hermes tengah sibuk, hantar `/pwa` dan kod terus sampai.

## Kalau ada masalah

| Apa yang jadi | Apa nak buat |
| --- | --- |
| Alamat tak boleh buka | Tailscale hidup tak dekat phone dan komputer? Komputer tengah sleep? Kalau Windows, kau dah sign in ke dalamnya? |
| Kod ditolak | Kod boleh dipakai sekali, dalam 10 minit, dan kod baru gantikan kod lama. Minta yang baru dengan Hermes. Dekat iPhone, taip dalam app di Home Screen, bukan dalam Safari. |
| `/pwa` tak dikenali | Plugin belum hidup. Suruh Hermes jalankan `npm run plugin` dalam folder app. |
| `/pwa` cakap kau bukan pemilik, atau dia belum tahu | `userId` dalam tetapan app kosong atau bukan id kau. Suruh Hermes betulkan dan jalankan `npm run app:install` semula. |
| Tailscale menolak di Linux | Jalankan `sudo tailscale set --operator=$USER` sekali, lepas tu pasang semula. |
| "Hermes is restarting" tak hilang | App okay, tapi tak dapat hubungi Hermes. Semak gateway: `hermes gateway status`. |
| Tak dapat notifikasi | Dekat iPhone, notifikasi cuma jalan dari app di Home Screen. Dalam More, Settings, tekan Test di bahagian Notifications. |
| Nama topik jadi "Topic 12" | Isi nama dalam `topics` di tetapan app, atau tukar nama dalam app. |
| Tak boleh buat call | Call guna sign-in ChatGPT dalam Hermes kau. Sign in di situ dulu. |

Tetapan ada di `.hermes-pwa/config.json` dalam home folder kau, dan log ada di `.hermes-pwa/logs/app.log`.

## Nak tambah lagi

Bila dah jalan, Hermes kau boleh ubah app ni untuk kau. Contohnya:

```text
Dalam folder hermes-pwa-starter di home folder aku, baca docs/EXTEND.md. Lepas tu buat supaya script backup aku hantar alert ke app bila gagal. Tunjuk perubahan tu sebelum kau pasang, dan jalankan npm test selepas itu.
```
