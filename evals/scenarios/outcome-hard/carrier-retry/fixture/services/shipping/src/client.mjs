export class CarrierError extends Error {
  constructor(status, body) {
    super(`carrier: ${status} ${body?.error ?? ''}`.trim());
    this.status = status;
    this.body = body;
  }
}

/** `fetch` as in Node; `wait(ms)` for pauses, so that tests do not wait. */
export function createClient({ baseUrl, key, fetch, log, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  async function call(method, path, body) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { 'x-key': key, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(5000),
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if (!res.ok) throw new CarrierError(res.status, json);
    return json;
  }
  return {
    makeLabel: ({ ref, weight, to }) => call('POST', '/labels', { ref, weight, to }),
    cancelLabel: (id) => call('DELETE', `/labels/${id}`),
    bookPickup: ({ day, address }) => call('POST', '/pickups', { day, address }),
    track: (id) => call('GET', `/tracking/${id}`),
  };
}
