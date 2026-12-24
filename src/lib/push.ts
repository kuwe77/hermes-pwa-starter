import { api } from './api.ts';
export type PushState = 'checking' | 'on' | 'off' | 'blocked' | 'install' | 'unsupported';
export const isApp = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
/** What this device is called in the list of devices. */
export const deviceName = () => (/iPad/.test(navigator.userAgent) || (isIOS() && !/iPhone/.test(navigator.userAgent)) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : /(iPhone|Windows|Mac|Linux)/.exec(navigator.userAgent)?.[1] ?? 'Browser');
/** What unlocks it, in the words of that device. */
export const unlock = () => (isIOS() ? 'Face ID' : 'a passkey');
export const whereAllowed = () => (isIOS() ? 'in iPhone Settings' : "in your browser's settings for this site");
export const isIOS = () => /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export async function pushState(): Promise<PushState> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return isIOS() && !isApp() ? 'install' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.getRegistration(); const sub = await reg?.pushManager.getSubscription(); return sub && Notification.permission === 'granted' ? 'on' : 'off';
}
const bytes = (b: string) => Uint8Array.from(atob(b.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
/** Must run straight from a tap: iOS refuses the permission prompt otherwise. */
export async function enablePush(key: string) {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error(`Notifications were not allowed. You can turn them on ${whereAllowed()}.`);
  const reg = await navigator.serviceWorker.ready; const old = await reg.pushManager.getSubscription(); if (old) await old.unsubscribe();
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }); await api('/api/push/subscribe', { json: { subscription: sub.toJSON() } });
}
/** Takes down alerts for cards that no longer wait. `open` holds the ids that still do. */
export async function clearAlerts(open: string[]) {
  try {
    const reg = await navigator.serviceWorker?.getRegistration(); const still = new Set(open.map((id) => `card:${id}`));
    for (const n of (await reg?.getNotifications()) ?? []) if (n.tag.startsWith('card:') ? !still.has(n.tag) : n.tag === 'cards' && !open.length) n.close();
  } catch {}
}
/** iOS can drop a subscription silently; re-register the live one whenever the app opens. */
export async function refreshPush(key: string) { try { if (Notification.permission !== 'granted') return; void api<{ id: string }[]>('/api/cards/open').then((c) => clearAlerts(c.map((x) => x.id)), () => {}); const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription(); if (sub) await api('/api/push/subscribe', { json: { subscription: sub.toJSON() } }); else await enablePush(key); } catch {} }
