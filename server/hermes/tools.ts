/** What a tool call is doing, in plain words. The raw name stays available in the step detail. */
const base = (p: unknown) => String(p ?? '').split(/[\\/]/).filter(Boolean).pop() ?? '';
const host = (u: unknown) => { try { return new URL(String(u)).hostname.replace(/^www\./, ''); } catch { return ''; } };
export function toolLabel(name: string, args: any = {}, context = ''): string {
  const a = args && typeof args === 'object' ? args : {};
  const n = String(name || '').toLowerCase();
  if (/terminal|shell|bash|exec/.test(n)) return a.description ? String(a.description).slice(0, 80) : 'Running a command';
  if (/read_file|^read$|view_file/.test(n)) return `Reading ${base(a.path ?? a.file_path) || 'a file'}`;
  if (/write_file|create_file/.test(n)) return `Writing ${base(a.path ?? a.file_path) || 'a file'}`;
  if (/patch|edit/.test(n)) return `Editing ${base(a.path ?? a.file_path) || 'a file'}`;
  if (/search_files|grep|glob/.test(n)) return 'Searching files';
  if (/web_search/.test(n)) return `Searching the web${a.query ? ` for ${String(a.query).slice(0, 40)}` : ''}`;
  if (/web_extract|fetch|crawl/.test(n)) return `Reading ${host(a.url ?? a.urls?.[0]) || 'a page'}`;
  if (/browser/.test(n)) return host(a.url) ? `Opening ${host(a.url)}` : 'Using the browser';
  if (/computer/.test(n)) return 'Using the computer';
  if (/skill/.test(n)) return `Loading ${a.name ?? 'a skill'}`;
  if (/delegate|subagent|spawn/.test(n)) return 'Sending a helper';
  if (/image|draw/.test(n)) return 'Making an image';
  if (/video/.test(n)) return 'Working on a video';
  if (/send_message/.test(n)) return 'Sending a message';
  if (/cron/.test(n)) return 'Checking the schedule';
  if (/todo/.test(n)) return 'Updating the plan';
  if (/memory|session_search/.test(n)) return 'Checking past chats';
  if (/clarify/.test(n)) return 'Asking you';
  if (/vision/.test(n)) return 'Looking at an image';
  void context;
  const words = n.replace(/^mcp_+/, '').replace(/[_-]+/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : 'Working';
}
