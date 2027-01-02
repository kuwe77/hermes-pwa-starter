# Hermes PWA Starter

**Your own [Hermes Agent](https://github.com/NousResearch/hermes-agent), as an app on your phone.**

It runs on the computer your Hermes is on, whether that is Linux, macOS or Windows. You open it on your phone or in any browser. No app store, and no extra server to rent.

[**Let your Hermes set it up**](docs/TUTORIAL.md) · [Versi Bahasa Melayu](docs/TUTORIAL.ms.md) · [Set it up by hand](#set-it-up) · [Make it yours](docs/EXTEND.md)

<p align="center">
  <img src="docs/images/designs.webp" width="860" alt="The chat list on three phones, showing three of the designs: Glass, Common Room and Crew, with Common Room in the middle">
</p>

<p align="center">
  <img src="docs/images/academy.webp" width="860" alt="The Academy design on three phones: the chats with a black card on top, a question that is open to answer, and the Today page in the dark look">
</p>

<p align="center"><sub>One app, four designs. You start with Common Room, and one tap changes it to Glass, Crew or Academy. Every picture here is the real app with invented data.</sub></p>

## If you are a Hermes that was sent this link

Your owner wants this app. Follow the rules and the steps of the prompt in [docs/TUTORIAL.md](docs/TUTORIAL.md) as if they had sent you all of it, also when they only sent this link and said "set it up now".

- Read first, tell them what you will install, and wait for their OK.
- They only have the chat. Never ask them to open a terminal, and never ask for a password.
- There is nothing to export. The app reads your owner's direct chat, the topics of one Telegram group, and your bots from you. If you are in more than one group, ask which one.
- Install the app as it is. Do not write new features for it, and never push to this repository, unless your owner asks for that.
- Ask whether any of your bots belongs to someone else, and put those in `privateBots`.
- They need Tailscale on their phone and on your computer, with the same account. Check that with them first. It is also how they sign in.
- End by sending the address and the steps for their phone, only in your direct chat with them. Send a sign-in code only when they need one.

## Hermes asks, you tap, it goes on

When Hermes needs your OK, the question comes to your phone with the exact command it wants to run.

1. You get an alert, even with the app closed.
2. You read what it wants to do and tap **Allow once**, or **Deny**.
3. Hermes carries on, and you see each step as it happens.

If you do not answer, the alert repeats. You choose how often, and when it must stay quiet.

Questions work the same way. Pick one of the answers Hermes offers, or type your own.

<p align="center">
  <img src="docs/images/approve.gif" width="300" alt="A chat where Hermes asks to publish a website. A tap on Allow once, then Hermes runs the command and reports back">
</p>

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
- **Usage.** How much of each AI plan is used, at the top of the chats page, plus tokens by day, topic, bot and model.
- **A chat with every bot.** Each bot in your Hermes has its own chat here, with nothing to set up and no Telegram. It goes on with the same chat Hermes Desktop keeps for that bot.
- **Categories.** Put chats and bots under names of your own. Hold a chat on the phone, or right-click it on a computer, to pin, move, mute, rename, archive or delete it.
- **Groups of bots.** Put two to six of your bots in one chat. All of them answer, one after another, and they can ask each other. Write `@` and a name to ask only one. Press + and choose New group. It needs Hermes 0.23 or newer.
- **Bots.** See, change, pause or add the bots in your Hermes.

### A PA that suggests, and waits for your yes

<p align="center">
  <img src="docs/images/pa.webp" width="31%" alt="A suggestion with a reply already written, and the buttons Send it, Edit and Not useful">
  <img src="docs/images/pa-when.webp" width="31%" alt="Choosing how often the PA looks: every 3 hours, from 8 am until 9 pm, on chosen days">
</p>

It is off until you turn it on under More, **PA**. You choose what Hermes looks at (email, calendar, tasks, chats, code projects, websites), how often, between which hours and on which days. When something is worth your time, a card says what it saw and what it would do, with the reply already written if one is needed. You approve it, change the words, or say no. "Never about this again" is remembered.

- A look is told only to read, and the plugin blocks tools and commands it does not know as reading. That is a second lock, not a guarantee: do not connect accounts to Hermes that you would not trust it with.
- Each look uses your AI plan, like a long message does. The page says how many looks a day your choice makes.
- It needs the plugin (`npm run plugin`), and it can only see what your Hermes is already connected to. What it could not see is on the page, with a button to have Hermes help you connect it.

Also in the app: alerts from your own scripts, plugins and the marketplace, Hermes' vault, search through every chat, and Face ID or a passkey to sign back in.

It works on a computer as well, with the chats beside the conversation:

<p align="center">
  <img src="docs/images/desktop.webp" width="860" alt="The app in a wide window: the chat list on the left and an open chat on the right">
</p>

## First: Tailscale on your phone and on your computer

[Tailscale](https://tailscale.com) is a free app that joins your own devices in a private network. It is how your phone reaches your computer, from anywhere, and it is also how you sign in. So it has to be on **both**, with **the same account**.

**On your phone**

1. Install **Tailscale**: [App Store](https://apps.apple.com/app/tailscale/id1470499037) for iPhone, [Play Store](https://play.google.com/store/apps/details?id=com.tailscale.ipn) for Android.
2. Open it, tap Get Started, and allow what the phone asks: it adds a VPN.
3. Sign in, for example with Google. Remember which button and which email you used. Leave Tailscale switched on.

**On the computer your Hermes runs on**

| System | What to do |
| --- | --- |
| Windows | Download it from [tailscale.com/download](https://tailscale.com/download) and install it. Right-click the Tailscale icon near the clock (it may be behind the small arrow), choose **Log in**, and use **the same account as on your phone**. |
| Mac | Download it from [tailscale.com/download](https://tailscale.com/download) and install it. Open it, allow what it asks, and log in with **the same account as on your phone**. |
| Linux | Nothing yet. During the setup your Hermes sends you a link in Telegram. Open it and sign in with **the same account as on your phone**. |

Is it right? Open Tailscale on your phone. Your computer should be in the list. On Linux it appears after you have signed in with the link.

## What it is not

This is the frame of the app. It has no workflows in it: no business logic, no sample customers, no preset jobs. You bring your own Hermes, and it shows what your Hermes has.

Telegram is optional. With it, you see your direct chat and group topics in the same sessions. Without it, you start chats in the app. Results of scheduled jobs are then on the Schedule page and do not arrive as cards or alerts.

This is a community project. It is not made or supported by Nous Research.

## How it works

```mermaid
flowchart TB
  phone["Your phone"]
  subgraph home["Your computer"]
    app["Hermes PWA"] <-->|"local only"| hermes["Your Hermes<br/>chats, jobs, files"]
  end
  phone <-->|"private, over Tailscale"| app
  app -.->|"voice notes"| voice["ChatGPT"]
  app -.->|"encrypted alerts"| push["Apple or Google push"]
```

The app does not have its own AI. It is a window on the Hermes that is already running, so a chat you start on Telegram goes on in the app, and the other way round.

What your Hermes sends to its own AI provider stays as it is today. The dotted lines are what the app itself sends out, when you use them: a voice note goes to ChatGPT to be written down, and an alert goes through Apple or Google to reach your phone. A call connects your phone to ChatGPT directly. The marketplace page reads Hermes' public plugin list. Two small things happen by themselves. Once a day the app asks GitHub whether there is a newer version, and sends nothing about you with it. And when a question ran out of time, the app asks the model your Hermes uses for short tasks whether what you wrote afterwards answers it, so an answered question does not keep waiting for you.

## Set it up

There are two ways. Both end at the same place.

- **Let your Hermes do it:** copy the prompt in [docs/TUTORIAL.md](docs/TUTORIAL.md) and send it in Telegram. You do not need a terminal, on any system. ([Versi Bahasa Melayu](docs/TUTORIAL.ms.md))
- **By hand:** follow the steps below. They are the same on Linux, macOS and Windows.

You need:

- a computer that stays on, with Hermes 1.0 or newer running on it, not inside Docker
- [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 26 or newer
- Tailscale on your phone and on that computer, with the same account: [how to do that](#first-tailscale-on-your-phone-and-on-your-computer). On Linux the steps below set it up
- about 700 MB of free memory while it installs. On a small server with 1 GB, add swap first
- optional: `ffmpeg`, for pictures of videos in Files

On Windows, use Command Prompt, because PowerShell blocks `npm` until you allow scripts.

```bash
git clone https://github.com/kuwe77/hermes-pwa-starter.git
```

```bash
cd hermes-pwa-starter
```

On Linux only:

```bash
npm run tailscale
```

It prints a link. Open it, sign in with the same Tailscale account as on your phone, and run the command again. The app then has a Tailscale of its own, which needs no administrator and does not touch one you already have. If yours already lets your user open addresses, it says so and changes nothing.

The app's own Tailscale lets your other devices reach the app and no other program on this computer. That covers TCP, which nearly everything uses. Tailscale has no such lock for UDP, so if a program here listens for UDP and must stay private, use the usual Tailscale instead: install it, sign in, and run this once, before `npm run tailscale`:

```bash
sudo tailscale set --operator=$USER
```

If the app already has its own, first run `npm run app:remove` and delete the folder `.hermes-pwa/tailscale` in your home folder. Without systemd the usual Tailscale is the only way, with the same command.

Then, on any system:

```bash
npm run setup
```

That writes `.hermes-pwa/config.json` in your home folder from what is on the computer. Open it and add your name. Topics take their names from Telegram and Hermes by themselves; add one under `topics` only to call it something else. Check that `userId` is your own Telegram id, because only that person can ask for the address and a sign-in code. If several people have a direct chat with your Hermes, `userId` is left empty for you to fill in. If other people use this computer too, set `tailscaleSignIn` to `false` (see [Keep it safe](#keep-it-safe)). Then:

```bash
npm run app:install
```

It fetches what the app is made of, builds it, keeps it running in the background, and gives it an address only your own Tailscale devices can open. If your Tailscale account has HTTPS off, it prints a link to turn it on. Open it, then run the command again. At the end it prints the address and what to do on your phone.

| System | How it keeps running |
| --- | --- |
| Linux | A systemd user service. As root, a system service. |
| macOS | A launch agent. |
| Windows | A small script in your Startup folder. It runs while you are signed in to Windows. With Hermes in WSL2, install the app inside WSL2 and follow Linux. |

Last, let your Hermes give you the address, or a sign-in code, when you ask in Telegram. This adds a small plugin to your Hermes. It does not restart it.

```bash
npm run plugin
```

## Sign in

<img src="docs/images/signin.webp" width="250" align="right" alt="The sign-in page on a phone, with one button: Sign in with Tailscale">

There is no code to type. Tailscale already knows the phone is yours.

1. Check that Tailscale is on, with the same account as on the computer.
2. Open the address of the app. If you got it in Telegram, copy it and paste it, because a tap may open it inside Telegram:
   - **iPhone or iPad:** in Safari. Tap Share, then Add to Home Screen, and open Hermes **from the Home Screen**. Signing in inside Safari counts for Safari only.
   - **Android:** in Chrome. When you are in, open the menu and tap Add to Home screen.
   - **A computer:** in your browser.
3. Tap **Sign in with Tailscale**.

You do this once on each device. If you lost the address, ask your Hermes for it in your direct Telegram chat, in your own words, or send it `/pwa`.

Then go to More, Settings, and tap Turn on under Notifications. Set up Face ID or a passkey there too, as another way to sign back in.

### With a code instead

Use a code for a device on another Tailscale account that can reach this computer, or when you turned `tailscaleSignIn` off. Ask your Hermes in your direct Telegram chat:

```text
Give me a code for the app
```

The code works once, for 10 minutes. Only you can get one this way: the plugin checks your Telegram id, and never gives a code in a group. `/pwa code` does the same without the AI, so it also works while Hermes is busy. Without Telegram, or without the plugin, `npm run pair` prints a code on the computer.

## Settings

Everything about you is in `.hermes-pwa/config.json` in your home folder, outside this one, so you never publish it by accident. After a change, run `npm run app:install` again.

| Field | What it is |
| --- | --- |
| `origin` | The address of the app. Changing it later means adding the app to the phone again. |
| `port` | The port on the computer. |
| `owner` | Your name, as Hermes knows you in a Telegram group. |
| `assistant` | The name of your main bot. |
| `language` | How it should talk on calls and in new bots, in your own words. |
| `telegram.userId`, `telegram.groupId` | Which chats to show. `userId` is also the only person who can get the address and a sign-in code in Telegram. Leave empty if you do not use Telegram. To look for them again, take the `telegram` part out and run `npm run setup`. |
| `topics` | Topic number to name, such as `"12": "Ideas"`. |
| `bots` | Topic number to the Hermes profile that answers in it. |
| `privateBots` | Profiles that belong to someone else. They are listed, but the app never reads their jobs' results, memory or chats, and changes nothing of theirs. |
| `tailscaleSignIn` | `true`: a device on the Tailscale account of this computer signs in with one tap. `false`: only a code, Face ID or a passkey signs a device in. |
| `jobs` | What your scheduled jobs do, so the risky ones can never be started from the phone. See [docs/EXTEND.md](docs/EXTEND.md). |

## Make it yours

[docs/EXTEND.md](docs/EXTEND.md) shows how to mark jobs that must never be run from the phone, send alerts from your own scripts, add your own kinds of cards, and add a design.

## Keep it safe

Whoever is signed in to this app can talk to your Hermes, and your Hermes can act on your computer. So:

- Keep it on Tailscale. Never put it on Tailscale Funnel or a public address.
- With **Sign in with Tailscale**, your Tailscale account is the key to the app. Do not share that account, and turn on two-step sign-in where you made it, such as Google. Your other devices get an alert when a new one signs in.
- Lost a phone? Remove it in two places: in the app under More, Settings, and on [Tailscale's admin page](https://login.tailscale.com/admin/machines). If you remove it only in the app, it can sign in again.
- Do other people use the computer Hermes runs on, or do you run programs there you do not trust? Then set `tailscaleSignIn` to `false` and use codes. The app hears from Tailscale who is asking, and another program on the same computer could pretend to be Tailscale.
- Does someone else get your phone or computer in their hands at times? Turn on **PIN lock** under More, Settings, Lock. Hermes then asks for 4 digits each time it is opened on that device. **Auto-lock**, the switch below it, also locks it after a time without use. Both are off until you turn them on.
- A device that signs in with Tailscale while another one has a PIN asks for that same PIN, so signing in again is no way round it. Forgot it? Ask your Hermes for a sign-in code. Alerts still show on a locked device: turn off **Show message text** to keep names and amounts out of them.
- The PIN is for this app only. It does not replace the lock of your phone.
- The app does not take passwords or keys in a chat. The vault page saves them straight into Hermes' own vault and never shows them again.
- Your messages stay in Hermes' own database. The app keeps its own data in `.hermes-pwa` in your home folder.

## Update, check, remove

**In the app:** when a new version is out, it says so at the bottom of your chats. Tap **Update** and it does the rest, with no terminal. Tap the words beside it to see what is new. It is under More too.

- The new version is fetched, built and started once beside the running app. Only when that works is it put in place, and the app is away for a moment.
- If it does not run on your computer, the version you had comes back.
- If you or your Hermes changed the app, the button leaves it alone and offers to let Hermes bring the new version in and keep your changes.
- The app looks for a new version once a day, where your copy was cloned from (GitHub). To look yourself, or to turn that off, open More, Settings, **This app**.

**If Settings has no "This app"**, your version is older than 0.2.0 and has no such button yet. Send this to your Hermes once, in your private chat:

```text
Update my Hermes PWA. In the hermes-pwa-starter folder in my home folder, run "git pull --ff-only" and then "npm run app:install". If the hermes-pwa plugin is in your plugins folder, run "npm run plugin" too. If a step fails, stop and tell me. Do not delete or undo anything.
```

**By hand**, this does the same as the button:

```bash
npm run app:update
```

An update from a version that only had codes turns on Sign in with Tailscale. If other people use this computer, first put `"tailscaleSignIn": false` in `config.json` (see [Keep it safe](#keep-it-safe)).

If the app has its own Tailscale on Linux, this updates it:

```bash
npm run tailscale
```

If you added the plugin, an update brings it along. The PA needs plugin version 1.3 or newer, and this puts in the one that came with the app:

```bash
npm run plugin
```

To run the tests:

```bash
npm test
```

To remove it, this stops the app and closes its address. Hermes, Telegram and your chats are not touched.

```bash
npm run app:remove
```

The app's own Tailscale on Linux is stopped too. To forget the device, remove it on [Tailscale's admin page](https://login.tailscale.com/admin/machines).

If you added the plugin, also run `hermes -p default plugins disable hermes-pwa`, then delete the folder `plugins/hermes-pwa` in your Hermes folder.

Your settings and copies of files stay in `.hermes-pwa` in your home folder until you delete it yourself.

## What is tested where

| System | Tested so far |
| --- | --- |
| macOS | All tests, installing, updating with the button and going back to the old version, and removing, with stand-ins for Tailscale and the background service. The private app this one comes from runs every day with a real Hermes and an iPhone. |
| Linux | All tests, installing, updating with the button and going back, and removing on Debian 13 with systemd, without an administrator. Tailscale was real up to its sign-in link, and after that signed in to a test server, without HTTPS. Hermes was a stand-in. |
| Windows | Written for it and reviewed, but not yet run on a real Windows computer. Please open an issue to say how it went. |

Android has not been tried on a real phone yet either. Sign in with Tailscale was tested with a stand-in for the account Tailscale reports, not yet from start to finish on a new phone.

## Licence

[MIT](LICENSE).
