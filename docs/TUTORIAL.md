# Let your Hermes set this up

[Bahasa Melayu](TUTORIAL.ms.md)

You send one prompt in Telegram. Your Hermes checks your computer, installs the app, and asks you before anything that matters. At the end it sends you the address of the app. You open it on your phone and tap **Sign in with Tailscale**. No code to type, and no terminal, on any system.

It works on Linux, macOS and Windows.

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

## Then check two things

1. Hermes is running on a computer that stays on, not inside Docker.
2. Look through this repository. You are about to run code from the internet on your own computer, so do not take our word for it.

## The prompt

Copy all of it and send it to your Hermes in your direct chat, not in a group.

```text
Set up the Hermes PWA Starter for me on the computer you run on. It is a phone app for you.
Source: https://github.com/kuwe77/hermes-pwa-starter

Rules
- Before you install or run anything, clone it and read README.md, package.json, everything in bin/, and plugin/hermes-pwa/__init__.py. Tell me in a few lines what they do and anything that worries you, then wait for my OK.
- I only have this chat. Never ask me to open a terminal, and never ask me for a password. Nothing here needs an administrator (sudo). If something still seems to, tell me what and look for a way without it.
- Ask me before you install Node.js or anything else. Node.js can go in my home folder.
- Do not restart your gateway. Nothing here needs it.
- Never use Tailscale Funnel or any public address. This app is for my own devices only.
- Never print or send me passwords, tokens or keys. Do not open files that hold them. A one-time sign-in code for the app is the only exception, only when I need one, and only in our direct chat.
- If a port is taken or a step fails, stop and tell me what you saw. Do not remove or replace something that is already running.

Steps
1. Check: which system this is (Linux, macOS or Windows), Node.js 26 or newer, your own version 1.0 or newer, about 700 MB of free memory (with swap). On macOS and Windows also that Tailscale is signed in: tell me which account, and ask me whether my phone uses the same one. If Tailscale is missing or signed out there, do not install it yourself: tell me to do it at the computer, as the table in docs/TUTORIAL.md says, and wait. List what else is missing.
2. Clone it to the folder hermes-pwa-starter in my home folder, and in it run: npm ci
3. On Linux only, run: npm run tailscale
   If it prints a link, send me that link here, tell me to sign in with the same Tailscale account as on my phone, and wait. When I say it is done, run it again, until it says that Tailscale is ready.
4. Run: npm run setup
   Then open .hermes-pwa/config.json in my home folder and show me what it filled in. Make sure "userId" under "telegram" is the id of the person sending you this message, also when it was left empty. Only that person gets the app's address and sign-in codes from you.
   Ask me whether anyone else uses this computer. If so, put "tailscaleSignIn": false in that file.
5. Ask me for my name, your name, how you should talk to me, and a name for each Telegram topic you know. Put my answers in that file.
6. List my scheduled jobs, of every profile. Ask me which ones post in public, message other people, pay or delete. Add those to "jobs" in that file with "risk": "blocked", as docs/EXTEND.md shows, so they can never be started from the phone.
7. Run: npm test
   Tell me the result as it is.
8. Run: npm run app:install
   If it prints a link to turn on HTTPS, send me that link, wait until I say it is done, and run it again.
9. Ask me first, then run: npm run plugin
   With it you can give me the app's address whenever I ask, or a code if I need one. It also adds a command, /pwa, that does the same. It also tells you that the app can draw tables, diagrams and charts.
10. Tell me what you installed, what you changed and where, and how to remove it.
11. Last of all, without waiting for me to ask, send me the address and the steps for my phone that step 8 printed, here in our direct chat only. Tell me which Tailscale account my phone has to use.
   Only if it printed no Tailscale sign-in, or I say the app wants a code, run: npm run pair
   Then send me the code too. It works for 10 minutes.
```

### The short one

This works too. Your Hermes finds the rules and steps above by itself, from the README.

```text
i want to make our hermes as pwa, pls follow this gh and implement now, export all sessions and bot to there https://github.com/kuwe77/hermes-pwa-starter
```

Nothing is really exported: the app shows your direct chat, the topics of one Telegram group, and the bots your Hermes already has.

## On your phone

Check that Tailscale is on. Then open the address Hermes sent you. Do not just tap it, because Telegram may open it inside Telegram: press and hold it, copy it, and paste it in Safari (iPhone) or Chrome (Android).

**iPhone or iPad**

1. Open the address in **Safari**. Tap Share, then **Add to Home Screen**.
2. Open Hermes **from the Home Screen**.
3. Tap **Sign in with Tailscale**. Done.

**Android**

1. Open the address in Chrome.
2. Tap **Sign in with Tailscale**.
3. Open the Chrome menu and tap **Add to Home screen**.

