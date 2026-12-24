import type { CronRisk } from '../shared/types.ts';
import { JOBS, PRIVATE_BOTS } from './config.ts';

export interface Safety {
  risk: CronRisk;
  /** One plain sentence: what running it now would do. */
  effect: string;
  /** Topic the job really talks to when its `deliver` setting does not say. */
  topic?: string;
  /** Its script messages Telegram itself, so a run stored as silent may still have sent something. */
  direct?: boolean;
}

/**
 * Your own jobs, from `jobs` in config.json, by their id in ~/.hermes/cron/jobs.json or ~/.hermes/profiles/<bot>/cron/jobs.json. `blocked` jobs cannot be run from the app at all,
 * which is right for anything that posts in public, messages someone else, pays, or deletes something for good.
 */
export const SAFETY: Record<string, Safety> = {};
for (const [id, j] of Object.entries(JOBS)) {
  // A slip of the pen must not turn a guard off, so an unknown word stops the app with a reason.
  if (!['safe', 'careful', 'blocked'].includes(j?.risk)) throw new Error(`config.json: jobs.${id}.risk must be "blocked", "careful" or "safe"`);
  SAFETY[id] = { ...j, effect: String(j.effect || 'Runs the job for real: whatever it sends or changes on schedule, it sends or changes now.') };
}

export function safetyOf(job: { id: string; bot?: string; schedule?: { kind?: string } | string }): Safety {
  if (job.bot && PRIVATE_BOTS.has(job.bot)) return { risk: 'blocked', effect: 'This job belongs to someone else, so it cannot be run from here.' };
  if (Object.hasOwn(SAFETY, job.id)) return SAFETY[job.id];
  if (typeof job.schedule === 'object' && job.schedule?.kind === 'once') return { risk: 'careful', effect: 'This is a one-time job, so running it now uses it up and it will not run at its set time.' };
  return { risk: 'careful', effect: 'Runs the job for real: whatever it sends or changes on schedule, it sends or changes now.' };
}
