/** Minutes without use after which it locks by itself. 0: as soon as they leave the app. */
export const LOCK_AFTER = [0, 1, 5, 30];
/** Left open in front of them, "as soon as they leave" still needs a time. */
export const LOCK_IDLE = 5;
/** The PIN lock of one device. `after` null: it only asks when the app is opened. */
export interface Lock { after: number | null }
/** `left`: tries before they have to wait. `wait`: seconds until the next try. */
export type LockAnswer = { ok: true; lock: Lock | null } | { ok: false; left?: number; wait?: number };
