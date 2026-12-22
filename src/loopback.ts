// Listens on 127.0.0.1 only, once, for Google's answer. Desktop Obsidian only (needs Node's http).
import { createServer, type Server } from 'http';
import { readRedirect } from './pkce.ts';

export interface Loopback { redirectUri: string; result: Promise<{ code: string }>; close: () => void }

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
// The message can carry Google's error text from the address, so it is escaped.
export const PAGE = (msg: string) => '<!doctype html><meta charset="utf-8"><title>Due Dates to Calendar</title><body style="font-family:sans-serif;max-width:32em;margin:4em auto"><p>' + esc(msg) + '</p>';

export function startLoopback(state: string, timeoutMs = 5 * 60_000): Promise<Loopback> {
  return new Promise((resolveStart, rejectStart) => {
    let server: Server;
    let done: (v: { code: string }) => void, fail: (e: Error) => void;
    const result = new Promise<{ code: string }>((res, rej) => { done = res; fail = rej; });
    result.catch(() => {}); // the caller handles it; no unhandled rejection if it never awaits
    const timer = setTimeout(() => { fail(new Error('The Google sign-in took too long. Try again.')); close(); }, timeoutMs);
    function close(): void { clearTimeout(timer); server.close(); server.closeAllConnections?.(); }
    server = createServer((req, res) => {
      if (!req.url || !req.url.startsWith('/?') && req.url !== '/') { res.writeHead(404).end(); return; }
      const r = readRedirect(req.url, state);
      if ('error' in r) { res.writeHead(400, { 'Content-Type': 'text/html' }).end(PAGE('The sign-in did not finish (' + r.error + '). You can close this tab.')); fail(new Error('Google sign-in failed: ' + r.error)); close(); return; }
      res.writeHead(200, { 'Content-Type': 'text/html' }).end(PAGE('You are connected. You can close this tab and go back to Obsidian.'));
      done(r); close();
    });
    server.on('error', (e) => { clearTimeout(timer); rejectStart(e); });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') { rejectStart(new Error('No port')); return; }
      resolveStart({ redirectUri: 'http://127.0.0.1:' + addr.port, result, close });
    });
  });
}
