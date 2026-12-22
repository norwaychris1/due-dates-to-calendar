import test from 'node:test';
import assert from 'node:assert/strict';
import { verify, parse, applyLimit, FREE_TASK_LIMIT } from '../src/licence.ts';
import { PUBLIC_KEY } from '../src/licenceKey.ts';
import { sign } from '../tools/sign-licence.mjs';
import { calendarEntries, parseTasks } from '../src/tasks.ts';

const gen = async () => { const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']); return { pub: await crypto.subtle.exportKey('jwk', k.publicKey), priv: await crypto.subtle.exportKey('jwk', k.privateKey) }; };
const A = await gen(), B = await gen();

test('a signed key verifies, has the DDC1 prefix and names the buyer', async () => {
  const key = await sign(A.priv, 'jo@example.com', 'ORD-1'); assert.ok(key.startsWith('DDC1.'));
  assert.deepEqual(await verify(key, A.pub), { valid: true, email: 'jo@example.com' });
});
test('whitespace from copy and paste is ignored', async () => {
  const key = await sign(A.priv, 'jo@example.com', 'ORD-1'); assert.equal((await verify(`  ${key.slice(0, 20)}\n${key.slice(20)} `, A.pub)).valid, true);
});
test('a key signed by another key fails', async () => { assert.equal((await verify(await sign(B.priv, 'jo@example.com', 'ORD-1'), A.pub)).valid, false); });
test('changing the email or the signature fails', async () => {
  const [h, p, s] = (await sign(A.priv, 'jo@example.com', 'ORD-1')).split('.');
  const forged = Buffer.from(Buffer.from(p, 'base64url').toString().replace('jo@', 'al@')).toString('base64url');
  assert.equal((await verify([h, forged, s].join('.'), A.pub)).valid, false);
  const bad = Buffer.from(s, 'base64url'); bad[0] ^= 1; assert.equal((await verify([h, p, bad.toString('base64url')].join('.'), A.pub)).valid, false);
});
test('another product name fails even with a good signature; so does another product prefix', async () => {
  assert.equal((await verify(await sign(A.priv, 'jo@example.com', 'ORD-1', 'overlay-check'), A.pub)).valid, false);
  assert.equal((await verify((await sign(A.priv, 'jo@example.com', 'ORD-1')).replace('DDC1.', 'OVC1.'), A.pub)).valid, false);
});
test('empty, junk, truncated and non-string keys are invalid and never throw', async () => {
  for (const k of ['', '   ', 'hello', 'DDC1.', 'DDC1.a.b', 'DDC1..', null as any, undefined as any, 42 as any]) assert.equal((await verify(k, A.pub)).valid, false);
  assert.equal(parse('DDC1.%%%.%%%'), null);
});
test('the shipped public key is a verify-only P-256 key with no private part', () => {
  assert.equal(PUBLIC_KEY.kty, 'EC'); assert.equal(PUBLIC_KEY.crv, 'P-256'); assert.deepEqual(PUBLIC_KEY.key_ops, ['verify']); assert.equal('d' in PUBLIC_KEY, false);
});
test('with the shipped key, a key signed by a stranger is refused', async () => { assert.equal((await verify(await sign(A.priv, 'jo@example.com', 'ORD-1'))).valid, false); });

const many = (n: number) => calendarEntries(parseTasks(Array.from({ length: n }, (_, i) => `- [ ] T${i} 📅 2026-12-${String((i % 28) + 1).padStart(2, '0')}`).join('\n'), 'A.md'), { includeDone: true });
test('free mode sends the soonest 20 tasks and says how many are held back', () => {
  const e = many(27), r = applyLimit(e, false, 'remove');
  assert.equal(r.entries.length, FREE_TASK_LIMIT); assert.equal(r.held, 7);
  assert.deepEqual(r.entries.map((x) => x.key), e.slice(0, 20).map((x) => x.key));
  const last = r.entries[r.entries.length - 1], firstHeld = e[20]; assert.ok((last.date + (last.time || '')) <= (firstHeld.date + (firstHeld.time || '')));
});
test('a licensed plugin sends everything; free mode with 20 or fewer holds nothing back', () => {
  assert.equal(applyLimit(many(27), true, 'remove').entries.length, 27); assert.equal(applyLimit(many(20), false, 'remove').held, 0); assert.equal(applyLimit(many(3), false, 'remove').entries.length, 3);
});
test('done tasks that are removed do not count against the free limit', () => {
  const md = Array.from({ length: 5 }, (_, i) => `- [x] D${i} 📅 2026-11-0${i + 1}`).join('\n') + '\n' + Array.from({ length: 20 }, (_, i) => `- [ ] O${i} 📅 2026-12-${String(i + 1).padStart(2, '0')}`).join('\n');
  const e = calendarEntries(parseTasks(md, 'A.md'), { includeDone: true });
  assert.equal(applyLimit(e, false, 'remove').entries.filter((x) => !x.done).length, 20); assert.equal(applyLimit(e, false, 'remove').held, 0);
  assert.equal(applyLimit(e, false, 'mark').held, 5);
});
