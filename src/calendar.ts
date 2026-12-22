// A small Google Calendar client: list the user's calendars, then create, change and delete events the plugin made.
import type { HttpFn, HttpResponse } from './http.ts';
import { validTokens, type ClientConfig, type Tokens } from './pkce.ts';

const API = 'https://www.googleapis.com/calendar/v3';
export const KEY_PROPERTY = 'ddtcKey'; // private extended property holding the task key
export interface CalendarInfo { id: string; name: string; writable: boolean }
export interface EventBody { summary: string; description?: string; start: { date?: string; dateTime?: string; timeZone?: string }; end: { date?: string; dateTime?: string; timeZone?: string }; extendedProperties: { private: Record<string, string> } }
export class ApiError extends Error { status: number; constructor(status: number, msg: string) { super(msg); this.status = status; } }

export class CalendarClient {
  private http: HttpFn; private cfg: ClientConfig; private tokens: Tokens; private onTokens: (t: Tokens) => void;
  constructor(http: HttpFn, cfg: ClientConfig, tokens: Tokens, onTokens: (t: Tokens) => void = () => {}) { this.http = http; this.cfg = cfg; this.tokens = tokens; this.onTokens = onTokens; }

  private async call(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<HttpResponse> {
    const t = await validTokens(this.http, this.cfg, this.tokens);
    if (t !== this.tokens) { this.tokens = t; this.onTokens(t); }
    const r = await this.http({ url: API + path, method, headers: { Authorization: 'Bearer ' + t.accessToken, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 429 || r.status === 403 && /rateLimit|userRateLimit/i.test(JSON.stringify(r.json ?? ''))) throw new ApiError(429, 'Google asked us to slow down. Try again in a minute.');
    return r;
  }
  private fail(r: HttpResponse, what: string): never { throw new ApiError(r.status, what + ' failed (' + (r.json?.error?.message || r.status) + ').'); }

  async listCalendars(): Promise<CalendarInfo[]> {
    const out: CalendarInfo[] = []; let page = '';
    do {
      const r = await this.call('GET', '/users/me/calendarList?minAccessRole=writer' + (page ? '&pageToken=' + encodeURIComponent(page) : ''));
      if (r.status !== 200) this.fail(r, 'Listing calendars');
      for (const c of r.json.items || []) out.push({ id: c.id, name: c.summaryOverride || c.summary || c.id, writable: c.accessRole === 'owner' || c.accessRole === 'writer' });
      page = r.json.nextPageToken || '';
    } while (page);
    return out;
  }
  async insert(calendarId: string, e: EventBody): Promise<string> {
    const r = await this.call('POST', '/calendars/' + encodeURIComponent(calendarId) + '/events', e);
    if (r.status !== 200 || !r.json?.id) this.fail(r, 'Creating an event'); return r.json.id as string;
  }
  // Returns false when the event is gone (the user deleted it in the calendar), so the caller can make it again.
  async update(calendarId: string, eventId: string, e: EventBody): Promise<boolean> {
    const r = await this.call('PATCH', '/calendars/' + encodeURIComponent(calendarId) + '/events/' + encodeURIComponent(eventId), e);
    if (r.status === 404 || r.status === 410) return false;
    if (r.status !== 200) this.fail(r, 'Changing an event');
    if (r.json?.status === 'cancelled') return false; return true;
  }
  // A missing event counts as deleted.
  async remove(calendarId: string, eventId: string): Promise<void> {
    const r = await this.call('DELETE', '/calendars/' + encodeURIComponent(calendarId) + '/events/' + encodeURIComponent(eventId));
    if (r.status !== 204 && r.status !== 200 && r.status !== 404 && r.status !== 410) this.fail(r, 'Deleting an event');
  }
}
