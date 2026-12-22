// Offline licence check, same form as the other Urgesta products (apps/overlay-check/src/licence.js). No network call, ever.
// Key format: DDC1.<base64url payload>.<base64url signature>. payload = "email|due-dates-to-calendar|order id".
// Signature: ECDSA P-256 over SHA-256, raw r||s (what WebCrypto makes).
import type { CalendarEntry } from './tasks.ts';
import { PUBLIC_KEY } from './licenceKey.ts';

export const PRODUCT = 'due-dates-to-calendar';
export const PREFIX = 'DDC1';
export const FREE_TASK_LIMIT = 20;

function b64uToBytes(s: string): Uint8Array {
  let b = s.replace(/-/g, '+').replace(/_/g, '/'); while (b.length % 4) b += '=';
  const bin = atob(b), out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out;
}
export interface ParsedKey { payloadBytes: Uint8Array; sig: Uint8Array; email: string; product: string; order: string }
export function parse(key: string): ParsedKey | null {
  const p = String(key || '').replace(/\s+/g, '').split('.');
  if (p.length !== 3 || p[0] !== PREFIX || !p[1] || !p[2]) return null;
  try {
    const payloadBytes = b64uToBytes(p[1]), parts = new TextDecoder().decode(payloadBytes).split('|');
    if (parts.length !== 3 || !parts[0] || !parts[2]) return null;
    return { payloadBytes, sig: b64uToBytes(p[2]), email: parts[0], product: parts[1], order: parts[2] };
  } catch { return null; }
}
// Resolves { valid, email? }. Never throws. `publicJwk` is only changed by tests.
export async function verify(key: string, publicJwk: JsonWebKey = PUBLIC_KEY): Promise<{ valid: boolean; email?: string }> {
  try {
    const k = parse(key);
    if (!k || k.product !== PRODUCT || k.sig.length !== 64 || !crypto.subtle) return { valid: false };
    const pub = await crypto.subtle.importKey('jwk', publicJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, k.sig as BufferSource, k.payloadBytes as BufferSource);
    return ok ? { valid: true, email: k.email } : { valid: false };
  } catch { return { valid: false }; }
}

// Free mode: the soonest FREE_TASK_LIMIT tasks go to the calendar. A licensed plugin sends all of them. Done tasks that the setting
// removes do not count against the limit. Entries come sorted by date from calendarEntries().
export function applyLimit(entries: CalendarEntry[], licensed: boolean, doneTasks: 'remove' | 'mark'): { entries: CalendarEntry[]; held: number } {
  if (licensed) return { entries, held: 0 };
  const wanted = entries.filter((e) => !(e.done && doneTasks === 'remove'));
  const kept = wanted.slice(0, FREE_TASK_LIMIT);
  return { entries: kept, held: wanted.length - kept.length };
}
