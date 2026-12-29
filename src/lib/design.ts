import type { ComponentType } from 'react';
import { flushSync } from 'react-dom';
import { create } from 'zustand';
import type { TurnState } from '../../shared/types.ts';

/** The design everyone starts with. The same word stands in public/theme.js and server/settings.ts. */
export const FIRST = 'room';
/** Pieces a design may draw its own way inside the shared screens. Anything it leaves out looks like Glass. */
export interface Parts {
  /** A topic's or bot's sign in lists. */
  Mark: ComponentType<{ id: string; name: string; small?: boolean }>;
  /** Beside the name at the top of a chat. */
  Lead: ComponentType<{ id: string }>;
  /** Over Hermes' first message after someone else spoke. In a group `id` is the chat of the bot that did, and `name` what it is called. */
  Face: ComponentType<{ id: string; name?: string }>;
  /** One bot where there is little room, or several stand together. */
  Tiny: ComponentType<{ id: string; name: string; size: number; busy?: boolean }>;
  /** Next to the steps while Hermes works. */
  Working: ComponentType<{ id: string; state: TurnState }>;
  /** At the top of a bot's own page. */
  Portrait: ComponentType<{ id: string; name: string; state: string }>;
  /** Behind a call. */
  Talk: ComponentType<{ level?: () => number; small?: boolean; beat?: number; state: TurnState }>;
  /** Behind the sign-in page, and while the app opens. */
  Door: ComponentType;
}
const parts: Record<string, Partial<Parts>> = {}; const tints: Record<string, [string, string]> = {};
export function register(id: string, tint: [light: string, dark: string], own: Partial<Parts> = {}) { parts[id] = own; tints[id] = tint; }

const read = (k: string) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const useId = create<{ id: string }>(() => ({ id: (typeof document === 'undefined' ? '' : document.documentElement.dataset?.design) || read('design') || FIRST }));
/** The page already wears the last design used here; this puts its tint and any missing piece in place. */
export const startDesign = () => applyDesign(useId.getState().id);
/** A choice the computer has not confirmed yet. It wins over what the computer remembers. */
export const due = () => read('design-due');
export const setDue = (id: string) => { try { if (id) localStorage.setItem('design-due', id); else localStorage.removeItem('design-due'); } catch {} };
export const useDesignId = () => useId((s) => (s.id in parts ? s.id : FIRST));
export const usePart = <K extends keyof Parts>(k: K): Parts[K] | undefined => parts[useDesignId()]?.[k];
export function applyDesign(want: string) {
  const id = want in parts ? want : FIRST; document.documentElement.dataset.design = id; try { localStorage.setItem('design', id); } catch {}
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => { m.content = tints[id][m.media.includes('dark') ? 1 : 0]; }); if (useId.getState().id !== id) useId.setState({ id });
}
/** The new design opens out from where they tapped. */
export function switchDesign(id: string, from: { x: number; y: number }, also: () => void) {
  const run = () => flushSync(() => { also(); applyDesign(id); }); const root = document.documentElement;
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return run();
  root.style.setProperty('--x', `${from.x}px`); root.style.setProperty('--y', `${from.y}px`); root.dataset.switching = ''; void document.startViewTransition(run).finished.finally(() => delete root.dataset.switching);
}
