/** The contract between the server and the app. Both sides import from here and nowhere else. Times are epoch ms. */

import type { Lock } from './lock.ts';
import type { Re } from './reply.ts';
/** `pa` is the PA's own chat. In a list it opens the PA page. */
export type TopicKind = 'topic' | 'dm' | 'app' | 'pa' | 'bot' | 'group';
export type TurnState = 'idle' | 'queued' | 'working' | 'waiting';

export interface Topic {
  /** Stable: `t:<threadId>` for a Telegram topic, `dm` for the direct chat, `app:<sessionId>` for a chat made here, `bot:<name>` for the one chat with another bot, `group:<room>` for one with several. */
  id: string;
  kind: TopicKind;
  threadId: string | null;
  name: string;
  /** Accent kept for the API; the app itself does not tint by topic. */
  color: string;
  sessionId: string | null;
  /** The bot (Hermes profile) that answers in this topic, when config.json names one. */
  lockedTo: string | null;
  model: string | null;
  turn: TurnState;
  turnStartedAt: number | null;
  unread: number;
  openCards: number;
  last: { role: 'you' | 'assistant' | 'card'; text: string; at: number } | null;
  /** How far Hermes' own list for the running turn has come. Travels with `turn`, so the two always agree. */
  plan?: LiveTurn['plan'];
  /** The newest file Hermes or a job left here, so a list can open it straight away. */
  file?: { id: string; name: string; kind: string; mime: string; at: number } | null;
  pinned: boolean;
  muted: boolean;
  /** Messages are saved without asking Hermes to reply. */
  notesOnly: boolean;
  /** The category it was put in, by id. */
  category: string | null;
  /** Not on the list: put in the archive, or taken off it until something new comes in. */
  away: 'archived' | 'removed' | null;
  /** Who answers, when that is not the main bot. */
  bot: { id: string; role: string; paused: boolean } | null;
  /** Who is in it, when it is a group. */
  group?: { members: GroupMember[] } | null;
}
/** `id` is the bot's own chat (`bot:<name>`, or `dm` for the main one). `handle` is what an @ calls it by. */
export interface GroupMember { id: string; name: string; handle: string; paused: boolean; /** Not in Hermes any more, but it keeps its place until taken out. */ gone?: boolean }
/** A bot that can be put in a group, or why it cannot be right now. */
export interface GroupSeat { id: string; bot: string; name: string; role: string; can: boolean; paused: boolean }
/** `why`: `old` Hermes has no groups, `off` it has them but they are not running, `wait` it has not answered yet. */
export interface GroupSetup { ok: boolean; why: 'old' | 'off' | 'wait' | null; bots: GroupSeat[] }
/** A name the owner sorts chats under. */
export interface Category { id: string; name: string }

export interface MediaItem {
  /** `file` ids resolve at /api/files/:id/raw. */
  fileId: string;
  kind: 'image' | 'video' | 'audio' | 'document';
  name: string;
  mime: string;
  size: number | null;
  missing?: boolean;
}

export interface ToolStep { id: string; name: string; label: string; startedAt: number; ms: number | null; error: boolean }

export interface Message {
  id: string;
  topicId: string;
  role: 'you' | 'assistant' | 'system';
  text: string;
  /** Who wrote it, in a group. `id` is that bot's own chat. */
  by?: { id: string; name: string };
  at: number;
  media: MediaItem[];
  /** The message it answers. */
  re?: Re;
  via: 'telegram' | 'app' | 'voice' | 'cron';
  failed?: boolean;
  /** Present on a message that was sent from here and is not in Hermes' history yet. */
  clientId?: string;
  /** Other messages of ours that went out in this one, by their `clientId`. */
  also?: string[];
  /** `held`: it goes out once the bots of a group are done. */
  delivery?: 'sending' | 'queued' | 'held' | 'sent' | 'failed';
  steps?: ToolStep[];
}

/** `custom` is for cards of your own: give them a `label` and add a source in server/sources. */
export type CardSource = 'question' | 'approval' | 'cron' | 'event' | 'pa' | 'custom';
/** `unknown`: the press was sent but nothing confirmed it. Never retried automatically. */
export type CardState = 'open' | 'working' | 'done' | 'failed' | 'unknown' | 'late' | 'closed' | 'info';

