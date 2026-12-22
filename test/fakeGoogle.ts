// An in-memory stand-in for Google's token and Calendar endpoints. Records every request it gets.
import type { HttpFn, HttpRequest } from '../src/http.ts';

export interface FakeEvent { id: string; calendarId: string; summary: string; start: any; end: any; extendedProperties: any; description?: string }
export class FakeGoogle {
  events = new Map<string, FakeEvent>();
  requests: HttpRequest[] = [];
  now = 1_000_000;
  accessCounter = 0;
  tokenCalls: Array<Record<string, string>> = [];
  rejectRefresh = false;
  failNextWrite: number | null = null;
  private n = 0;
  calendars = [{ id: 'primary', summary: 'Me', accessRole: 'owner' }, { id: 'team', summary: 'Team', accessRole: 'writer' }, { id: 'holidays', summary: 'Holidays', accessRole: 'reader' }];

  http: HttpFn = async (req) => {
    this.requests.push(req);
    const u = new URL(req.url);
    if (u.host === 'oauth2.googleapis.com' && u.pathname === '/token') {
      const f = Object.fromEntries(new URLSearchParams(req.body || '')); this.tokenCalls.push(f);
      if (f.grant_type === 'refresh_token') {
        if (this.rejectRefresh) return { status: 400, json: { error: 'invalid_grant' } };
        return { status: 200, json: { access_token: 'access-' + (++this.accessCounter), expires_in: 3600 } };
      }
      if (f.code === 'good-code' && f.code_verifier) return { status: 200, json: { access_token: 'access-0', refresh_token: 'refresh-1', expires_in: 3600 } };
      return { status: 400, json: { error: 'invalid_grant' } };
    }
    if (u.host !== 'www.googleapis.com') return { status: 0, json: null };
    if (!/^Bearer access-\d+$/.test(req.headers?.Authorization || '')) return { status: 401, json: { error: { message: 'bad token' } } };
    const path = decodeURIComponent(u.pathname.replace('/calendar/v3', ''));
    if (req.method === 'GET' && path === '/users/me/calendarList') {
      const all = this.calendars, t = u.searchParams.get('pageToken');
      return t ? { status: 200, json: { items: all.slice(2) } } : { status: 200, json: { items: all.slice(0, 2), nextPageToken: 'p2' } };
    }
    const m = /^\/calendars\/([^/]+)\/events(?:\/(.+))?$/.exec(path); if (!m) return { status: 404, json: {} };
    const [, cal, id] = m;
    if (this.failNextWrite !== null && req.method !== 'GET') { const s = this.failNextWrite; this.failNextWrite = null; return { status: s, json: { error: { message: 'forced ' + s } } }; }
    if (req.method === 'POST' && !id) { const body = JSON.parse(req.body!); const ev = { id: 'ev' + (++this.n), calendarId: cal, ...body }; this.events.set(ev.id, ev); return { status: 200, json: ev }; }
    const ev = id ? this.events.get(id) : undefined;
    if (req.method === 'PATCH') { if (!ev || ev.calendarId !== cal) return { status: 404, json: {} }; Object.assign(ev, JSON.parse(req.body!)); return { status: 200, json: ev }; }
    if (req.method === 'DELETE') { if (!ev || ev.calendarId !== cal) return { status: 410, json: {} }; this.events.delete(id!); return { status: 204, json: null }; }
    return { status: 404, json: {} };
  };
}
