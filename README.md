# Hermes PWA Starter

A phone app for your own [Hermes Agent](https://github.com/NousResearch/hermes-agent). It runs on your Mac, talks to the Hermes you already have, and installs on an iPhone from Safari. No App Store, no cloud account, no server to rent.

This is the frame of the app. It has no workflows in it: no business logic, no sample customers, no preset jobs. You bring your own Hermes, and it shows what your Hermes has.

- **Chats.** Your Telegram direct chat and group topics, in the same sessions. You can also start chats that live only in the app, so Telegram is optional. Without it, results of scheduled jobs are on the Schedule page and do not arrive as cards or alerts.
- **Needs you.** Questions and approvals from Hermes, answered with a tap.
- **Schedules.** Every job Hermes runs, its history, and a safe replay of its last result.
- **Files.** What Hermes made, in one place. Send it any kind of file.
- **Voice.** Voice notes and live calls, through the ChatGPT sign-in Hermes already has.
- **Alerts.** iPhone notifications, with quiet hours, and repeats when something waits for your OK.
- **Bots, plugins and the vault** of your Hermes, from the phone.
- **Three designs** to switch between.

This is a community project. It is not made or supported by Nous Research.

## Set it up

There are two ways. Both end at the same place.

- **Let your Hermes do it:** copy the prompt in [docs/TUTORIAL.md](docs/TUTORIAL.md) and send it. ([Versi Bahasa Melayu](docs/TUTORIAL.ms.md))
- **By hand:** follow the steps below.

You need:

- a Mac that stays on, with Hermes 1.0 or newer running on it
- [Node.js](https://nodejs.org) 26 or newer
- [Tailscale](https://tailscale.com/download) on the Mac and on the phone, signed in to the same account, with HTTPS certificates turned on in its admin page
- optional: `ffmpeg`, for pictures of videos in Files

```bash
git clone https://github.com/kuwe77/hermes-pwa-starter.git
```

```bash
cd hermes-pwa-starter && npm ci
```

```bash
npm run setup
```

That writes `~/.hermes-pwa/config.json` from what is on your Mac. Open it, add your name and your topic names, then:

```bash
./scripts/install.sh
```

It builds the app, keeps it running in the background, and gives it an address only your own Tailscale devices can open.

## Put it on your iPhone

1. Turn on Tailscale on the phone and open the address in Safari. Tap Share, then Add to Home Screen.
2. On the Mac, run `npm run pair` to get a code. It works once, for 10 minutes.
3. Open Hermes **from the Home Screen** and type the code there. A code typed in Safari signs in Safari, not the app.
4. In the app: More, Settings, Turn on under Notifications, then Set up Face ID.

## Settings

Everything about you is in `~/.hermes-pwa/config.json`, outside this folder, so you never publish it by accident. After a change, run `./scripts/install.sh` again.

| Field | What it is |
| --- | --- |
| `origin` | The address of the app. Changing it later means adding the app to the phone again. |
| `port` | The port on the Mac. |
| `owner` | Your name, as Hermes knows you in a Telegram group. |
| `assistant` | The name of your main bot. |
| `language` | How it should talk on calls and in new bots, in your own words. |
| `telegram.userId`, `telegram.groupId` | Which chats to show. Leave empty if you do not use Telegram. To look for them again, take the `telegram` part out and run `npm run setup`. |
| `topics` | Topic number to name, such as `"12": "Ideas"`. |
| `bots` | Topic number to the Hermes profile that answers in it. |
| `privateBots` | Profiles that belong to someone else. They are listed, but the app never reads their jobs' results, memory or chats, and changes nothing of theirs. |
| `jobs` | What your scheduled jobs do, so the risky ones can never be started from the phone. See [docs/EXTEND.md](docs/EXTEND.md). |

## Make it yours

[docs/EXTEND.md](docs/EXTEND.md) shows how to mark jobs that must never be run from the phone, send alerts from your own scripts, add your own kinds of cards, and add a design.

## Keep it safe

Whoever is signed in to this app can talk to your Hermes, and your Hermes can act on your Mac. So:

- Keep it on Tailscale. Never put it on Tailscale Funnel or a public address.
- Each device pairs once. Remove one you lost under More, Settings.
- The app does not take passwords or keys in a chat. The vault page saves them straight into Hermes' own vault and never shows them again.
- Your messages stay in Hermes' own database. The app keeps its own data in `~/.hermes-pwa`.

## Update, check, remove

```bash
git pull && npm ci && ./scripts/install.sh
```

```bash
npm test
```

To remove it, stop the app and close its address. Hermes, Telegram and your chats are not touched.

```bash
launchctl bootout gui/$UID/local.hermes-pwa; rm ~/Library/LaunchAgents/local.hermes-pwa.plist ~/.hermes-pwa/installed.json
```

```bash
tailscale serve --https=8447 off
```

Use the port from your `origin`. If `tailscale` is not a command on your Mac, write `/Applications/Tailscale.app/Contents/MacOS/Tailscale` instead. If you added the Hermes plugin, also run `hermes plugins disable hermes-pwa`, then delete `~/.hermes/plugins/hermes-pwa`.

Your settings and copies of files stay in `~/.hermes-pwa` until you delete that folder yourself.

## Other systems

Only macOS is tested. On Linux, `npm run build && npm start` under your own service manager may work, but nobody has checked it.

## Licence

[MIT](LICENSE).
