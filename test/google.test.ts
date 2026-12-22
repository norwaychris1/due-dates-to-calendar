import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeGoogle } from './fakeGoogle.ts';
import { guarded } from '../src/http.ts';
import { authorizeUrl, challengeFor, exchangeCode, newPkce, readRedirect, refresh, validTokens, SCOPE } from '../src/pkce.ts';
import { startLoopback } from '../src/loopback.ts';
import { CalendarClient } from '../src/calendar.ts';
import { plan, runSync, removeAll, toEvent, DEFAULT_OPTIONS, type SyncState } from '../src/sync.ts';
import { calendarEntries, parseTasks } from '../src/tasks.ts';

const CFG = { clientId: 'client-123.apps.example' };
const entries = (md: string) => calendarEntries(parseTasks(md, 'Notes/A.md'), { includeDone: true });
async function signedIn(g = new FakeGoogle()) {
  const t = await exchangeCode(g.http, CFG, 'good-code', 'verifier', 'http://127.0.0.1:5555', g.now);
  let latest = t; const client = new CalendarClient(g.http, CFG, t, (n) => { latest = n; });
  return { g, client, tokens: () => latest };
}

test('PKCE: the challenge is the SHA-256 of the verifier (RFC 7636 example)', async () => {
  assert.equal(await challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  const a = await newPkce(), b = await newPkce(); assert.notEqual(a.verifier, b.verifier); assert.ok(a.verifier.length >= 43 && a.verifier.length <= 128);
});
test('the sign-in address carries the PKCE challenge, the narrow scope, the loopback address and no secret', async () => {
  const p = await newPkce(), q = new URL(authorizeUrl('cid', 'http://127.0.0.1:4242', p)).searchParams;
  assert.equal(q.get('code_challenge_method'), 'S256'); assert.equal(q.get('code_challenge'), p.challenge); assert.equal(q.get('scope'), SCOPE);
  assert.equal(q.get('redirect_uri'), 'http://127.0.0.1:4242'); assert.equal(q.get('response_type'), 'code'); assert.equal(q.get('client_secret'), null);
  assert.equal(SCOPE, 'https://www.googleapis.com/auth/calendar.events');
});
test('redirect reading: wrong state, an error from Google and a good answer', () => {
  assert.deepEqual(readRedirect('/?code=abc&state=s1', 's1'), { code: 'abc' });
  assert.deepEqual(readRedirect('/?code=abc&state=other', 's1'), { error: 'state_mismatch' });
  assert.deepEqual(readRedirect('/?error=access_denied&state=s1', 's1'), { error: 'access_denied' });
  assert.deepEqual(readRedirect('/?state=s1', 's1'), { error: 'no_code' });
});
test('the loopback listener answers once on 127.0.0.1, checks state and hands over the code', async () => {
  const lb = await startLoopback('st8'); assert.match(lb.redirectUri, /^http:\/\/127\.0\.0\.1:\d+$/);
  const res = await fetch(lb.redirectUri + '/?code=the-code&state=st8'); assert.equal(res.status, 200); await res.text();
  assert.deepEqual(await lb.result, { code: 'the-code' });
  const bad = await startLoopback('st8'); const r2 = await fetch(bad.redirectUri + '/?code=x&state=WRONG'); await r2.text();
  assert.equal(r2.status, 400); await assert.rejects(bad.result, /state_mismatch/);
});
test('code exchange sends the verifier and no secret unless one is set; a bad code is refused', async () => {
  const g = new FakeGoogle(); const t = await exchangeCode(g.http, CFG, 'good-code', 'v', 'http://127.0.0.1:1', g.now);
  assert.equal(t.refreshToken, 'refresh-1'); assert.equal(g.tokenCalls[0].code_verifier, 'v'); assert.equal('client_secret' in g.tokenCalls[0], false);
  await exchangeCode(g.http, { ...CFG, clientSecret: 'shh' }, 'good-code', 'v', 'http://127.0.0.1:1'); assert.equal(g.tokenCalls[1].client_secret, 'shh');
  await assert.rejects(exchangeCode(g.http, CFG, 'bad', 'v', 'http://127.0.0.1:1'), /did not accept/);
});
test('tokens are renewed a minute before they run out, and kept while fresh', async () => {
  const g = new FakeGoogle(); const t = await exchangeCode(g.http, CFG, 'good-code', 'v', 'u', 0);
  assert.equal(await validTokens(g.http, CFG, t, 1000), t);
  const n = await validTokens(g.http, CFG, t, 3_600_000 - 30_000); assert.notEqual(n, t); assert.equal(n.refreshToken, 'refresh-1'); assert.equal(g.accessCounter, 1);
  g.rejectRefresh = true; await assert.rejects(refresh(g.http, CFG, t), /Connect again/);
});
test('the client lists only calendars the user can write to, across pages', async () => {
  const { client } = await signedIn(); const list = await client.listCalendars();
  assert.deepEqual(list.map((c) => c.id), ['primary', 'team', 'holidays']); assert.deepEqual(list.filter((c) => c.writable).map((c) => c.id), ['primary', 'team']);
});
test('the guard blocks any host but Google', async () => {
  const g = new FakeGoogle(); const h = guarded(g.http);
  await assert.rejects(h({ url: 'https://example.com/x', method: 'POST', body: 'tasks' }), /Blocked/);
  assert.equal(g.requests.length, 0);
});

test('event mapping: all day ends the next day, timed uses the zone and length, key sits in a private property', () => {
  const [a, b] = entries('- [ ] Pay 📅 2026-12-31\n- [ ] Call 📅 2026-12-31 23:50');
  const all = toEvent(a, DEFAULT_OPTIONS), timed = toEvent(b, { ...DEFAULT_OPTIONS, timeZone: 'Europe/Oslo', durationMinutes: 45 });
  assert.deepEqual(all.start, { date: '2026-12-31' }); assert.deepEqual(all.end, { date: '2027-01-01' });
  assert.deepEqual(timed.start, { dateTime: '2026-12-31T23:50:00', timeZone: 'Europe/Oslo' }); assert.deepEqual(timed.end, { dateTime: '2027-01-01T00:35:00', timeZone: 'Europe/Oslo' });
  assert.equal(all.extendedProperties.private.ddtcKey, a.key); assert.equal(all.summary, 'Pay');
});

test('first run creates one event per dated task; a second run changes nothing', async () => {
  const { g, client } = await signedIn(); const e = entries('- [ ] One 📅 2026-12-01\n- [ ] Two ⏳ 2026-12-02 09:00\n- [ ] No date\n- [-] Cancelled 📅 2026-12-03');
  const r1 = await runSync(client, 'primary', e, {});
  assert.deepEqual([r1.created, r1.updated, r1.removed, r1.errors.length], [2, 0, 0, 0]); assert.equal(g.events.size, 2);
  const writes = g.requests.length; const r2 = await runSync(client, 'primary', e, r1.state);
  assert.deepEqual([r2.created, r2.unchanged], [0, 2]); assert.equal(g.requests.length, writes, 'no calls at all when nothing changed');
});
test('moving a due date changes the same event instead of deleting and making another', async () => {
  const { g, client } = await signedIn(); const s0 = (await runSync(client, 'primary', entries('- [ ] Ship it 📅 2026-12-01'), {})).state;
  const id = Object.values(s0)[0].eventId;
  const r = await runSync(client, 'primary', entries('- [ ] Ship it 📅 2026-12-05'), s0);
  assert.deepEqual([r.created, r.updated, r.removed], [0, 1, 0]); assert.equal(g.events.size, 1);
  assert.deepEqual(g.events.get(id)!.start, { date: '2026-12-05' }); assert.deepEqual(Object.values(r.state).map((t) => t.eventId), [id]); assert.equal(Object.keys(r.state).length, 1);
});
test('with two tasks of the same words, the one that changed date is the one moved; the other event is untouched', async () => {
  const { g, client } = await signedIn(); const s0 = (await runSync(client, 'primary', entries('- [ ] Call 📅 2026-12-01\n- [ ] Call 📅 2026-12-02'), {})).state;
  const r = await runSync(client, 'primary', entries('- [ ] Call 📅 2026-12-01\n- [ ] Call 📅 2026-12-09'), s0);
  assert.deepEqual([r.created, r.removed, r.updated], [0, 0, 1]); assert.equal(g.events.size, 2);
  // two old events gone and two new tasks with the same words: ambiguous, so they are not paired
  const s1 = r.state; const amb = await runSync(client, 'primary', entries('- [ ] Call 📅 2026-12-20\n- [ ] Call 📅 2026-12-21'), s1);
  assert.deepEqual([amb.created, amb.removed, amb.updated], [2, 2, 0]); assert.equal(g.events.size, 2);
});
test('a changed time or setting updates the event in place', async () => {
  const { g, client } = await signedIn(); const md = '- [ ] Call 📅 2026-12-01 10:00'; const s0 = (await runSync(client, 'primary', entries(md), {})).state;
  const r = await runSync(client, 'primary', entries(md), s0, { ...DEFAULT_OPTIONS, durationMinutes: 90 });
  assert.equal(r.updated, 1); assert.equal([...g.events.values()][0].end.dateTime, '2026-12-01T11:30:00');
});
test('ticking a task removes its event; with the tick setting it is kept and marked', async () => {
  const { g, client } = await signedIn(); const s0 = (await runSync(client, 'primary', entries('- [ ] Pay 📅 2026-12-01'), {})).state;
  const done = entries('- [x] Pay 📅 2026-12-01 ✅ 2026-12-01');
  const marked = await runSync(client, 'primary', done, s0, { ...DEFAULT_OPTIONS, doneTasks: 'mark' });
  assert.equal(g.events.size, 1); assert.equal([...g.events.values()][0].summary, '✓ Pay'); assert.equal(marked.updated + marked.created >= 1, true);
  const gone = await runSync(client, 'primary', done, s0, DEFAULT_OPTIONS); assert.equal(g.events.size, 0); assert.equal(gone.removed, 1);
});
test('deleting a task line removes its event, and only events the plugin tracked', async () => {
  const { g, client } = await signedIn();
  g.events.set('foreign', { id: 'foreign', calendarId: 'primary', summary: 'Dentist', start: {}, end: {}, extendedProperties: {} });
  const s0 = (await runSync(client, 'primary', entries('- [ ] A 📅 2026-12-01\n- [ ] B 📅 2026-12-02'), {})).state;
  const r = await runSync(client, 'primary', entries('- [ ] A 📅 2026-12-01'), s0);
  assert.equal(r.removed, 1); assert.deepEqual([...g.events.values()].map((e) => e.summary).sort(), ['A', 'Dentist']);
});
test('an event the user deleted in the calendar is made again; one already gone is not an error on removal', async () => {
  const { g, client } = await signedIn(); const md = '- [ ] A 📅 2026-12-01\n- [ ] B 📅 2026-12-02';
  const s0 = (await runSync(client, 'primary', entries(md), {})).state;
  g.events.clear();
  const changed = await runSync(client, 'primary', entries('- [ ] A 📅 2026-12-01 08:00\n- [ ] B 📅 2026-12-02'), s0);
  assert.equal(changed.recreated, 1); assert.equal(changed.errors.length, 0); assert.equal(g.events.size, 1);
  const r = await runSync(client, 'primary', entries('- [ ] A 📅 2026-12-01 08:00'), changed.state); assert.equal(r.removed, 1); assert.deepEqual(r.errors, []);
});
test('safety stop: if most tracked tasks vanish at once, nothing is removed', async () => {
  const { g, client } = await signedIn(); const lines = Array.from({ length: 8 }, (_, i) => `- [ ] Task ${i} 📅 2026-12-0${i + 1}`).join('\n');
  const s0 = (await runSync(client, 'primary', entries(lines), {})).state; assert.equal(g.events.size, 8);
  const r = await runSync(client, 'primary', [], s0); assert.match(r.stopped!, /Nothing was removed/); assert.equal(g.events.size, 8); assert.equal(Object.keys(r.state).length, 8);
  const few = await runSync(client, 'primary', entries('- [ ] Task 0 📅 2026-12-01\n- [ ] Task 1 📅 2026-12-02\n- [ ] Task 2 📅 2026-12-03\n- [ ] Task 3 📅 2026-12-04\n- [ ] Task 4 📅 2026-12-05'), s0);
  assert.equal(few.removed, 3); assert.equal(g.events.size, 5);
});
test('errors do not lose state: a failed create is reported and tried again on the next run', async () => {
  const { g, client } = await signedIn(); const e = entries('- [ ] A 📅 2026-12-01\n- [ ] B 📅 2026-12-02');
  g.failNextWrite = 500; const r1 = await runSync(client, 'primary', e, {});
  assert.equal(r1.errors.length, 1); assert.equal(r1.created, 1); const r2 = await runSync(client, 'primary', e, r1.state); assert.equal(r2.created, 1); assert.equal(g.events.size, 2);
});
test('a rate limit stops the run cleanly and keeps what was done', async () => {
  const { g, client } = await signedIn(); const e = entries('- [ ] A 📅 2026-12-01\n- [ ] B 📅 2026-12-02\n- [ ] C 📅 2026-12-03');
  g.failNextWrite = 429; const r = await runSync(client, 'primary', e, {}); assert.match(r.errors[0], /slow down/); assert.equal(r.created, 0); assert.equal(g.events.size, 0);
});
test('the access token is renewed during a run without signing in again, and the new token is handed back', async () => {
  const g = new FakeGoogle(); const t = await exchangeCode(g.http, CFG, 'good-code', 'v', 'u', 0); // already expired against the real clock
  let latest = t; const client = new CalendarClient(g.http, CFG, t, (n) => { latest = n; });
  const r = await runSync(client, 'primary', entries('- [ ] A 📅 2026-12-01'), {}); assert.equal(r.created, 1); assert.notEqual(latest.accessToken, 'access-0'); assert.equal(latest.refreshToken, 'refresh-1');
});
test('events carry only the task title, the note path and the key; nothing else about the vault or the user', async () => {
  const { g, client } = await signedIn(); await runSync(client, 'primary', entries('- [ ] Call mum #family 📅 2026-12-01'), {});
  const ev = [...g.events.values()][0]; assert.deepEqual(Object.keys(ev).sort(), ['calendarId', 'description', 'end', 'extendedProperties', 'id', 'start', 'summary']);
  assert.ok(g.requests.every((r) => new URL(r.url).host === 'www.googleapis.com' || new URL(r.url).host === 'oauth2.googleapis.com'));
});
test('remove all takes away every event made, and keeps the ones that failed', async () => {
  const { g, client } = await signedIn(); const s0 = (await runSync(client, 'primary', entries('- [ ] A 📅 2026-12-01\n- [ ] B 📅 2026-12-02'), {})).state;
  g.failNextWrite = 500; const r1 = await removeAll(client, 'primary', s0); assert.equal(r1.removed, 1); assert.equal(Object.keys(r1.state).length, 1);
  const r2 = await removeAll(client, 'primary', r1.state); assert.equal(r2.removed, 1); assert.equal(g.events.size, 0);
});
test('plan() is a dry run: it calls nothing', async () => {
  const p = plan(entries('- [ ] A 📅 2026-12-01\n- [x] B 📅 2026-12-02'), {} as SyncState, DEFAULT_OPTIONS); assert.deepEqual(p.upsert.map((u) => u.title), ['A']); assert.deepEqual(p.remove, []);
});

test('the built-in client is used unless the user typed their own', async () => {
  const { pickClient } = await import('../src/googleClient.ts');
  const built = { clientId: 'built.apps.googleusercontent.com', clientSecret: 'shipped' };
  assert.deepEqual(pickClient('', '', built), { clientId: 'built.apps.googleusercontent.com', clientSecret: 'shipped' });
  assert.deepEqual(pickClient(' mine ', '', built), { clientId: 'mine', clientSecret: undefined });
  assert.deepEqual(pickClient('mine', 's', built), { clientId: 'mine', clientSecret: 's' });
  assert.equal(pickClient('', '', { clientId: '', clientSecret: '' }), null);
});

test('the loopback page escapes the error text from the address', async () => {
  const { PAGE } = await import('../src/loopback.ts');
  const html = PAGE('The sign-in did not finish (<script>alert(1)</script>).');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
});
