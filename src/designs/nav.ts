import type { ReactNode } from 'react';
import { CircleHelp, Files, Menu, MessagesSquare, Sun, type LucideIcon } from 'lucide-react';
import { useApp } from '../lib/store.ts';
import type { View } from '../ui/Scene.tsx';

/** What a design's frame is given. It decides where all of it goes. */
export interface Frame { path: string; topic: string | null; view: View; wide: boolean; /** Something is said above the page. */ banner: ReactNode; /** A phone screen that uses the whole height, such as a chat. */ bare: boolean; waiting: number; /** The open chat, if one is. */ chat: ReactNode; /** Any other page. */ page: ReactNode }
export const PLACES: [string, string, LucideIcon][] = [['/', 'Chats', MessagesSquare], ['/inbox', 'Needs you', CircleHelp], ['/today', 'Today', Sun], ['/files', 'Files', Files], ['/more', 'More', Menu]];
const MORE = ['/more', '/crons', '/bots', '/pa', '/events', '/usage', '/settings', '/search', '/archive', '/vault', '/plugins', '/marketplace', '/update'];
export const isOn = (to: string, path: string, topic: string | null) => (to === '/' ? path === '/' || !!topic : to === '/more' ? MORE.some((m) => path.startsWith(m)) : path.startsWith(to));
export const many = (n: number) => (n > 99 ? '99+' : n);
/** Something under More is new: a version that is ready. */
export const useNews = () => useApp((s) => !!s.me?.update);
