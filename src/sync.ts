// One way: notes to calendar. The plugin only ever changes events it made, found by the id it stored for each task key.
import type { CalendarEntry } from './tasks.ts';
import { hash } from './tasks.ts';
import { KEY_PROPERTY, type CalendarClient, type EventBody } from './calendar.ts';

export interface SyncOptions { timeZone: string; durationMinutes: number; doneTasks: 'remove' | 'mark'; maxRemovalShare: number }
export const DEFAULT_OPTIONS: SyncOptions = { timeZone: 'UTC', durationMinutes: 30, doneTasks: 'remove', maxRemovalShare: 0.5 };
export interface Tracked { eventId: string; fingerprint: string; path: string; title: string }
export type SyncState = Record<string, Tracked>; // task key -> the event made for it
export interface SyncResult { created: number; updated: number; removed: number; recreated: number; unchanged: number; errors: string[]; stopped?: string; state: SyncState }

function addDays(date: string, n: number): string { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function addMinutes(date: string, time: string, mins: number): { date: string; time: string } {
  const d = new Date(date + 'T' + time + ':00Z'); d.setUTCMinutes(d.getUTCMinutes() + mins);
  return { date: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 16) };
}

export function toEvent(e: CalendarEntry, o: SyncOptions): EventBody {
  const summary = e.done && o.doneTasks === 'mark' ? '✓ ' + e.title : e.title;
  const base = { summary, description: 'From your note ' + e.path + '. Made by Due Dates to Calendar. Change the task in Obsidian; changes made here are overwritten.', extendedProperties: { private: { [KEY_PROPERTY]: e.key } } };
  if (e.allDay || !e.time) return { ...base, start: { date: e.date }, end: { date: addDays(e.date, 1) } };
  const end = addMinutes(e.date, e.time, Math.max(5, o.durationMinutes));
  return { ...base, start: { dateTime: e.date + 'T' + e.time + ':00', timeZone: o.timeZone }, end: { dateTime: end.date + 'T' + end.time + ':00', timeZone: o.timeZone } };
}
export function fingerprint(b: EventBody): string { return hash(JSON.stringify(b)); }

// What a run would do, without doing it. Entries marked done are removed, or kept with a tick, by the setting.
export interface Upsert { key: string; body: EventBody; fp: string; path: string; title: string; moveFrom?: string }
export function plan(entries: CalendarEntry[], state: SyncState, o: SyncOptions): { upsert: Upsert[]; remove: string[] } {
  const wanted = new Map<string, Upsert>();
  for (const e of entries) { if (e.done && o.doneTasks === 'remove') continue; const body = toEvent(e, o); wanted.set(e.key, { key: e.key, body, fp: fingerprint(body), path: e.path, title: e.title }); }
  const upsert = [...wanted.values()];
  const remove = Object.keys(state).filter((k) => !wanted.has(k));
  // A task whose date moved has a new key. If exactly one old event and one new task share the note and the words, it is a move: change that event instead of deleting and making another.
  const sig = (path: string, title: string) => path + '\n' + title;
  const gone = new Map<string, string[]>(), fresh = new Map<string, Upsert[]>();
  for (const k of remove) { const t = state[k]; if (t.path === undefined) continue; const g = gone.get(sig(t.path, t.title)) || []; g.push(k); gone.set(sig(t.path, t.title), g); }
  for (const u of upsert) if (!state[u.key]) { const f = fresh.get(sig(u.path, u.title)) || []; f.push(u); fresh.set(sig(u.path, u.title), f); }
  const moved = new Set<string>();
  for (const [s, olds] of gone) { const news = fresh.get(s); if (olds.length === 1 && news && news.length === 1) { news[0].moveFrom = olds[0]; moved.add(olds[0]); } }
  return { upsert, remove: remove.filter((k) => !moved.has(k)) };
}

export async function runSync(client: CalendarClient, calendarId: string, entries: CalendarEntry[], oldState: SyncState, o: SyncOptions = DEFAULT_OPTIONS): Promise<SyncResult> {
  const state: SyncState = { ...oldState };
  const r: SyncResult = { created: 0, updated: 0, removed: 0, recreated: 0, unchanged: 0, errors: [], state };
  const p = plan(entries, oldState, o);
  // Safety: if most tracked tasks vanish at once (a vault that did not load, a moved folder), stop before deleting anything.
  const tracked = Object.keys(oldState).length;
  if (tracked >= 6 && p.remove.length / tracked > o.maxRemovalShare) {
    r.stopped = p.remove.length + ' of ' + tracked + ' calendar events would be removed. Nothing was removed. If that is right, run "Remove all synced events" or sync again after checking your vault.';
  }
  for (const u of p.upsert) {
    const known = oldState[u.key] || (u.moveFrom ? oldState[u.moveFrom] : undefined);
    const made = (eventId: string): Tracked => ({ eventId, fingerprint: u.fp, path: u.path, title: u.title });
    try {
      if (!known) { state[u.key] = made(await client.insert(calendarId, u.body)); r.created++; }
      else if (known.fingerprint === u.fp && !u.moveFrom) r.unchanged++;
      else if (await client.update(calendarId, known.eventId, u.body)) { state[u.key] = made(known.eventId); if (u.moveFrom) delete state[u.moveFrom]; r.updated++; }
      else { state[u.key] = made(await client.insert(calendarId, u.body)); if (u.moveFrom) delete state[u.moveFrom]; r.recreated++; }
    } catch (e) { r.errors.push((e as Error).message); if (/slow down/.test((e as Error).message)) break; }
  }
  if (!r.stopped) for (const key of p.remove) {
    try { await client.remove(calendarId, oldState[key].eventId); delete state[key]; r.removed++; }
    catch (e) { r.errors.push((e as Error).message); }
  }
  return r;
}

// Takes away every event the plugin made, for a calendar change or a disconnect.
export async function removeAll(client: CalendarClient, calendarId: string, state: SyncState): Promise<{ removed: number; errors: string[]; state: SyncState }> {
  const left: SyncState = { ...state }; const errors: string[] = []; let removed = 0;
  for (const [key, t] of Object.entries(state)) { try { await client.remove(calendarId, t.eventId); delete left[key]; removed++; } catch (e) { errors.push((e as Error).message); } }
  return { removed, errors, state: left };
}
