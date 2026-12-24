import fs from 'node:fs';
/** Removes a test's own temporary folder. Windows keeps a database that is still open in place, and the system clears that later. */
export const clear = (dir: string) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* still open */ } };
