# Hermes PWA Starter

**Your own [Hermes Agent](https://github.com/NousResearch/hermes-agent), as an app on your phone.**

It runs on your Mac, talks to the Hermes you already have, and installs on an iPhone from Safari. No App Store and no server to rent.

[**Let your Hermes set it up**](docs/TUTORIAL.md) · [Versi Bahasa Melayu](docs/TUTORIAL.ms.md) · [Set it up by hand](#set-it-up) · [Make it yours](docs/EXTEND.md)

<p align="center">
  <img src="docs/images/designs.webp" width="860" alt="The chat list on three phones, one for each design: Glass, Common Room and Crew">
</p>

<p align="center"><sub>One app, three designs: Glass, Common Room and Crew. Every picture here is the real app with invented data.</sub></p>

## Hermes asks, you tap, it goes on

<img src="docs/images/approve.gif" width="300" align="right" alt="A chat where Hermes asks to publish a website. A tap on Allow once, then Hermes runs the command and reports back">

When Hermes needs your OK, the question comes to your phone with the exact command it wants to run.

1. You get an alert, even with the app closed.
2. You read what it wants to do and tap **Allow once**, or **Deny**.
3. Hermes carries on, and you see each step as it happens.

If you do not answer, the alert repeats. You choose how often, and when it must stay quiet.

Questions work the same way. Pick one of the answers Hermes offers, or type your own.

<br clear="both">

## What you get

<p align="center">
  <img src="docs/images/chat.webp" width="31%" alt="A chat with a table and a flow chart in the answer">
  <img src="docs/images/today.webp" width="31%" alt="What ran today and what runs next">
  <img src="docs/images/crons.webp" width="31%" alt="A list of scheduled jobs with their next run">
</p>

- **Chats.** Tables, diagrams and charts are drawn, not shown as code. Swipe a message to reply to it.
- **Needs you.** Every question and approval in one place.
- **Today.** What ran, what failed and what comes next.
- **Schedule.** Every job Hermes runs, with its history and its last result. You decide which jobs can never be started from the phone.

<p align="center">
  <img src="docs/images/files.webp" width="31%" alt="Pictures, documents and pages that Hermes made">
  <img src="docs/images/call.webp" width="31%" alt="The call screen with a Start call button">
  <img src="docs/images/usage.webp" width="31%" alt="Tokens used per day and per topic">
</p>

- **Files.** What Hermes made for you. Send it any kind of file too.
- **Calls and voice notes.** Through the ChatGPT sign-in Hermes already has.
- **Usage.** Tokens by day, topic, bot and model.
- **Bots.** See, change, pause or add the bots in your Hermes.

Also in the app: alerts from your own scripts, plugins and the marketplace, Hermes' vault, search through every chat, and Face ID.

It works on a computer as well, with the chats beside the conversation:

<p align="center">
  <img src="docs/images/desktop.webp" width="860" alt="The app in a wide window: the chat list on the left and an open chat on the right">
</p>

## What it is not

This is the frame of the app. It has no workflows in it: no business logic, no sample customers, no preset jobs. You bring your own Hermes, and it shows what your Hermes has.

Telegram is optional. With it, you see your direct chat and group topics in the same sessions. Without it, you start chats in the app. Results of scheduled jobs are then on the Schedule page and do not arrive as cards or alerts.

This is a community project. It is not made or supported by Nous Research.

## How it works

```mermaid
flowchart LR
  phone["Your phone"]
  subgraph mac["Your Mac"]
    app["Hermes PWA"] <-->|"local only"| hermes["Your Hermes<br/>chats, jobs, files"]
  end
  phone <-->|"private, over Tailscale"| app
  app -.->|"voice notes"| voice["ChatGPT"]
  app -.->|"encrypted alerts"| push["Apple or Google push"]
```

The app does not have its own AI. It is a window on the Hermes that is already running, so a chat you start on Telegram goes on in the app, and the other way round.

What your Hermes sends to its own AI provider stays as it is today. The dotted lines are what the app itself sends out, and only when you use them: a voice note goes to ChatGPT to be written down, and an alert goes through Apple or Google to reach your phone. A call connects your phone to ChatGPT directly. The marketplace page reads Hermes' public plugin list.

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
