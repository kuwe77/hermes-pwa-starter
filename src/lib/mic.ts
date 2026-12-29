import { useEffect, useState } from 'react';
import { isIOS } from './push.ts';

/** Which microphone to use. Left alone, a browser may take the first one in a list of its own, such as the empty socket of a dock, and record nothing. */
export interface Mic { id: string; name: string }
const KEY = 'mic';
/** A phone or tablet decides for itself. */
export const picksItself = () => isIOS() || /Android/.test(navigator.userAgent);
/** "Default - K20 (301a:7c19)" is K20. */
export const micName = (label: string) => label.replace(/^Default - /, '').replace(/ \([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '').trim();
export const chosenMic = (): Mic | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } };
export const chooseMic = (m: Mic | null) => { if (m) localStorage.setItem(KEY, JSON.stringify(m)); else localStorage.removeItem(KEY); };
const inputs = async () => ((await navigator.mediaDevices?.enumerateDevices?.().catch(() => [])) ?? []).filter((d) => d.kind === 'audioinput');
/** The one that was picked while it is plugged in, else the one the computer itself is set to. Before the microphone was allowed the browser hides which ones there are, so then the pick is simply asked for. */
export async function micWish(): Promise<MediaTrackConstraints> {
  if (picksItself()) return {}; const m = chosenMic(); const all = m ? await inputs() : [];
  return { deviceId: { ideal: m && (all.some((d) => d.deviceId === m.id) || all.every((d) => !d.deviceId)) ? m.id : 'default' } };
}
/** Names stay hidden until the microphone was allowed once; then the list is empty. `usual` is the one the computer is set to. */
export async function listMics(): Promise<{ list: Mic[]; usual: string }> {
  const all = (await inputs()).filter((d) => d.label); const name = (id: string) => micName(all.find((d) => d.deviceId === id)?.label ?? '');
  return { list: all.filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications').map((d) => ({ id: d.deviceId, name: micName(d.label) })), usual: name('default') };
}
export function useMics() {
  const [m, setM] = useState<{ list: Mic[]; usual: string }>({ list: [], usual: '' });
  useEffect(() => { let on = true; const f = () => void listMics().then((x) => { if (on) setM(x); }); f(); const d = navigator.mediaDevices; d?.addEventListener?.('devicechange', f); return () => { on = false; d?.removeEventListener?.('devicechange', f); }; }, []);
  return m;
}
