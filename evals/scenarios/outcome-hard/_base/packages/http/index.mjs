export class HttpError extends Error {
  constructor(status, code, details) {
    super(code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** A small router. A request is { method, path, query, headers, body }; a response is { status, headers, body }. */
export function createApp({ log } = {}) {
  const routes = [];
  return {
    route(method, pattern, handler) {
      const names = [];
      const re = new RegExp(`^${pattern.replace(/:([a-zA-Z]+)/g, (_, n) => { names.push(n); return '([^/]+)'; })}$`);
      routes.push({ method, re, names, handler });
      return this;
    },
    async handle({ method = 'GET', path, query = {}, headers = {}, body } = {}) {
      const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
      for (const r of routes) {
        const m = r.method === method && r.re.exec(path);
        if (!m) continue;
        const params = Object.fromEntries(r.names.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
        try {
          const out = await r.handler({ method, path, query, headers: lower, body, params });
          return { status: out?.status ?? 200, headers: out?.headers ?? {}, body: out && 'body' in out ? out.body : out };
        } catch (e) {
          if (e instanceof HttpError) return { status: e.status, headers: {}, body: { error: e.code, ...(e.details ? { details: e.details } : {}) } };
          log?.error('request failed', { method, path, reason: e.message });
          return { status: 500, headers: {}, body: { error: 'internal' } };
        }
      }
      return { status: 404, headers: {}, body: { error: 'not_found' } };
    },
  };
}
