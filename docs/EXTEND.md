# Make it yours

The app reads what your Hermes already has. These are the places to add what only you need.

After any change here, run `npm run app:install` again. Until then the app keeps running the old code and the old settings.

## Jobs that must never be run from the phone

By default every job can be run from the app, after a question. Mark the ones that post in public, message other people, pay or delete, under `jobs` in `~/.hermes-pwa/config.json`. The ids are in `cron/jobs.json` in your Hermes folder, and for your other bots in `profiles/<bot>/cron/jobs.json`. That folder is `~/.hermes` on Linux and macOS, and `%LOCALAPPDATA%\hermes` on Windows.

```json
"jobs": {
  "ab12cd34ef56": { "risk": "blocked", "effect": "Posts to your public account." },
  "0f1e2d3c4b5a": { "risk": "safe", "effect": "Reads the numbers and sends you a report." }
}
```

| `risk` | What it does |
| --- | --- |
| `blocked` | No Run button, and the server refuses it too. |
| `careful` | Can be run, after a question. This is what every job is until you say otherwise. |
| `safe` | The same, but turning it back on after a missed run does not ask first. |

You can still pause and resume a job, except those of a bot in `privateBots`, which are only listed. "Test" never runs a job. It only shows the last saved result again.

## Alerts from your own scripts

Write a small JSON file and send it from the same computer:

```json
{ "id": "backup-2027-01-05", "title": "Backup failed", "body": "The disk is full.", "severity": "bad" }
```

```bash
node scripts/hook-send.ts generic --file alert.json --real
```

| Field | What it does |
| --- | --- |
| `id` | The same id twice is one alert. |
| `title`, `body` | What you read. The body may be Markdown. |
| `severity` | `info` shows quietly. `good`, `warn` and `bad` also notify your phone. |
| `topicId` | Optional: `t:12` puts it in that Telegram topic's chat, `dm` in the direct chat. For a chat of the app itself, take the part after `/t/` in its address and write `:` for `%3A`. |
| `url` | Optional: an https link. |

To send from another program, post the JSON to `http://127.0.0.1:9140/hooks/generic` with two headers. `x-webhook-timestamp` is the time in seconds. `x-webhook-signature-v2` is the hex HMAC-SHA256 of `<timestamp>.<exact body>`, made with the key named `generic` in `~/.hermes-pwa/keys/hooks.json`. Keep that file private.

A program with a payload of its own gets one more entry in `SOURCES` in `server/hooks.ts`. Copy `generic` and fill in all five fields: `name`, `topicId`, `how`, `adapt` (turns the payload into a title and a body) and `sample` (used by the Test button). It signs in the same way, with its own key in `hooks.json`. Text from it is treated as written by a stranger, so links and layout in it are taken out.

Services on the internet cannot reach this app, and that is on purpose. Let a script on your computer fetch from them, or check their signature, and then send the alert.

## Your own cards

A card can carry text, pictures, choices and buttons. This one turns a file into cards you answer. Save it as `server/sources/ideas.ts`:

```ts
import { blank, type Kit, type Source } from './hub.ts';

interface Idea { id: string; title: string; text: string; at: number }

export const ideas = (kit: Kit): Source => ({
  id: 'ideas', name: 'Ideas', kind: 'custom', prefix: 'idea:', watch: [{ dir: 'ideas' }],
  scan: () => kit.json<Idea[]>('ideas/list.json').map((i) => ({
    card: blank({ id: `idea:${i.id}`, source: 'custom', label: 'Idea', topicId: null, title: i.title, body: i.text, state: 'open', needsYou: true, createdAt: i.at, updatedAt: i.at,
      actions: [{ id: 'yes', label: 'Do it', style: 'primary', kind: 'press' }, { id: 'no', label: 'Not useful', style: 'plain', kind: 'press' }] }),
  })),
  press: async ({ key, actionId }) => {
    if (actionId === 'yes') { /* do the work for `key` here */ }
    return { state: 'done', result: actionId === 'yes' ? 'Started' : 'Dropped' };
  },
});
```

Then import it in `server/sources/index.ts` and add it to the list: `const all: Source[] = [crons(kit), ideas(kit)];`

