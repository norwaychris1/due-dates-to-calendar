// Reads dated tasks out of note text. No Obsidian imports, so node can test it. Formats read:
//  - the Tasks plugin emoji format: due 📅, scheduled ⏳, start 🛫, done ✅, cancelled ❌, created ➕, repeat 🔁, id 🆔, depends ⛔, priority 🔺⏫🔼🔽⏬
//  - Dataview style inline fields: due:: 2026-12-01, also inside [ ] or ( ), and scheduled::, start::, completion::
// A date may carry a time (2026-12-01 14:30 or 2026-12-01T14:30). A date alone means an all day entry.

export type TaskStatus = 'open' | 'done' | 'cancelled' | 'in-progress' | 'other';
export type Priority = 'highest' | 'high' | 'medium' | 'low' | 'lowest' | null;
export interface DateTime { date: string; time: string | null }
export interface Task {
  key: string;            // stable between edits that do not change the words of the task
  path: string;
  line: number;           // 1-based, for showing only; never part of the key
  status: TaskStatus;
  description: string;    // the words, with dates, ids and priority marks taken out
  due: DateTime | null;
  scheduled: DateTime | null;
  start: DateTime | null;
  done: DateTime | null;
  recurrence: string | null;
  priority: Priority;
  tags: string[];
}
export interface CalendarEntry { key: string; title: string; date: string; time: string | null; allDay: boolean; done: boolean; source: 'due' | 'scheduled'; path: string }

const DATE = '(\\d{4}-\\d{2}-\\d{2})(?:[T ](\\d{2}:\\d{2}))?';
const EMOJI: Array<[string, 'due' | 'scheduled' | 'start' | 'done' | 'cancelled' | 'created']> = [['📅', 'due'], ['⏳', 'scheduled'], ['🛫', 'start'], ['✅', 'done'], ['❌', 'cancelled'], ['➕', 'created']];
const FIELD_NAMES: Record<string, 'due' | 'scheduled' | 'start' | 'done'> = { due: 'due', scheduled: 'scheduled', start: 'start', completion: 'done', completed: 'done' };
const PRIORITY: Array<[string, Priority]> = [['🔺', 'highest'], ['⏫', 'high'], ['🔼', 'medium'], ['🔽', 'low'], ['⏬', 'lowest']];

export function isRealDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3], dt = new Date(Date.UTC(y, mo - 1, d));
  return y >= 1970 && y <= 2100 && dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}
function isRealTime(s: string | undefined): s is string { return !!s && /^([01]\d|2[0-3]):[0-5]\d$/.test(s); }
function dt(date: string, time: string | undefined): DateTime | null { return isRealDate(date) ? { date, time: isRealTime(time) ? time : null } : null; }

function statusOf(ch: string): TaskStatus {
  if (ch === ' ') return 'open'; if (ch === 'x' || ch === 'X') return 'done'; if (ch === '-') return 'cancelled'; if (ch === '/') return 'in-progress'; return 'other';
}
// FNV-1a, 32 bit. Enough to tell two tasks in one note apart; it is not a security hash.
export function hash(s: string): string {
  let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

const TASK_LINE = /^(\s*)(?:[-*+]|\d+[.)])\s+\[(.)\]\s+(.*)$/;

export function parseTasks(markdown: string, path: string): Task[] {
  const out: Task[] = [], seen = new Map<string, number>();
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  if (lines[0] === '---') { // frontmatter: skip to the closing line
    const end = lines.findIndex((l, n) => n > 0 && (l === '---' || l === '...'));
    if (end > 0) i = end + 1;
  }
  let fence: string | null = null;
  for (; i < lines.length; i++) {
    const line = lines[i];
    const f = /^\s*(```+|~~~+)/.exec(line);
    if (f) { if (fence === null) fence = f[1][0]; else if (f[1][0] === fence) fence = null; continue; }
    if (fence !== null) continue;
    const m = TASK_LINE.exec(line); if (!m) continue;
    const t = parseTaskText(m[3]);
    const status = statusOf(m[2]);
    const base = hash(path + '\n' + t.description + '\n' + (t.due ? t.due.date : '') + (t.scheduled ? t.scheduled.date : '')), n = (seen.get(base) || 0) + 1; seen.set(base, n);
    out.push({ key: n === 1 ? base : base + '-' + n, path, line: i + 1, status, ...t, done: t.done });
  }
  return out;
}

function parseTaskText(raw: string): Omit<Task, 'key' | 'path' | 'line' | 'status'> {
  let s = raw;
  const r = { due: null as DateTime | null, scheduled: null as DateTime | null, start: null as DateTime | null, done: null as DateTime | null, recurrence: null as string | null, priority: null as Priority };
  // Emoji dates. The first one of each kind counts.
  for (const [emoji, kind] of EMOJI) {
    const re = new RegExp(emoji + '\\uFE0F?\\s*' + DATE, 'gu');
    s = s.replace(re, (_all, d: string, t?: string) => { const v = dt(d, t); if (v && kind in r && (r as Record<string, unknown>)[kind] === null) (r as Record<string, unknown>)[kind] = v; return ' '; });
    // an emoji followed by something that is not a real date: leave the words, drop the mark
    s = s.replace(new RegExp(emoji + '\\uFE0F?', 'gu'), ' ');
  }
  // Inline fields: [due:: 2026-12-01], (due:: ...), due:: ...
  s = s.replace(new RegExp('[\\[(]?\\b(due|scheduled|start|completion|completed)::\\s*' + DATE + '[\\])]?', 'gi'), (_all, name: string, d: string, t?: string) => {
    const kind = FIELD_NAMES[name.toLowerCase()], v = dt(d, t);
    if (v && (r as Record<string, unknown>)[kind] === null) (r as Record<string, unknown>)[kind] = v; return ' ';
  });
  const rec = /🔁️?\s*([^📅⏳🛫✅❌➕🆔⛔🔺⏫🔼🔽⏬]+)/u.exec(s);
  if (rec) { r.recurrence = rec[1].trim().replace(/\s+/g, ' ') || null; s = s.replace(rec[0], ' '); }
  for (const [e, p] of PRIORITY) if (s.includes(e)) { if (r.priority === null) r.priority = p; s = s.split(e).join(' '); }
  s = s.replace(/🆔️?\s*\S+/gu, ' ').replace(/⛔️?\s*\S+/gu, ' ');
  s = s.replace(/[🔁🆔⛔]\uFE0F?/gu, ' ');
  const tags = Array.from(new Set((s.match(/(?:^|\s)#[\p{L}\p{N}_/-]+/gu) || []).map((x) => x.trim())));
  return { description: s.replace(/\s+/g, ' ').trim(), ...r, tags };
}

// What goes on a calendar: a task with a due date, or else a scheduled date. Done and cancelled tasks are kept, flagged, so the calendar can mark or remove them.
export function calendarEntries(tasks: Task[], opts: { includeDone?: boolean; includeCancelled?: boolean } = {}): CalendarEntry[] {
  const out: CalendarEntry[] = [];
  for (const t of tasks) {
    if (t.status === 'cancelled' && !opts.includeCancelled) continue;
    if (t.status === 'done' && opts.includeDone === false) continue;
    const when = t.due ? { v: t.due, source: 'due' as const } : t.scheduled ? { v: t.scheduled, source: 'scheduled' as const } : null;
    if (!when || !t.description) continue;
    out.push({ key: t.key, title: t.description, date: when.v.date, time: when.v.time, allDay: when.v.time === null, done: t.status === 'done', source: when.source, path: t.path });
  }
  return out.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')) || a.key.localeCompare(b.key));
}
