import { useEffect } from 'react';
import { useLoads, watchLoad } from '../lib/far.ts';
/** How far a download is. It only moves when something came in. */
export function Ring({ n, size = 18 }: { n: number; size?: number }) {
  return <svg className="farring" width={size} height={size} viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" /><circle cx="10" cy="10" r="8" pathLength="1" style={{ strokeDashoffset: 1 - (Number.isNaN(n) ? 0.25 : Math.max(0.04, n)) }} /></svg>;
}
/** The download of these very files, for the button that starts it. While that button is on screen there is no notice as well. */
export function useFar(files: { id: string }[]) {
  const of = files.map((f) => f.id).join(); useEffect(() => watchLoad(of), [of]); return useLoads((s) => s.loads.find((l) => l.of === of));
}
