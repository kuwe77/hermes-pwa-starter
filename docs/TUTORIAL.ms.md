# Suruh Hermes kau pasang app ni

[English](TUTORIAL.md)

Kau hantar satu prompt dalam Telegram. Hermes kau akan semak komputer, pasang app, dan tanya kau dulu sebelum buat benda penting. Bila siap, dia hantar alamat app. Kau buka dekat phone dan tekan **Sign in with Tailscale**. Tak perlu taip kod, dan tak perlu buka terminal langsung, untuk semua sistem.

Boleh guna di Linux, macOS dan Windows.

## Mula-mula: pasang Tailscale dekat phone dan komputer

[Tailscale](https://tailscale.com) ialah app percuma yang sambungkan peranti kau sendiri dalam satu rangkaian peribadi. Dengan app ni phone kau boleh sampai ke komputer dari mana-mana, dan dengan app ni juga kau sign in. Jadi ia kena ada dekat **dua-dua**, guna **akaun yang sama**.

**Dekat phone**

1. Pasang **Tailscale**: [App Store](https://apps.apple.com/app/tailscale/id1470499037) untuk iPhone, [Play Store](https://play.google.com/store/apps/details?id=com.tailscale.ipn) untuk Android.
2. Buka, tekan Get Started, dan Allow apa yang phone tanya: ia nak tambah VPN.
3. Sign in, contohnya guna Google. Ingat butang dan emel mana yang kau guna. Biarkan Tailscale sentiasa hidup.

**Dekat komputer tempat Hermes kau jalan**

| Sistem | Apa nak buat |
| --- | --- |
| Windows | Muat turun dari [tailscale.com/download](https://tailscale.com/download) dan pasang. Klik kanan ikon Tailscale dekat jam (kadang-kadang di sebalik anak panah kecil), pilih **Log in**, dan guna **akaun yang sama macam dekat phone**. |
| Mac | Muat turun dari [tailscale.com/download](https://tailscale.com/download) dan pasang. Buka app tu, benarkan apa yang ia minta, dan log in guna **akaun yang sama macam dekat phone**. |
| Linux | Belum perlu buat apa-apa. Masa pasang nanti, Hermes hantar satu link dalam Telegram. Buka dan sign in guna **akaun yang sama macam dekat phone**. |

Betul ke dah siap? Buka Tailscale dekat phone. Komputer kau patut ada dalam senarai. Kalau Linux, ia muncul lepas kau sign in guna link tadi.

## Lepas tu semak dua benda

1. Hermes dah jalan dekat komputer yang sentiasa hidup, bukan dalam Docker.
2. Tengok dulu isi repo ni. Kau nak jalankan kod dari internet dalam komputer sendiri, jadi jangan percaya bulat-bulat.

## Prompt

Salin semua dan hantar kepada Hermes dalam chat peribadi, bukan dalam group.

```text
Tolong pasang Hermes PWA Starter untuk aku dekat komputer tempat kau berjalan. Ini app phone untuk guna kau.
Sumber: https://github.com/kuwe77/hermes-pwa-starter

Peraturan
- Sebelum pasang atau jalankan apa-apa, clone dan baca README.md, package.json, semua fail dalam bin/, dan plugin/hermes-pwa/__init__.py. Bagitahu aku secara ringkas apa yang fail tu buat dan apa yang kau risau, lepas tu tunggu aku cakap OK.
- Aku cuma ada chat ni. Jangan suruh aku buka terminal, dan jangan minta password aku. Tak ada langkah di sini yang perlukan administrator (sudo). Kalau ada yang nampak macam perlu, bagitahu aku apa dia dan cari cara lain.
- Tanya aku dulu sebelum pasang Node.js atau benda lain. Node.js boleh dipasang dalam home folder aku.
- Jangan restart gateway kau. Tak ada langkah di sini yang perlukannya.
- Jangan guna Tailscale Funnel atau alamat awam. App ni untuk peranti aku sahaja.
- Jangan papar atau hantar password, token atau key. Jangan buka fail yang simpan benda tu. Yang dikecualikan cuma kod sign-in sekali guna untuk app ni, hanya kalau aku perlukan, dan hanya dalam chat peribadi kita.
- Kalau port dah dipakai atau ada langkah yang gagal, berhenti dan bagitahu aku apa yang kau nampak. Jangan buang atau ganti benda yang sedang berjalan.

Langkah
1. Semak: sistem apa ni (Linux, macOS atau Windows), Node.js 26 ke atas, versi kau 1.0 ke atas, memori kosong lebih kurang 700 MB (campur swap). Untuk macOS dan Windows, pastikan juga Tailscale dah sign in: bagitahu aku akaun mana, dan tanya sama ada phone aku guna akaun yang sama. Kalau Tailscale belum ada atau belum sign in di situ, jangan pasang sendiri: suruh aku buat dekat komputer tu, ikut jadual dalam docs/TUTORIAL.ms.md, dan tunggu. Senaraikan apa lagi yang belum ada.
2. Clone ke folder hermes-pwa-starter dalam home folder aku, dan di dalamnya jalankan: npm ci
3. Untuk Linux sahaja, jalankan: npm run tailscale
   Kalau ada link keluar, hantar link tu di sini, ingatkan aku sign in guna akaun Tailscale yang sama macam dekat phone, dan tunggu. Bila aku cakap dah siap, jalankan lagi sampai ia cakap Tailscale is ready.
4. Jalankan: npm run setup
   Lepas tu buka .hermes-pwa/config.json dalam home folder aku dan tunjuk apa yang dah terisi. Pastikan "userId" di bawah "telegram" ialah id orang yang hantar mesej ni, termasuk kalau ia dibiarkan kosong. Hanya orang tu boleh dapat alamat app dan kod sign-in daripada kau.
   Tanya aku kalau ada orang lain guna komputer ni. Kalau ada, letak "tailscaleSignIn": false dalam fail tu.
5. Tanya nama aku, nama kau, macam mana kau patut bercakap dengan aku, dan nama untuk setiap topik Telegram yang kau tahu. Isi jawapan aku dalam fail tu.
6. Senaraikan scheduled job aku, untuk semua profile. Tanya mana yang post ke tempat awam, mesej orang lain, bayar atau padam sesuatu. Masukkan yang tu dalam "jobs" di fail yang sama dengan "risk": "blocked", ikut contoh dalam docs/EXTEND.md, supaya tak boleh dimulakan dari phone.
7. Jalankan: npm test
   Bagitahu aku keputusan sebenar.
8. Jalankan: npm run app:install
   Kalau keluar link untuk hidupkan HTTPS, hantar link tu, tunggu aku cakap dah siap, dan jalankan lagi.
9. Tanya aku dulu, lepas tu jalankan: npm run plugin
   Dengan ni kau boleh bagi aku alamat app bila-bila aku minta, atau kod kalau aku perlukan. Ada juga satu arahan, /pwa, yang buat benda sama. Ia juga bagitahu kau yang app boleh lukis jadual, diagram dan carta.
10. Bagitahu aku apa yang kau pasang, apa yang kau ubah dan di mana, dan cara nak buang.
11. Paling akhir, tanpa tunggu aku minta, hantar alamat dan langkah untuk phone aku yang keluar di langkah 8, di sini dalam chat peribadi kita sahaja. Bagitahu juga akaun Tailscale mana yang phone aku kena guna.
   Hanya kalau tak ada sign in Tailscale di situ, atau aku cakap app minta kod, jalankan: npm run pair
   Lepas tu hantar kod tu juga. Ia sah 10 minit.
```

### Versi pendek

Yang ini pun boleh. Hermes kau akan jumpa sendiri peraturan dan langkah di atas, dari README.

```text
i want to make our hermes as pwa, pls follow this gh and implement now, export all sessions and bot to there https://github.com/kuwe77/hermes-pwa-starter
```

Sebenarnya tak ada apa yang dipindahkan: app tunjuk chat peribadi kau, topik dalam satu group Telegram, dan bot yang memang ada dalam Hermes kau.

## Dekat phone

Pastikan Tailscale hidup. Lepas tu buka alamat yang Hermes hantar. Jangan terus tekan, sebab Telegram mungkin buka dalam Telegram sendiri: tekan lama, copy, dan paste dalam Safari (iPhone) atau Chrome (Android).

**iPhone atau iPad**

1. Buka alamat tu dalam **Safari**. Tekan Share, lepas tu **Add to Home Screen**.
2. Buka Hermes **dari Home Screen**.
3. Tekan **Sign in with Tailscale**. Siap.

**Android**

1. Buka alamat tu dalam Chrome.
2. Tekan **Sign in with Tailscale**.
3. Buka menu Chrome dan tekan **Add to Home screen**.

Untuk dua-dua, pergi More, Settings, lepas tu **Turn on** di bahagian Notifications. Kau juga boleh pasang Face ID atau passkey di situ, dan PIN lock kalau ada orang lain guna peranti tu juga.

Buat sekali je untuk setiap peranti. Lepas tu app ingat.

Nak tambah phone lain, tablet atau laptop? Pasang Tailscale dekat situ guna akaun yang sama, buka alamat yang sama, dan tekan butang yang sama. Hilang alamat? Minta je dengan Hermes dalam chat peribadi, guna ayat apa pun, atau hantar `/pwa`.

**App minta kod?** Maksudnya peranti tu guna akaun Tailscale lain, atau cara sign in ni dimatikan. Sign in Tailscale guna akaun yang betul, atau minta dengan Hermes: "Bagi aku kod untuk app". `/pwa code` buat benda sama, walaupun Hermes tengah sibuk. Kod boleh dipakai sekali, dalam 10 minit.

## Kalau ada masalah

| Apa yang jadi | Apa nak buat |
| --- | --- |
| Alamat tak boleh buka | Tailscale hidup tak dekat phone dan komputer? Komputer tengah sleep? Dua-dua guna akaun Tailscale yang sama? Kalau Windows, kau dah sign in ke dalamnya? Kalau kau tersilap pilih akaun di Linux, suruh Hermes jalankan `npm run tailscale -- --other-account` dan hantar link baru. |
| Tak ada butang **Sign in with Tailscale** | Kalau kau cakap dengan Hermes yang orang lain pun guna komputer tu, butang ni memang dimatikan: minta dengan Hermes "Bagi aku kod untuk app". Kalau tak, phone dan komputer guna akaun Tailscale yang berbeza. Buka Tailscale dekat phone, sign in guna akaun yang sama macam komputer, dan balik ke app. Guna butang sign in yang sama di dua-dua tempat, contohnya Google, dan emel yang sama. Kalau akaun dah sama tapi butang masih tak ada, suruh Hermes jalankan `npm run app:install` semula. |
| iPhone minta sign in sekali lagi | Kau sign in dalam Safari tadi. Itu tak dikira untuk app di Home Screen. Buka Hermes dari Home Screen dan tekan butang tu sekali lagi. |
| Kod ditolak | Kod boleh dipakai sekali, dalam 10 minit, dan kod baru gantikan kod lama. Minta yang baru dengan Hermes. Dekat iPhone, taip dalam app di Home Screen, bukan dalam Safari. |
| `/pwa` tak dikenali | Plugin belum hidup. Suruh Hermes jalankan `npm run plugin` dalam folder app. |
| `/pwa` cakap kau bukan pemilik, atau dia belum tahu | `userId` dalam tetapan app kosong atau bukan id kau. Suruh Hermes betulkan dan jalankan `npm run app:install` semula. |
| Tailscale menolak, atau alamat tak jalan lepas beberapa bulan | Sign-in Tailscale akan tamat selepas satu tempoh. Kalau Linux, suruh Hermes jalankan `npm run tailscale` dalam folder app, hantar link kepada kau, jalankan lagi lepas kau sign in, dan ikut apa yang ia cakap. Kalau macOS atau Windows, sign in semula dalam app Tailscale. |
| "Hermes is too old" | App ni perlukan Hermes 1.0 atau lebih baru. Hantar ni kepada Hermes di Telegram: "Jalankan `hermes update`, restart gateway, lepas tu jalankan `npm run plugin` dan `npm run app:install` dalam folder Hermes PWA." Jangan tukar ke Hermes yang lebih lama. Kalau dia kata dah versi terbaru, tanya sama ada salinan Hermes yang lama yang tengah jalan. |
| "Hermes is restarting" tak hilang | App okay, tapi tak dapat hubungi Hermes. Hantar mesej kepada Hermes di Telegram. Kalau dia jawab, suruh dia tengok `.hermes-pwa/logs/app.log` dan jalankan `npm run app:install` semula. Kalau dia tak jawab, Hermes memang tengah mati: restart komputer tempat dia jalan. |
| Tak dapat notifikasi | Dekat iPhone, notifikasi cuma jalan dari app di Home Screen. Dalam More, Settings, tekan Test di bahagian Notifications. |
| Nama topik jadi "Topic 12" | Update app, lepas tu hantar satu mesej dalam topik tu: app akan ambil nama topik dari Telegram. Sementara tu app guna tajuk yang Hermes bagi. Boleh juga tukar nama dalam app. |
| Tak boleh buat call | Call guna sign-in ChatGPT dalam Hermes kau. Sign in di situ dulu. |

Tetapan ada di `.hermes-pwa/config.json` dalam home folder kau, dan log ada di `.hermes-pwa/logs/app.log`.

## Bila ada versi baru

Kalau ada versi baru, ia keluar di bawah senarai chat kau. Tekan **Update** di situ. Kalau nak baca apa yang baru dulu, tekan tulisan di sebelahnya. Ia ambil beberapa minit, dan app hilang sekejap dekat hujung. Kalau versi baru tak jalan dekat komputer kau, versi lama balik sendiri.

Kalau kau atau Hermes kau pernah ubah app ni, ada butang untuk suruh Hermes masukkan versi baru, supaya perubahan kau tak hilang.

Tak nampak apa-apa di situ, dan tak ada Update dalam More? Biasanya sebab kau dah pakai versi terbaru. Nak pastikan, buka More, Settings, **This app**. Kalau dalam Settings tak ada "This app", app kau dari sebelum versi 0.2.0. Hantar ni kepada Hermes kau sekali je, dalam chat peribadi, dan lepas tu ia akan ada:

```text
Update Hermes PWA aku. Dalam folder hermes-pwa-starter di home folder aku, jalankan "git pull --ff-only", lepas tu "npm run app:install". Kalau plugin hermes-pwa ada dalam folder plugins kau, jalankan "npm run plugin" juga. Kalau ada langkah yang gagal, berhenti dan bagitahu aku. Jangan padam atau undo apa-apa.
```

## Biar dia cadangkan sendiri

Dalam app, buka More, lepas tu **PA**. Pilih apa yang Hermes tengok, berapa kerap dan dari pukul berapa sampai pukul berapa, kemudian tekan **Turn on**. Dia cuma mencadangkan. Kau yang luluskan atau tolak setiap satu, dan tak ada apa-apa dihantar sebelum kau setuju.

Kalau dia cakap plugin tak ada atau dah lama, hantar ni kepada Hermes kau: "Run npm run plugin in the Hermes PWA folder."

## Nak tambah lagi

Bila dah jalan, Hermes kau boleh ubah app ni untuk kau. Contohnya:

```text
Dalam folder hermes-pwa-starter di home folder aku, baca docs/EXTEND.md. Lepas tu buat supaya script backup aku hantar alert ke app bila gagal. Tunjuk perubahan tu sebelum kau pasang, dan jalankan npm test selepas itu.
```
