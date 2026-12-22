// The one way the plugin talks to the network. The plugin passes Obsidian's requestUrl; tests pass a fake Google.
export interface HttpRequest { url: string; method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; headers?: Record<string, string>; body?: string }
export interface HttpResponse { status: number; json: any }
export type HttpFn = (req: HttpRequest) => Promise<HttpResponse>;
// Only these hosts may ever be called. Nothing about the user or the tasks goes anywhere else.
export const ALLOWED_HOSTS = ['oauth2.googleapis.com', 'www.googleapis.com'];
export function guarded(inner: HttpFn): HttpFn {
  return (req) => {
    const host = new URL(req.url).hostname;
    if (!ALLOWED_HOSTS.includes(host)) return Promise.reject(new Error('Blocked call to ' + host));
    return inner(req);
  };
}
