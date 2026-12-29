import type { Re } from '../shared/reply.ts';
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import type { Card, Device, HookEvent, LiveEvent, Settings, Topic } from '../shared/types.ts';
import type { GatewayLink } from './hermes/link.ts';

/** Everything a feature module may touch. A module exports `register(app, ctx)` and owns its own files. */
export interface Ctx {
  db: DatabaseSync;
  bus: Bus;
  gw: GatewayLink;
  topics: TopicsApi;
  cards: CardsApi;
  files: FilesApi;
  push: PushApi;
  settings: { get(): Settings; set(patch: Partial<Settings>): Settings };
  audit(deviceId: string | null, action: string, detail?: string): void;
}
export interface Bus { emit(e: LiveEvent): void; on(fn: (e: LiveEvent, seq: number) => void): () => void; since(seq: number): { seq: number; event: LiveEvent }[] | null; readonly seq: number }

export interface TopicsApi {
  list(): Topic[];
  get(id: string): Topic | null;
  /** Telegram thread id (or 'dm') to topic id. Unknown threads return null. */
  fromDeliver(target: string): string | null;
  bySession(sessionId: string): Topic | null;
  /** Send as the owner into a topic's live session. Resolves once Hermes admits it. */
  /** `asked`: they pressed something that promises Hermes acts on it, so it goes out even where typed messages are only kept as notes. */
  send(topicId: string, input: { text: string; clientId: string; asked?: boolean; fileIds?: string[]; via?: 'app' | 'voice'; sendAt?: number | null; voiceContext?: string; re?: Re | null }): Promise<{ clientId: string; state: 'queued' | 'held' | 'scheduled' | 'saved' }>;
  /** A new chat that lives in this app only. */
  create(name: string): Promise<Topic>;
  /** Puts a chat of this app away, or brings it back. False when there is no such chat. */
  putAway(topicId: string, away: boolean): boolean;
  /** Where a chat is talked about with Hermes: whose line, under which id, and the history it is written in (the main one when missing). Null before its first message. */
  line(topicId: string): { gw: GatewayLink; sessionId: string; db?: DatabaseSync } | null;
  /** The last things said in a group, oldest first, with who said them. Null for a chat with one bot. */
  talk(topicId: string, limit: number): { id: string; who: string | null; text: string; at: number }[] | null;
  /** Looks again at which bots there are. */
  roll(): Promise<void>;
  /** Mark something new so the list refreshes. */
  touch(topicId: string): void;
}

export interface CardsApi {
  /** Insert or update. Emits, updates the badge and starts the alert ladder when `needsYou` turns on. */
  upsert(card: Card, priv?: Record<string, unknown>): void;
  get(id: string): Card | null;
  priv(id: string): Record<string, unknown>;
  open(): Card[];
  forTopic(topicId: string, before: number, limit: number): Card[];
  settle(id: string, state: Card['state'], result: string | null): void;
  /** One handler per source runs its presses. Throwing marks the card failed; returning `unknown` never retries. */
  onPress(source: Card['source'], fn: PressHandler): void;
}
export type PressHandler = (p: { card: Card; priv: Record<string, unknown>; actionId: string; input: PressInput; device: Device }) => Promise<{ state: Card['state']; result: string | null }>;
export interface PressInput { text?: string; optionIds?: string[] }

export interface FilesApi {
  /** Copy a file into the app's store so it outlives Hermes' 24 h cache sweep. Returns the file id, or null when unreadable or refused. */
  capture(path: string, meta: { topicId: string | null; sessionId?: string; messageId?: string; cronId?: string; origin: 'assistant' | 'you' | 'cron'; at: number }): string | null;
  media(fileId: string): import('../shared/types.ts').MediaItem | null;
  storedPath(fileId: string): string | null;
  /** The same thing in a form Hermes can look at: the picture itself, or a converted copy of one in a format it cannot read. Null when it is not a picture. */
  picture(fileId: string): Promise<{ path: string; mime: string } | null>;
  /** Puts a copy where Hermes can open it and returns that path. Asking twice gives the same one. */
  /** Hermes keeps the picture `fileId` under `path` from now on. */
  pictured(fileId: string, path: string): void;
  handOver(fileId: string): string | null;
}

export interface PushApi {
  /** One visible alert. `tag` groups repeats of the same thing. */
  notify(n: { title: string; body: string; url: string; tag: string; urgent?: boolean; privateBody?: string }): Promise<number>;
  vapidKey(): string;
}

export type Module = { register(app: Hono<Env>, ctx: Ctx): void | Promise<void> };
export type Env = { Variables: { device: Device } };
export type { HookEvent };
