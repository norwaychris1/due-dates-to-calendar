import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTasks, calendarEntries, isRealDate, hash } from '../src/tasks.ts';

const P = 'Projects/Launch.md';
test('Tasks emoji format: due, scheduled, start, done, priority, recurrence, id and tags', () => {
  const [t] = parseTasks('- [ ] Send the invoice #money 🔼 🔁 every week 🛫 2026-11-30 ⏳ 2026-12-02 📅 2026-12-05 🆔 abc123', P);
  assert.equal(t.description, 'Send the invoice #money'); assert.equal(t.status, 'open');
  assert.deepEqual(t.due, { date: '2026-12-05', time: null }); assert.deepEqual(t.scheduled, { date: '2026-12-02', time: null }); assert.deepEqual(t.start, { date: '2026-11-30', time: null });
  assert.equal(t.priority, 'medium'); assert.equal(t.recurrence, 'every week'); assert.deepEqual(t.tags, ['#money']);
});
test('Dataview style fields, bare or in brackets or parentheses, are read and removed from the words', () => {
  const ts = parseTasks('- [ ] A [due:: 2026-12-01]\n- [ ] B (scheduled:: 2026-12-02) more\n- [x] C due:: 2026-12-03 completion:: 2026-12-04', P);
  assert.deepEqual(ts.map((t) => t.description), ['A', 'B more', 'C']);
  assert.equal(ts[0].due?.date, '2026-12-01'); assert.equal(ts[1].scheduled?.date, '2026-12-02'); assert.equal(ts[2].done?.date, '2026-12-04'); assert.equal(ts[2].status, 'done');
});
test('a time after the date makes a timed entry; a date alone is all day', () => {
  const ts = parseTasks('- [ ] Call 📅 2026-12-01 14:30\n- [ ] Review due:: 2026-12-02T09:05\n- [ ] Day 📅 2026-12-03', P);
  assert.deepEqual(ts.map((t) => t.due?.time ?? null), ['14:30', '09:05', null]);
  const e = calendarEntries(ts); assert.deepEqual(e.map((x) => x.allDay), [false, false, true]);
});
test('bad dates are not read: 30 February, month 13, a time of 25:00 is dropped but the date stays', () => {
  const ts = parseTasks('- [ ] A 📅 2026-02-30\n- [ ] B due:: 2026-13-01\n- [ ] C 📅 2026-12-01 25:00', P);
  assert.equal(ts[0].due, null); assert.equal(ts[1].due, null); assert.deepEqual(ts[2].due, { date: '2026-12-01', time: null });
  assert.equal(isRealDate('2028-02-29'), true); assert.equal(isRealDate('2026-02-29'), false); assert.equal(isRealDate('1969-01-01'), false); assert.equal(isRealDate('abc'), false);
});
test('statuses: open, done (x or X), cancelled, in progress, other', () => {
  const ts = parseTasks('- [ ] a\n- [x] b\n- [X] c\n- [-] d\n- [/] e\n- [?] f', P);
  assert.deepEqual(ts.map((t) => t.status), ['open', 'done', 'done', 'cancelled', 'in-progress', 'other']);
});
test('bullets: dash, star, plus, numbered, nested and indented tasks are found; plain lists and text are not', () => {
  const md = '- [ ] one\n* [ ] two\n+ [ ] three\n1. [ ] four\n2) [ ] five\n    - [ ] six nested\n- not a task\n[ ] no bullet\n-[ ] no space';
  assert.deepEqual(parseTasks(md, P).map((t) => t.description), ['one', 'two', 'three', 'four', 'five', 'six nested']);
});
test('frontmatter and fenced code blocks are skipped, and an unclosed frontmatter is not', () => {
  const md = '---\ntitle: x\n- [ ] in frontmatter\n---\n- [ ] real\n```\n- [ ] in code\n```\n~~~\n- [ ] in tilde code\n~~~\n- [ ] after';
  assert.deepEqual(parseTasks(md, P).map((t) => t.description), ['real', 'after']);
  assert.equal(parseTasks('---\n- [ ] no closing line', P).length, 1);
});
test('windows line endings and old Mac line endings work', () => {
  assert.equal(parseTasks('- [ ] a\r\n- [ ] b\r\n', P).length, 2); assert.equal(parseTasks('- [ ] a\r- [ ] b', P).length, 2);
});
test('keys stay the same when lines move, differ between notes and between identical tasks in one note', () => {
  const a = parseTasks('- [ ] Pay 📅 2026-12-01', P)[0], b = parseTasks('\n\nintro\n- [ ] Pay 📅 2026-12-01', P)[0], c = parseTasks('- [ ] Pay 📅 2026-12-01', 'Other.md')[0];
  assert.equal(a.key, b.key); assert.notEqual(a.line, b.line); assert.notEqual(a.key, c.key);
  const two = parseTasks('- [ ] Same 📅 2026-12-01\n- [ ] Same 📅 2026-12-01', P); assert.notEqual(two[0].key, two[1].key); assert.match(two[1].key, new RegExp('^' + two[0].key + '-2$'));
  assert.equal(hash('x'), hash('x')); assert.match(hash('x'), /^[0-9a-f]{8}$/);
});
test('ticking a task changes its status but not its key', () => {
  const open = parseTasks('- [ ] Pay 📅 2026-12-01', P)[0], done = parseTasks('- [x] Pay 📅 2026-12-01 ✅ 2026-12-01', P)[0];
  assert.equal(open.key, done.key); assert.equal(done.status, 'done'); assert.equal(done.done?.date, '2026-12-01');
});
test('calendar entries: due beats scheduled, undated and empty tasks are left out, cancelled are left out, done can be left out, sorted by date and time', () => {
  const md = '- [ ] Later 📅 2026-12-09\n- [ ] Sched only ⏳ 2026-12-02\n- [ ] Both ⏳ 2026-12-01 📅 2026-12-05\n- [ ] No date\n- [-] Cancelled 📅 2026-12-03\n- [x] Done 📅 2026-12-04\n- [ ] 📅 2026-12-06\n- [ ] Timed 📅 2026-12-02 08:00';
  const tasks = parseTasks(md, P), e = calendarEntries(tasks);
  assert.deepEqual(e.map((x) => [x.title, x.date, x.source]), [['Sched only', '2026-12-02', 'scheduled'], ['Timed', '2026-12-02', 'due'], ['Done', '2026-12-04', 'due'], ['Both', '2026-12-05', 'due'], ['Later', '2026-12-09', 'due']]);
  assert.equal(e.find((x) => x.title === 'Done')?.done, true);
  assert.equal(calendarEntries(tasks, { includeDone: false }).some((x) => x.title === 'Done'), false);
  assert.equal(calendarEntries(tasks, { includeCancelled: true }).some((x) => x.title === 'Cancelled'), true);
});
test('odd input never throws: empty, huge line, emoji with no date, lone marks, unicode', () => {
  assert.deepEqual(parseTasks('', P), []);
  assert.equal(parseTasks('- [ ] ' + 'x'.repeat(200000) + ' 📅 2026-12-01', P)[0].due?.date, '2026-12-01');
  assert.equal(parseTasks('- [ ] Call 📅 soon ⏳ 🔁', P)[0].description, 'Call soon');
  assert.equal(parseTasks('- [ ] Zahlung für März 📅 2026-12-01 #Büro/Rechnung', P)[0].tags[0], '#Büro/Rechnung');
});
