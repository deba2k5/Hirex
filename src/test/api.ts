import { vi } from 'vitest';

type Handler = (body: unknown, url: URL) => unknown | [number, unknown];
export interface ApiCall { method: string; path: string; body: unknown; headers: Record<string, string> }

/**
 * Answers fetch() for the app's API. Routes are "METHOD /path" (query ignored). A handler returns the JSON body,
 * or [status, body]. An unknown route fails the test, so nothing reaches a real server.
 */
export function mockApi(routes: Record<string, Handler>) {
  const calls: ApiCall[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input), 'http://localhost');
    const method = (init.method ?? 'GET').toUpperCase();
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, path: url.pathname, body, headers: (init.headers ?? {}) as Record<string, string> });
    const handler = routes[`${method} ${url.pathname}`];
    if (!handler) throw new Error(`unexpected request in a test: ${method} ${url.pathname}`);
    const out = await handler(body, url);
    const [status, json] = Array.isArray(out) && typeof out[0] === 'number' ? (out as [number, unknown]) : [200, out];
    return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock, called: (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path) };
}