export interface CardAction {
  id: string;
  label: string;
  style: 'primary' | 'plain' | 'danger';
  kind: 'press' | 'url' | 'reply';
  url?: string;
  /** Plain sentence shown before the action runs, naming what it will do. */
  confirm?: string;
  /** The press needs one of these first; the picked id goes along as its only option. */
  pick?: { title: string; options: { id: string; label: string; detail?: string }[] };
}
export interface Poll { question: string; options: { id: string; label: string; detail?: string; exclusive?: boolean }[]; multi: boolean; vote: string[] | null }

export interface Card {
  id: string;
  source: CardSource;
  topicId: string | null;
  title: string;
  /** Markdown. */
  body: string;
  media: MediaItem[];
  /** Versions of one text to pick from, shown one at a time. */
  variants?: { id: string; label: string; body: string; actionId?: string }[];
  actions: CardAction[];
  poll?: Poll;
  /** The card takes a typed answer. `sends` means the text goes out as soon as it is submitted. */
  reply?: { actionId: string; placeholder: string; sends: boolean };
  /** Words of their own can go along with one button. They arrive as `input.text` of that press. `label` and `confirm` replace the button's own once something is typed, `text` is what the box starts with. */
  note?: { actionId: string; placeholder: string; label?: string; confirm?: string; text?: string };
  /** Its first alert may come in quiet hours. */
  urgent?: boolean;
  /** What sort of thing it is, when the source has several. */
  label?: string;
  /** The draft can be rewritten in place. `text` is the draft as plain text. */
  edit?: { actionId: string; text: string };
  state: CardState;
  /** Outcome in plain words, e.g. "Scheduled for 7:10 pm". */
  result: string | null;
  needsYou: boolean;
  /** Hermes stops waiting at this time; the card stays answerable after it. */
  liveUntil: number | null;
  snoozedUntil: number | null;
  link?: { label: string; url: string };
  createdAt: number;
  updatedAt: number;
  test?: boolean;
}

export type TimelineItem = { type: 'message'; at: number; message: Message } | { type: 'card'; at: number; card: Card } | { type: 'event'; at: number; event: HookEvent };
export interface TimelinePage { items: TimelineItem[]; before: number | null }
/** One stretch of a topic between two fresh starts. */
export interface TopicSession { id: string; title: string | null; startedAt: number; lastAt: number; count: number; current: boolean }
export interface SearchHit { sessionId: string; topicId: string | null; topicName: string | null; messageId: string; at: number; role: 'you' | 'assistant'; snippet: string }

export interface LiveTurn { topicId: string; state: TurnState; startedAt: number | null; draft: string; steps: ToolStep[]; note: string | null; /** Hermes' own list for this turn, when it keeps one. */ plan?: { done: number; total: number } | null; group?: GroupTurn | null }
/** What the bots of a group are doing. `rest`: they stopped at the most answers in a row and can go on. `stuck`: answers that never came back. */
export interface GroupTurn { who: { id: string; name: string; doing: string | null }[]; rest: boolean; stuck: { task: string; name: string; again: boolean; skip: boolean }[] }

export type CronRisk = 'safe' | 'careful' | 'blocked';
export interface Cron {
  id: string; bot: string; name: string; schedule: string; topicId: string | null; deliver: string; enabled: boolean;
  nextAt: number | null; lastAt: number | null; lastStatus: 'ok' | 'error' | 'running' | null; lastError: string | null;
  /** What running it now would do, in one plain sentence. */
  effect: string; risk: CronRisk; script: string | null;
  deliverTo: 'chat' | 'none';
}
export interface CronRun { id: string; cronId: string; cronName: string; startedAt: number; ms: number | null; status: 'ok' | 'error' | 'running' | 'missed'; silent: boolean; preview: string }

export type EventSeverity = 'info' | 'good' | 'warn' | 'bad';
export interface HookEvent { id: string; source: string; type: string; title: string; body: string; url: string | null; severity: EventSeverity; topicId: string | null; at: number; test: boolean }
export interface HookSource { id: string; name: string; how: string; lastAt: number | null; count7d: number; health: 'ok' | 'quiet' | 'problem' | 'off'; /** false: nothing real can reach the app from it yet. */ connected: boolean; note: string; path: string | null }

export interface FileItem { id: string; name: string; kind: 'image' | 'video' | 'audio' | 'document' | 'page' | 'diagram' | 'link'; mime: string; size: number | null; topicId: string | null; topicName: string | null; origin: 'assistant' | 'you' | 'cron' | 'link'; at: number; missing: boolean; url: string | null; saved: boolean }

