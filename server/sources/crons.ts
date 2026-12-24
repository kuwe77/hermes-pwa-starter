import fs from 'node:fs';
import path from 'node:path';
import { cleanAssistant } from '../hermes/clean.ts';
import { blank, type Draft, type Kit, type Source } from './hub.ts';
import { fenced, noHtml, plain } from './text.ts';

const OUT = 'cron/output';
const STAMP = /^(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)-(\d\d)\.md$/;
const ran = (f: string) => { const m = STAMP.exec(f); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : 0; };
const SILENT = /^\W*(SILENT|NO[_ ]REPLY)\W*$/i;

/**
 * The part of a run file that was delivered, or null for a silent run. `undefined` means the file is not complete yet.
 * Agent runs keep the whole prompt above the answer and stamp the answer's length, counted in code points.
 */
export function delivered(doc: string): { text: string; failed: boolean } | null | undefined {
  doc = doc.replace(/\r\n?/g, '\n'); // Hermes on Windows writes both.
  if (/^\*\*Mode:\*\* /m.test(doc.slice(0, 600))) {
    if (/^\*\*Status:\*\* silent/m.test(doc.slice(0, 800))) return null;
    const failed = /^\*\*Status:\*\* script failed\s*\n([\s\S]*)$/m.exec(doc);
    if (failed) return { text: failed[1].trim(), failed: true };
    const body = /\n---\n([\s\S]*)$/.exec(doc)?.[1].trim();
    return body ? verdict(body) : undefined;
  }
  const frame = /^\*\*Response Characters:\*\* (\d+)\n## Response\n\n/gm;
  for (let m = frame.exec(doc); m; m = frame.exec(doc)) {
    const tail = doc.slice(m.index + m[0].length);
    if ([...tail].length === Number(m[1]) + 1) return verdict(tail.trim());
  }
  if (/^\*\*Prompt Characters:\*\* \d+$/m.test(doc)) return undefined;
  const at = doc.lastIndexOf('## Response\n');
  return at < 0 ? undefined : verdict(doc.slice(at + 12).trim());
}
function verdict(text: string) {
  const lines = text.trim().split('\n');
  if (!text.trim() || SILENT.test(text.trim()) || /^\s*\[\s*SILENT\s*\]/i.test(lines[0]) || SILENT.test(lines[0]) || SILENT.test(lines.at(-1)!)) return null;
  return { text: text.trim(), failed: false };
}

export function crons(kit: Kit): Source {
  const quiet = new Set<string>();
  return {
    id: 'cron', name: 'Scheduled reports', kind: 'cron', prefix: 'cron:', watch: [{ dir: OUT, recursive: true, match: /\.md$/ }],
    scan(since) {
      const out: Draft[] = [];
      for (const job of (kit.json('cron/jobs.json').jobs ?? []) as any[]) {
        const deliver = job.deliver === 'origin' && job.origin?.chat_id ? `${job.origin.chat_id}${job.origin.thread_id ? `:${job.origin.thread_id}` : ''}` : String(job.deliver ?? 'local');
        const topicId = deliver === 'local' ? null : kit.ctx.topics.fromDeliver(deliver);
        if (!topicId) continue;
        const dir = path.join(kit.home, OUT, job.id);
        let files: string[]; try { files = fs.readdirSync(dir); } catch { continue; }
        for (const f of files) {
          const at = ran(f); const id = `cron:${job.id}:${f.slice(0, -3)}`;
          // A finished run never changes, so each file is opened once.
          if (at < since || quiet.has(id) || kit.ctx.cards.get(id)) continue;
          let got; try { got = delivered(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
          if (got === undefined) { if (kit.now() - at > 10 * 60_000) quiet.add(id); continue; }
          if (got === null) { quiet.add(id); continue; }
          out.push(report(job, id, topicId, at, got));
        }
      }
      return out;
    },
  };
}

function report(job: any, id: string, topicId: string, at: number, got: { text: string; failed: boolean }): Draft {
  const name = plain(String(job.name).split(/ — | \(/)[0], 80);
  if (got.failed) return { card: blank({ id, source: 'cron', topicId, title: `${name} did not finish`, body: fenced(got.text.slice(0, 2000)), createdAt: at, updatedAt: at }) };
  const { text, paths } = cleanAssistant(got.text);
  // A report that opens with its own heading names itself better than the job does.
  const head = /^(?:#{1,3}\s+(.+)|[^\p{L}\p{N}#*|]*\*\*([^*\n]+)\*\*)[ \t]*(?:\n+|$)/u.exec(text);
  const title = plain(head?.[1] ?? head?.[2] ?? '', 90);
  const body = title ? text.slice(head![0].length) || text : text;
  return { news: true, media: paths, card: blank({ id, source: 'cron', topicId, title: title || name, body: noHtml(body), createdAt: at, updatedAt: at }) };
}
