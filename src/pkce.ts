// OAuth 2.0 for a desktop app: PKCE, and a loopback address on this computer for the answer. No server of ours.
import type { HttpFn } from './http.ts';

export const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
// The narrowest scope that lets the plugin create, change and delete events. It cannot read other calendars' settings or share them.
export const SCOPE = 'https://www.googleapis.com/auth/calendar.events';

export function base64url(bytes: Uint8Array): string {
  let s = ''; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function randomString(byteLength = 32): string { return base64url(crypto.getRandomValues(new Uint8Array(byteLength))); }
export async function challengeFor(verifier: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

export interface Pkce { verifier: string; challenge: string; state: string }
export async function newPkce(): Promise<Pkce> { const verifier = randomString(48); return { verifier, challenge: await challengeFor(verifier), state: randomString(16) }; }

export function authorizeUrl(clientId: string, redirectUri: string, p: Pkce): string {
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPE, code_challenge: p.challenge, code_challenge_method: 'S256', state: p.state, access_type: 'offline', prompt: 'consent' });
  return AUTH_URL + '?' + q.toString();
}

export interface Tokens { accessToken: string; refreshToken: string; expiresAt: number }
export class AuthError extends Error {}

function form(o: Record<string, string>): string { return new URLSearchParams(o).toString(); }
const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };

// clientSecret is optional: Google may issue one for a desktop client, but it is not confidential, so it is never in the code. The user or the Mac row types it into settings if Google asks for it.
export interface ClientConfig { clientId: string; clientSecret?: string }

export async function exchangeCode(http: HttpFn, c: ClientConfig, code: string, verifier: string, redirectUri: string, now = Date.now()): Promise<Tokens> {
  const body: Record<string, string> = { client_id: c.clientId, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirectUri };
  if (c.clientSecret) body.client_secret = c.clientSecret;
  const r = await http({ url: TOKEN_URL, method: 'POST', headers: FORM, body: form(body) });
  if (r.status !== 200 || !r.json?.access_token) throw new AuthError('Google did not accept the sign-in (' + (r.json?.error || r.status) + ').');
  if (!r.json.refresh_token) throw new AuthError('Google gave no long-lived sign-in. Disconnect and connect again.');
  return { accessToken: r.json.access_token, refreshToken: r.json.refresh_token, expiresAt: now + (Number(r.json.expires_in) || 3600) * 1000 };
}

export async function refresh(http: HttpFn, c: ClientConfig, t: Tokens, now = Date.now()): Promise<Tokens> {
  const body: Record<string, string> = { client_id: c.clientId, refresh_token: t.refreshToken, grant_type: 'refresh_token' };
  if (c.clientSecret) body.client_secret = c.clientSecret;
  const r = await http({ url: TOKEN_URL, method: 'POST', headers: FORM, body: form(body) });
  if (r.status !== 200 || !r.json?.access_token) throw new AuthError(r.json?.error === 'invalid_grant' ? 'Google has ended this sign-in. Connect again.' : 'Could not renew the Google sign-in (' + (r.json?.error || r.status) + ').');
  return { accessToken: r.json.access_token, refreshToken: r.json.refresh_token || t.refreshToken, expiresAt: now + (Number(r.json.expires_in) || 3600) * 1000 };
}

// A valid access token, renewed a minute early. Returns the same object when nothing changed.
export async function validTokens(http: HttpFn, c: ClientConfig, t: Tokens, now = Date.now()): Promise<Tokens> {
  return t.expiresAt - 60_000 > now ? t : refresh(http, c, t, now);
}

// What Google sends back to the loopback address: ?code=...&state=... or ?error=...
export function readRedirect(requestUrl: string, expectedState: string): { code: string } | { error: string } {
  const q = new URL(requestUrl, 'http://127.0.0.1').searchParams;
  if (q.get('error')) return { error: q.get('error') as string };
  if (q.get('state') !== expectedState) return { error: 'state_mismatch' };
  const code = q.get('code'); return code ? { code } : { error: 'no_code' };
}
