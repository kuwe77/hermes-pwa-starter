import { create } from 'zustand';
/** A download on its way in this page. `n` goes from 0 to 1, or is NaN when nobody said how big it is. `ready`: it is here, and the phone wants one more tap before it may be saved. */
export interface Load { /** The files, so the button that asked finds it. */ of: string; key: string; name: string; n: number; ready?: boolean; go: () => void }
/** `seen`: a button on screen shows how far it is, so no notice has to. */
export const useLoads = create<{ loads: Load[]; seen: Record<string, number> }>(() => ({ loads: [], seen: {} }));
const set = useLoads.setState;
export const loadOf = (of: string) => useLoads.getState().loads.find((l) => l.of === of);
let made = 0;
export function putLoad(of: string, l: Partial<Omit<Load, 'of' | 'key'>> & Pick<Load, 'name' | 'go'>) { set((s) => (s.loads.some((x) => x.of === of) ? { loads: s.loads.map((x) => (x.of === of ? { ...x, ...l } : x)) } : { loads: [...s.loads, { n: 0, ...l, of, key: `load${made++}` }] })); }
export const dropLoad = (of: string) => { if (loadOf(of)) set((s) => ({ loads: s.loads.filter((x) => x.of !== of) })); };
export const watchLoad = (of: string) => { const by = (n: number) => set((s) => ({ seen: { ...s.seen, [of]: (s.seen[of] ?? 0) + n } })); by(1); return () => by(-1); };
export const percent = (n: number) => (Number.isNaN(n) ? 'Getting it' : `${Math.floor(n * 100)}%`);