export interface Bot {
  id: string; name: string; role: string; model: string; provider: string; skills: number; isMain: boolean; /** Belongs to someone else: listed, never opened or changed. */ locked: boolean;
  state: 'on' | 'paused' | 'off'; lastActiveAt: number | null; tokens30d: number; turns30d: number; accent: string; avatar: string | null;
}

/** Something in Hermes' vault, as far as anyone is shown: never a password or a code key. */
export interface VaultItem { id: string; kind: 'login' | 'payment' | 'address'; label: string; site: string | null; username: string | null; /** Hermes can make its sign-in codes. */ code: boolean; at: string; more: string }

export interface Device { id: string; name: string; createdAt: number; lastSeenAt: number; current: boolean; push: boolean; passkey: boolean }

export interface Settings {
  quietFrom: string | null; quietTo: string | null;
  /** Show message text on the lock screen. On by default; off keeps names and amounts off it. */
  previews: boolean;
  notifyReplies: 'always' | 'long' | 'never';
  notifyCrons: boolean; notifyEvents: boolean;
  /** An alert when a scheduled job sends a report. */
  notifyReports: boolean;
  /** Minutes after the first alert at which an unanswered item alerts again. */
  ladder: number[];
  theme: 'auto' | 'light' | 'dark';
  /** Which of the app's designs is on. The app falls back to its first one for a name it does not know. */
  design: string;
  /** Which head each chat and bot was given, by id. A head once given stays. */
  heads?: Record<string, string>;
  /** In the order they stand in. */
  categories: Category[];
  voice: string;
  transcriber: 'chatgpt' | 'local';
  confirmVoiceNotes: boolean;
  /** Ask once a day whether there is a newer version of this app. */
  updates: boolean;
}

/** A Hermes plugin that is on the computer. */
export interface Plugin {
  key: string; name: string; about: string; version: string; on: boolean;
  /** `market` came from Hermes' reviewed catalog, `own` was made or added by hand on the computer. */
  from: 'market' | 'own' | 'builtin';
  /** A newer one is out. The number is known only for marketplace plugins. */
  update: boolean; next: string;
  /** Something newer is out, but Hermes does not review it, so it is updated on the computer. */
  outside: boolean;
  /** Why it cannot be turned off here, if so. */
  fixed: string;
}
export type PluginTier = 'official' | 'verified' | 'community';
export interface MarketItem { name: string; title: string; about: string; by: string; tier: PluginTier; kind: string; /** The plugin on the computer that came from this one. */ have: string | null }
export interface MarketPlugin extends MarketItem { version: string; sha: string; repo: string; needs: string[]; issues: string[]; tools: number; /** Why it cannot be added from here, if so. */ no: string }
/** Something slow being done to a plugin. It stays until they have read how it ended. `ask` means it wants permission first; `unsure` means Hermes never said how it ended. */
export interface PluginJob { id: number; name: string; title: string; what: 'add' | 'update' | 'on'; state: 'busy' | 'done' | 'failed' | 'ask' | 'unsure'; text: string; more: string[]; /** It worked, but something is left for them to do. */ warn: boolean }

/** `old`: Hermes answers, but it is from before the version this app needs, so waiting does not help. */
export type LinkState = 'live' | 'connecting' | 'down' | 'old';

/** Server-sent events on /api/live. Every frame is one of these. */
export type LiveEvent =
  | { type: 'hello'; seq: number; build: string; link: LinkState }
  | { type: 'link'; link: LinkState }
  | { type: 'topics'; topics: Topic[] }
  | { type: 'turn'; turn: LiveTurn }
  | { type: 'delta'; topicId: string; text: string }
  | { type: 'step'; topicId: string; step: ToolStep }
  | { type: 'message'; topicId: string; message: Message; replaces?: string }
  | { type: 'refresh'; topicId: string }
  | { type: 'card'; card: Card }
  | { type: 'badge'; open: number }
  | { type: 'event'; event: HookEvent }
  | { type: 'cron'; run: CronRun }
  | { type: 'settings'; settings: Settings }
  | { type: 'update'; version: string | null };

export interface Me { device: Device; build: string; link: LinkState; vapidKey: string; settings: Settings; /** The PIN lock of this device, if it has one. */ lock?: Lock | null; /** The page is open on the computer this runs on, and that can copy a video for it. */ here?: boolean; /** The version that runs. */ version: string; /** A newer one that is ready. */ update: string | null }
export interface ApiError { error: string; code: string }
