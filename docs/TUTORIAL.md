# Let your Hermes set this up

[Bahasa Melayu](TUTORIAL.ms.md)

You send one prompt in Telegram. Your Hermes checks your computer, installs the app, and asks you before anything that matters. At the end it sends you the address of the app and your sign-in code. You do not need a terminal, on any system.

It works on Linux, macOS and Windows.

## Before you start

1. Hermes is running on a computer that stays on, not inside Docker.
2. [Tailscale](https://tailscale.com/download) is on your phone and you are signed in.
3. On macOS or Windows, Tailscale is on that computer too, signed in to the same account. On Linux you can skip this: Hermes sets it up and sends you a link. Sign in there with the same account as on your phone.
4. Look through this repository first. You are about to run code from the internet on your own computer, so do not take our word for it.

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
- Never print or send me passwords, tokens or keys. Do not open files that hold them. The app's one-time sign-in code is the only exception, and only in our direct chat.
- If a port is taken or a step fails, stop and tell me what you saw. Do not remove or replace something that is already running.

Steps
1. Check: which system this is (Linux, macOS or Windows), Node.js 26 or newer, your own version 1.0 or newer, about 700 MB of free memory (with swap). On macOS and Windows also that Tailscale is signed in. List what is missing.
2. Clone it to the folder hermes-pwa-starter in my home folder, and in it run: npm ci
3. On Linux only, run: npm run tailscale
   If it prints a link, send me that link here, tell me to sign in with the same Tailscale account as on my phone, and wait. When I say it is done, run it again, until it says that Tailscale is ready.
4. Run: npm run setup
   Then open .hermes-pwa/config.json in my home folder and show me what it filled in. Make sure "userId" under "telegram" is the id of the person sending you this message, also when it was left empty. Only that person can get a sign-in code.
5. Ask me for my name, your name, how you should talk to me, and a name for each Telegram topic you know. Put my answers in that file.
6. List my scheduled jobs, of every profile. Ask me which ones post in public, message other people, pay or delete. Add those to "jobs" in that file with "risk": "blocked", as docs/EXTEND.md shows, so they can never be started from the phone.
7. Run: npm test
   Tell me the result as it is.
8. Run: npm run app:install
   Give me the address it prints. If it prints a link to turn on HTTPS, send me that link, wait until I say it is done, and run it again.
9. Ask me first, then run: npm run plugin
   With it you can give me a new sign-in code whenever I ask, and it adds one command, /pwa, that does the same. It also tells you that the app can draw tables, diagrams and charts.
10. Tell me what you installed, what you changed and where, and how to remove it.
11. Last of all, without waiting for me to ask, run: npm run pair
   Send me the address, the code and the steps for my phone that it prints, here in our direct chat only. The code works for 10 minutes. If I say it ran out, make a new one.
```

## On your phone

Turn on Tailscale first.

**iPhone or iPad**

1. Open the address in **Safari**. Tap Share, then **Add to Home Screen**.
2. Copy the code Hermes sent you in Telegram.
3. Open Hermes **from the Home Screen** and paste the code.

**Android**

1. Open the address in Chrome.
2. Copy the code Hermes sent you in Telegram, and paste it in the app.
3. Open the Chrome menu and tap **Add to Home screen**.

On both, go to More, Settings, then **Turn on** under Notifications. You can also set up Face ID or a passkey there.

Did the code run out, or do you want to add another phone or a computer? Ask Hermes in your direct chat: "Give me the code for the app". Any words will do. If Hermes is busy, send `/pwa` and the code comes at once.

## If something is off

| What you see | What to do |
| --- | --- |
| The address does not open | Is Tailscale on, on both the phone and the computer? Is the computer awake? Do both use the same Tailscale account? On Windows, are you signed in to it? If you picked another account on Linux, ask your Hermes to run `npm run tailscale -- --other-account` and send you the new link. |
| The code is refused | It works once, for 10 minutes, and a newer code replaces it. Ask Hermes for a new one. On iPhone, type it in the app on the Home Screen, not in Safari. |
| `/pwa` is not known | The plugin is not on. Ask your Hermes to run `npm run plugin` in the app's folder. |
| `/pwa` says you are not the owner, or that it does not know yet | `userId` in the app's settings is empty or not yours. Ask your Hermes to correct it and run `npm run app:install` again. |
| Tailscale refuses, or the address stops working after some months | A Tailscale sign-in runs out after a while. On Linux, ask your Hermes to run `npm run tailscale` in the app's folder, send you the link, run it again when you have signed in, and do what it says. On macOS and Windows, sign in again in the Tailscale app. |
| "Hermes is restarting" does not go away | The app is fine but cannot reach Hermes. Send Hermes a message in Telegram. If it answers, ask it to look at `.hermes-pwa/logs/app.log` and to run `npm run app:install` again. If it does not answer, Hermes itself is off: restart the computer it runs on. |
| No notifications | On iPhone they only work from the Home Screen app. In More, Settings, tap Test under Notifications. |
| Topics are called "Topic 12" | Add names under `topics` in the app's settings, or rename them in the app. |
| Calls are not available | Calls use the ChatGPT sign-in of your Hermes. Sign in there first. |

The settings are in `.hermes-pwa/config.json` in your home folder, and the log is in `.hermes-pwa/logs/app.log`.

## Ask for more

Once it runs, your Hermes can change it for you. For example:

```text
In the folder hermes-pwa-starter in my home folder, read docs/EXTEND.md. Then make my backup script send an alert to the app when it fails. Show me the change before you apply it, and run npm test after.
```