On both, go to More, Settings, then **Turn on** under Notifications. You can also set up Face ID or a passkey there, and a PIN lock if someone else uses this device at times.

You do this once on each device. The app remembers it.

Do you want to add another phone, a tablet or a laptop? Put Tailscale on it with the same account, open the same address, and tap the same button. Lost the address? Ask Hermes in your direct chat, in any words, or send `/pwa`.

**Does the app ask for a code?** Then that device is on another Tailscale account, or this way of signing in is off. Sign in to Tailscale with the right account, or ask Hermes: "Give me a code for the app". `/pwa code` does the same, also when Hermes is busy. A code works once, for 10 minutes.

## If something is off

| What you see | What to do |
| --- | --- |
| The address does not open | Is Tailscale on, on both the phone and the computer? Is the computer awake? Do both use the same Tailscale account? On Windows, are you signed in to it? If you picked another account on Linux, ask your Hermes to run `npm run tailscale -- --other-account` and send you the new link. |
| There is no **Sign in with Tailscale** button | If you told Hermes that other people use the computer, the button is off on purpose: ask Hermes "Give me a code for the app". Otherwise the phone and the computer are on different Tailscale accounts. Open Tailscale on the phone, sign in with the account of the computer, and go back to the app. Use the same sign-in button on both, such as Google, and the same email address. If they are the same and the button is still missing, ask your Hermes to run `npm run app:install` again. |
| It asks you to sign in again on iPhone | You signed in in Safari. That does not count for the app on the Home Screen. Open Hermes from there and tap the button once more. |
| The code is refused | It works once, for 10 minutes, and a newer code replaces it. Ask Hermes for a new one. On iPhone, type it in the app on the Home Screen, not in Safari. |
| `/pwa` is not known | The plugin is not on. Ask your Hermes to run `npm run plugin` in the app's folder. |
| `/pwa` says you are not the owner, or that it does not know yet | `userId` in the app's settings is empty or not yours. Ask your Hermes to correct it and run `npm run app:install` again. |
| Tailscale refuses, or the address stops working after some months | A Tailscale sign-in runs out after a while. On Linux, ask your Hermes to run `npm run tailscale` in the app's folder, send you the link, run it again when you have signed in, and do what it says. On macOS and Windows, sign in again in the Tailscale app. |
| "Hermes is too old" | This app needs Hermes 1.0 or newer. Send this to your Hermes in Telegram: "Run `hermes update`, restart the gateway, then run `npm run plugin` and `npm run app:install` in the Hermes PWA folder." Do not go back to an older Hermes. If it says it is up to date already, ask it whether an older copy of Hermes is the one that runs. |
| "Hermes is restarting" does not go away | The app is fine but cannot reach Hermes. Send Hermes a message in Telegram. If it answers, ask it to look at `.hermes-pwa/logs/app.log` and to run `npm run app:install` again. If it does not answer, Hermes itself is off: restart the computer it runs on. |
| No notifications | On iPhone they only work from the Home Screen app. In More, Settings, tap Test under Notifications. |
| Topics are called "Topic 12" | Update the app, then send one message in the topic: the app takes the name Telegram gives it. Until then it shows the title Hermes gave the chat. You can also rename it in the app. |
| Calls are not available | Calls use the ChatGPT sign-in of your Hermes. Sign in there first. |

The settings are in `.hermes-pwa/config.json` in your home folder, and the log is in `.hermes-pwa/logs/app.log`.

## When there is a new version

When a new version is out, it says so at the bottom of your chats. Tap **Update** there. Tap the words beside it first if you want to read what is new. It takes a few minutes, and the app is away for a moment near the end. If the new version does not run on your computer, the old one comes back by itself.

If you or your Hermes changed the app, there is a button to let Hermes bring the new version in instead, so that your changes stay.

Nothing there, and no Update in More? Then you most likely have the newest version. To check, open More, Settings, **This app**. If Settings has no "This app", yours is from before version 0.2.0. Send this to your Hermes once, in your private chat, and it is there from then on:

```text
Update my Hermes PWA. In the hermes-pwa-starter folder in my home folder, run "git pull --ff-only" and then "npm run app:install". If the hermes-pwa plugin is in your plugins folder, run "npm run plugin" too. If a step fails, stop and tell me. Do not delete or undo anything.
```

## Let it suggest things by itself

In the app, open More, then **PA**. Choose what Hermes looks at, how often and between which hours, and press **Turn on**. It only suggests. You approve or reject each one, and nothing is sent before you say yes.

If it says that the plugin is missing or too old, send this to your Hermes: "Run npm run plugin in the Hermes PWA folder."

## Ask for more

Once it runs, your Hermes can change it for you. For example:

```text
In the folder hermes-pwa-starter in my home folder, read docs/EXTEND.md. Then make my backup script send an alert to the app when it fails. Show me the change before you apply it, and run npm test after.
```