- Paths are inside your Hermes folder, so this reads `ideas/list.json` there. `at` is in milliseconds.
- Give every item its own id. A card you answered stays answered, even while the file still lists it.
- Anything older than 7 days is left out.
- A press runs once, even if the phone sends it twice.
- An answered card gets a green line round it, and a red one if it was turned down. It counts as turned down when `result` is one of the words under `custom` in `shared/rules.ts`, such as `Dropped` above. Add your own there.
- If your code throws, the card shows the error and can be pressed again. If the work may already have happened, return `{ state: 'unknown', result: 'Check it first' }` instead, and the app will not offer it again.

What else a card can hold is in `Card` in `shared/types.ts`:

| Field | What it gives you |
| --- | --- |
| `poll` | Choices to tick. The press arrives with `actionId` `vote` and `input.optionIds`. |
| `reply` | A box to type an answer. The words are in `input.text`. |
| `note` | A box to add something to one button, named by its `actionId`. The words are in `input.text` of that press. |
| `variants` | Several versions of a text to pick from. |
| `edit` | A sheet to change the words before you say yes. |
| `confirm` on a button | A question before the button does anything. |
| `urgent` | Its first alert may come in quiet hours. |

If a card shows text that someone else wrote, pass it through `exact()` from `server/sources/text.ts`. Then it cannot hide words or add links.

## What the PA looks at

The choices on the PA page are the list `WATCH` in `shared/pa.ts`. The plugin has what each one means for Hermes, in `WATCH` in `plugin/hermes-pwa/pa.py`. Add your own in both, under the same `id`, then run `npm run plugin` and `npm run app:install`.

- `plugin/hermes-pwa/readonly.py` decides what a look may use. On the command line only the programs, subcommands and options in its lists `READS` and `OPTIONS` can be used, so a new one has to be added there. Add only what reads, and never turn a list into one of what is forbidden. `tests/pa.test.ts` holds what must stay blocked.
- The words of the scheduled job are `PROMPT` in `server/pa.ts`. Keep anything personal out of them. What is personal belongs in the box "Anything else it should know?" on the page.
- The lock works where Hermes runs its own tools. With the model setting `openai_runtime: codex_app_server`, Codex runs its own instead, and the PA cannot work.
- How often it looks is an ordinary schedule in Hermes. If you change it there, the page shows it.

## A design of your own

A design is a folder in `src/designs/` with its own frame, colours and, if you want, its own pages. Add it to `DESIGNS` in `src/designs/index.tsx`. The shared screens keep working without any change.

Everyone starts with Common Room. To start with another one, change its name in `src/lib/design.ts`, `public/theme.js` and `server/settings.ts`. The app icon is drawn by `node scripts/icons.ts`.

## Working on it

The installed app runs from its own folder, so change a second clone and give it its own data. On Windows, run these in Git Bash:

```bash
git clone ~/hermes-pwa-starter ~/hermes-pwa-dev && cd ~/hermes-pwa-dev && npm ci && npm run build
```

```bash
mkdir -p ~/.hermes-pwa-dev && cp ~/.hermes-pwa/config.json ~/.hermes-pwa-dev/
```

```bash
HERMES_PWA_DATA=~/.hermes-pwa-dev HERMES_PWA_PORT=9141 HERMES_PWA_ORIGIN=http://localhost:9141 node server/index.ts
```

Open `http://localhost:9141` and sign in with a code from `HERMES_PWA_DATA=~/.hermes-pwa-dev npm run pair`. It still talks to your real Hermes. To cut it off as well, point `HERMES_HOME` at an empty folder.

`server/` talks to Hermes and reads its files. `src/` is the app. `shared/types.ts` holds the types both use. Run `npm test` and `npm run typecheck` before you keep a change.

## Giving out a new version

The Update button offers a version only when it has a tag. What is pushed in between reaches nobody by itself.

1. Put the new number in `package.json` and `package-lock.json`: `npm version 0.3.0 --no-git-tag-version`.
2. Say what is new at the top of `CHANGELOG.md`, one line for each point. The app shows these lines. `npm test` checks that the two belong together.
3. Commit, then `git tag v0.3.0`, and push both the branch and the tag.

An update can go back to the version before, and that one then reads the same database. So only add tables and columns, and never rename or remove one.

The button looks at the remote called `upstream` if there is one, and otherwise at `origin`. In a fork, `git remote add upstream https://github.com/kuwe77/hermes-pwa-starter.git` keeps it on this project's versions.
