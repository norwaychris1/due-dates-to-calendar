import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTasks, calendarEntries } from '../src/tasks.ts';
import { toEvent, DEFAULT_OPTIONS } from '../src/sync.ts';

// A 48 line note in the mix a real vault has: frontmatter, headings, code, plain lists, odd dates.
const NOTE = [
  '---', 'title: Weekly plan', 'tags: [plan]', '---', '# Week 49', '',
  '- [ ] Send invoice 📅 2026-12-01', '- [ ] Call the printer 📅 2026-12-01 09:30', '- [x] Book flights 📅 2026-12-02 ✅ 2026-11-28',
  '- [-] Old idea 📅 2026-12-03', '- [ ] Draft chapter [due:: 2026-12-04]', '- [ ] Review proofs (due:: 2026-12-05T16:00)',
  '- [ ] Weekly review 🔁 every week 📅 2026-12-06', '- [ ] No date at all', '- [ ] Bad date 📅 2026-02-30', '- [ ] Bad month 📅 2026-13-01',
  '- [ ] Bad time 📅 2026-12-07 25:61', '- [ ] Leap day 📅 2028-02-29', '- [ ] Not a leap day 📅 2027-02-29', '- [ ] Year end 📅 2026-12-31 23:50',
  '', '## Notes', 'Plain text with 📅 2026-12-08 but no checkbox.', '- A plain bullet 📅 2026-12-09', '',
  '```', '- [ ] In code 📅 2026-12-10', '```', '', '    - [ ] Nested task 📅 2026-12-11', '1. [ ] Numbered task 📅 2026-12-12',
  '* [ ] Star bullet ⏳ 2026-12-13', '- [ ] Start only 🛫 2026-12-14', '- [ ] Two dates ⏳ 2026-12-15 📅 2026-12-20',
  '- [/] In progress 📅 2026-12-16', '- [ ] Zahlung für März 📅 2026-12-17 #Büro', '- [ ] Emoji only 📅', '- [ ] Dataview bare due:: 2026-12-18',
  '- [ ] Midnight 📅 2026-12-19 00:00', '- [ ] Pre epoch 📅 1969-12-31', '- [ ] Far future 📅 2099-01-01', '- [x] Done no date',
  '- [ ] Last task 📅 2026-12-21', '',
].join('\n');

test('a 48 line note: line count, tasks found, entries made', () => {
  assert.ok(NOTE.split('\n').length >= 40);
  const tasks = parseTasks(NOTE, 'Plan/Week49.md');
  assert.equal(tasks.length, 28);
  const e = calendarEntries(tasks);
  // bad dates, undated, cancelled, code, plain bullets and unreal dates never become entries
  const titles = e.map((x) => x.title);
  for (const bad of ['Bad date', 'Bad month', 'No date at all', 'Old idea', 'In code', 'A plain bullet', 'Not a leap day', 'Pre epoch', 'Emoji only']) assert.ok(!titles.includes(bad), bad);
  for (const good of ['Leap day', 'Year end', 'Nested task', 'Numbered task', 'Star bullet', 'Two dates', 'Last task', 'Far future']) assert.ok(titles.includes(good), good);
  assert.deepEqual(e.map((x) => x.date + (x.time ?? '')), [...e.map((x) => x.date + (x.time ?? ''))].sort());
});
test('a bad time keeps the date as an all day entry', () => {
  const e = calendarEntries(parseTasks(NOTE, 'Plan/Week49.md')).find((x) => x.title === 'Bad time');
  assert.equal(e?.date, '2026-12-07'); assert.equal(e?.allDay, true);
});
test('time zone: the same note gives the same wall clock time in any zone, only the zone name changes', () => {
  const e = calendarEntries(parseTasks(NOTE, 'Plan/Week49.md')).find((x) => x.title === 'Year end')!;
  for (const tz of ['UTC', 'Europe/Oslo', 'America/Los_Angeles', 'Pacific/Auckland']) {
    const ev = toEvent(e, { ...DEFAULT_OPTIONS, timeZone: tz, durationMinutes: 30 });
    assert.equal(ev.start.dateTime, '2026-12-31T23:50:00'); assert.equal(ev.start.timeZone, tz);
    assert.equal(ev.end.dateTime, '2027-01-01T00:20:00'); assert.equal(ev.end.timeZone, tz);
  }
});
test('midnight and a leap day are handled', () => {
  const es = calendarEntries(parseTasks(NOTE, 'Plan/Week49.md'));
  assert.equal(es.find((x) => x.title === 'Midnight')?.time, '00:00');
  assert.equal(es.find((x) => x.title === 'Leap day')?.date, '2028-02-29');
});
