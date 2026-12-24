# Let your Hermes set this up

[Bahasa Melayu](TUTORIAL.ms.md)

You send one prompt. Your Hermes checks your Mac, installs the app, and asks you before anything that matters. You do the last part, on the phone.

## Before you start

1. Hermes is running on a Mac that stays on.
2. [Tailscale](https://tailscale.com/download) is on that Mac and on your phone, signed in to the same account. In the Tailscale admin page, under DNS, turn on MagicDNS and HTTPS Certificates.
3. Look through this repository first. You are about to run code from the internet on your own computer, so do not take our word for it.

## The prompt

Copy all of it and send it to your Hermes in your direct chat, not in a group.

```text
Set up the Hermes PWA Starter for me on this Mac. It is a phone app for you.
Source: https://github.com/kuwe77/hermes-pwa-starter

Rules
- Before you install or run anything, clone it and read README.md, scripts/install.sh, bin/setup.ts, bin/check.ts and plugin/hermes-pwa/__init__.py. Tell me in a few lines what they do and anything that worries you, then wait for my OK.
- Ask me before you install Node.js, Tailscale or anything else on this Mac.
- Ask me before you restart your gateway, because that cuts off this chat.
- Never use Tailscale Funnel or any public address. This app is for my own devices only.
- Never print or send me passwords, tokens or keys. Do not open files that hold them.
- If a port is taken or a step fails, stop and tell me what you saw. Do not remove or replace something that is already running.

Steps
1. Check: macOS, Node.js 26 or newer, your own version 1.0 or newer, and Tailscale signed in. List what is missing.
2. Clone it to ~/hermes-pwa-starter and run: npm ci
3. Run: npm run setup
   Then open ~/.hermes-pwa/config.json and show me what it filled in.
4. Ask me for my name, your name, how you should talk to me, and a name for each Telegram topic you know. Put my answers in that file. If I do not use Telegram, leave those fields empty.
5. List my scheduled jobs, of every profile. Ask me which ones post in public, message other people, pay or delete. Add those to "jobs" in ~/.hermes-pwa/config.json with "risk": "blocked", as docs/EXTEND.md shows, so they can never be started from the phone.
6. Run: npm test
   Tell me the result as it is.
7. Run: ./scripts/install.sh
   Give me the address it prints.
8. Optional, ask me first: copy plugin/hermes-pwa to ~/.hermes/plugins/hermes-pwa and run: hermes plugins enable hermes-pwa
   It only tells you that the app can draw tables, diagrams and charts. It starts working after your next restart.
9. When I say I am ready on my phone, run: npm run pair
   Send me the code here, in our direct chat only. It works once, for 10 minutes.

At the end, tell me what you installed, what you changed and where, and how to remove it.
```

## On your iPhone

1. Turn on Tailscale and open the address in **Safari**.
2. Tap Share, then **Add to Home Screen**.
3. Open Hermes from the Home Screen. Tell your Hermes you are ready, and type the code it sends.
4. Go to More, Settings, then **Turn on** under Notifications, then **Set up Face ID**.

## If something is off

| What you see | What to do |
| --- | --- |
| The address does not open | Is Tailscale on, on both the phone and the Mac? Is the Mac awake? |
| The code is refused | It works once, for 10 minutes. Ask for a new one, and type it in the app on the Home Screen, not in Safari. |
| "Hermes is restarting" does not go away | The app is fine but cannot reach Hermes. Check that the gateway is running: `hermes gateway status`. |
| No notifications | They only work from the Home Screen app. In More, Settings, tap Test under Notifications. |
| Topics are called "Topic 12" | Add names under `topics` in `~/.hermes-pwa/config.json`, or rename them in the app. |
| Calls are not available | Calls use the ChatGPT sign-in of your Hermes. Sign in there first. |

The log is in `~/.hermes-pwa/logs/app.log`.

## Ask for more

Once it runs, your Hermes can change it for you. For example:

```text
In ~/hermes-pwa-starter, read docs/EXTEND.md. Then make my backup script send an alert to the app when it fails. Show me the change before you apply it, and run npm test after.
```
