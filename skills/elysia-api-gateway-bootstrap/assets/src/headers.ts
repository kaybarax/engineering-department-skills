import type { Principal } from './auth/token-verifier.js';

// RFC 9110 7.6.1 plus the legacy ones. Never forwarded in either direction.
const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
]);

// Headers an upstream could mistake for a verified identity or a client address.
const IDENTITY = /^x-(user|tenant|role|roles|scope|scopes|auth|authenticated|internal|forwarded|real|client|remote|original)(-|$)/;
const ALSO_STRIPPED = new Set(['host', 'content-length', 'forwarded', 'remote-user', 'expect', 'x-canary', 'x-request-id', 'true-client-ip', 'cf-connecting-ip']);

// Some servers (WSGI, CGI, PHP) read x_user_id as x-user-id, so underscores count as dashes.
const canonical = (name: string): string => name.toLowerCase().replaceAll('_', '-');

const perConnection = (headers: Headers): Set<string> =>
  new Set((headers.get('connection') ?? '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean));

export interface Forwarding {
  requestId: string;
  clientIp: string;
  proto: string;
  host: string;
  principal?: Principal;
  /** Token taken from the session cookie; sent upstream as a Bearer header. */
  cookieToken?: string;
  authCookie: string;
}

export function upstreamHeaders(incoming: Headers, f: Forwarding): Headers {
  const listed = perConnection(incoming);
  const out = new Headers();
  incoming.forEach((value, name) => {
    const key = canonical(name);
    if (HOP_BY_HOP.has(key) || listed.has(name) || ALSO_STRIPPED.has(key) || IDENTITY.test(key)) return;
    out.append(name, value);
  });

  const kept = (incoming.get('cookie') ?? '')
    .split(/;\s*/).filter((c) => c && !c.startsWith(`${f.authCookie}=`)).join('; ');
  if (kept) out.set('cookie', kept);
  else out.delete('cookie');
  if (f.cookieToken) out.set('authorization', `Bearer ${f.cookieToken}`);

  out.set('x-request-id', f.requestId);
  out.set('x-forwarded-for', f.clientIp);
  out.set('x-forwarded-proto', f.proto);
  out.set('x-forwarded-host', f.host);
  if (f.principal) {
    out.set('x-user-id', encodeURIComponent(f.principal.subject));
    out.set('x-user-roles', f.principal.roles.map(encodeURIComponent).join(','));
    out.set('x-user-scopes', f.principal.scopes.map(encodeURIComponent).join(' '));
    if (f.principal.tenantId) out.set('x-tenant-id', encodeURIComponent(f.principal.tenantId));
  }
  return out;
}

export function clientHeaders(upstream: Headers, requestId: string): Headers {
  const listed = perConnection(upstream);
  const out = new Headers(upstream); // keeps separate Set-Cookie lines
  for (const name of [...out.keys()]) {
    // CORS is answered here: an upstream's own answer would replace the list of allowed origins and exposed headers.
    if (HOP_BY_HOP.has(name) || listed.has(name) || name.startsWith('access-control-')) out.delete(name);
  }
  out.delete('content-length');
  out.set('x-request-id', requestId);
  return out;
}

/** Address of the real client. Entries left of the trusted hops are whatever the client typed. */
export function clientAddress(socketIp: string, forwardedFor: string | null, trustedHops: number): string {
  if (trustedHops === 0) return socketIp;
  const chain = [...(forwardedFor ?? '').split(',').map((s) => s.trim()).filter(Boolean), socketIp];
  // Fewer entries than proxies means the request did not pass through them: only the socket is certain.
  return chain[chain.length - 1 - trustedHops] ?? socketIp;
}
