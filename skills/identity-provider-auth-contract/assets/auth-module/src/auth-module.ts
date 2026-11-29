// Browser login for one app: authorization code + PKCE at any OpenID Connect provider, tokens in HttpOnly cookies.
// `createAuthModule(...).handle` is a plain Request -> Response function; adapters/ shows where it can run.
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';

import * as oidc from 'openid-client';

import { AUTH_PATHS, cookieWriteAllowed, safeReturnPath, toMe, type LogoutResult, type Me } from './auth-contract';
import type { AuthConfig } from './config';
import { contractLog, type Log } from './log';
import { createSealing } from './sealing';
import type { SessionStore } from './session-store';
import { InvalidTokenError, VerifierUnavailableError, bearerToken, type TokenVerifier } from './token-verifier';

export interface Dependencies {
  config: AuthConfig;
  verifier: TokenVerifier;
  sessions: SessionStore;
  log?: Log;
  now?: () => number;
}

interface Login { state: string; nonce: string; verifier: string; returnTo: string; expiresAt: number }
interface Session {
  subject: string;
  generation: number;
  rotatedAt: number;
  endsAt: number;
  accessToken: string;
  accessExpiresAt: number;
  refreshToken?: string;
  idToken?: string;
}

const LOGIN_SECONDS = 600;
const COOKIE_LIMIT = 4096;
const AUTH_PATH = '/api/v1/auth';
const SAVE_RETRY_MS = [50, 250];

class AuthError extends Error {
  readonly status: number;
  readonly code: string;
  readonly clear: boolean;
  constructor(status: number, code: string, message: string, clear = false) {
    super(message);
    this.status = status;
    this.code = code;
    this.clear = clear;
  }
}

function readCookie(request: Request, name: string): string | undefined {
  const pair = (request.headers.get('cookie') ?? '').split(/;\s*/).find((c) => c.startsWith(`${name}=`));
  return pair?.slice(name.length + 1) || undefined;
}

function clientAuth(config: AuthConfig): oidc.ClientAuth {
  if (!config.clientSecret) return oidc.None();
  return config.clientAuthMethod === 'client_secret_basic' ? oidc.ClientSecretBasic(config.clientSecret) : oidc.ClientSecretPost(config.clientSecret);
}

/** Name, message and OAuth code only: never a token or a response body. */
function describe(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  const code = error instanceof oidc.ResponseBodyError || error instanceof oidc.AuthorizationResponseError ? ` (${error.error})` : '';
  return `${error.name}: ${error.message}${code}`;
}

export function createAuthModule({ config, verifier, sessions, log = contractLog('auth'), now = Date.now }: Dependencies) {
  const sealing = createSealing(config.sessionKey);
  const prefix = config.secureCookies ? '__Secure-' : '';
  const sessionCookie = `${prefix}auth_session`;
  const loginCookie = (state: string) => `${prefix}auth_login_${state.slice(0, 16)}`;

  const cookie = (name: string, value: string, o: { path: string; maxAge: number; sameSite: 'Lax' | 'Strict' }) => {
    const line = `${name}=${value}; Path=${o.path}; Max-Age=${o.maxAge}; HttpOnly; SameSite=${o.sameSite}${config.secureCookies ? '; Secure' : ''}`;
    // Browsers drop larger cookies without an error, which looks like a login loop.
    if (line.length > COOKIE_LIMIT) throw new AuthError(500, 'TOKEN_TOO_LARGE', 'Token does not fit into a cookie');
    return line;
  };
  const accessLine = (value: string, maxAge: number) => cookie(config.cookieName, value, { path: '/', maxAge, sameSite: 'Lax' });
  const sessionLine = (value: string, maxAge: number) => cookie(sessionCookie, value, { path: AUTH_PATH, maxAge, sameSite: 'Strict' });
  const loginLine = (state: string, value: string, maxAge: number) => cookie(loginCookie(state), value, { path: AUTH_PATH, maxAge, sameSite: 'Lax' });
  const cleared = () => [accessLine('', 0), sessionLine('', 0)];

  function respond(status: number, body: unknown, cookies: string[] = [], headers: Record<string, string> = {}): Response {
    const out = new Headers({ 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', ...headers });
    for (const line of cookies) out.append('set-cookie', line);
    if (body === null) return new Response(null, { status, headers: out });
    out.set('content-type', 'application/json');
    return new Response(JSON.stringify(body), { status, headers: out });
  }
  const redirect = (location: string, cookies: string[]) => respond(303, null, cookies, { location });

  // A provider that rotates has spent the old refresh token as soon as it answers, while the client library can still
  // reject that answer (ID-token keys unreachable). So the new token is read from the answer before anything is checked.
  const rotation = new AsyncLocalStorage<{ refreshToken?: string }>();
  const providerFetch: oidc.CustomFetch = async (target, options) => {
    // Types only: a plain Uint8Array fits fetch with and without the DOM library, so neither project needs a cast.
    const body = options.body instanceof Uint8Array ? new Uint8Array(options.body) : options.body;
    const response = await fetch(target, { ...options, body });
    const found = rotation.getStore();
    if (found && options.method === 'POST' && response.ok) {
      const body = (await response.clone().json().catch(() => null)) as { refresh_token?: unknown } | null;
      if (typeof body?.refresh_token === 'string' && body.refresh_token) found.refreshToken = body.refresh_token;
    }
    return response;
  };

  let discovered: Promise<oidc.Configuration> | undefined;
  function provider(): Promise<oidc.Configuration> {
    const insecure = new URL(config.issuer).protocol === 'http:'; // loadAuthConfig allows this for loopback only
    discovered ??= oidc
      .discovery(
        new URL(config.issuer),
        config.clientId,
        { id_token_signed_response_alg: config.idTokenAlg },
        clientAuth(config),
        {
          timeout: 5,
          [oidc.customFetch]: providerFetch,
          execute: [oidc.enableNonRepudiationChecks, ...(insecure ? [oidc.allowInsecureRequests] : [])],
        },
      )
      .then((found) => {
        if (found.serverMetadata().issuer !== config.issuer) throw new Error('AUTH_ISSUER differs from the issuer the provider reports');
        return found;
      })
      .catch((error: unknown) => {
        discovered = undefined; // try again on the next request
        throw error;
      });
    return discovered;
  }

  async function load(id: string): Promise<Session | null> {
    const sealed = await sessions.get(id);
    const session = sealed === null ? null : sealing.open<Session>(`session:${id}`, sealed);
    return session && session.endsAt > now() ? session : null;
  }
  const save = (id: string, session: Session) =>
    sessions.set(id, sealing.seal(`session:${id}`, session), Math.max(1, Math.ceil((session.endsAt - now()) / 1000)));
  async function saveWithRetry(id: string, session: Session): Promise<void> {
    for (const wait of SAVE_RETRY_MS) {
      try {
        return await save(id, session);
      } catch {
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
    return save(id, session);
  }
  const issued = (id: string, s: Session): string[] => [
    accessLine(s.accessToken, Math.max(0, Math.floor((s.accessExpiresAt - now()) / 1000))),
    sessionLine(sealing.handle(id, s.generation), Math.max(1, Math.floor((s.endsAt - now()) / 1000))),
  ];
  const accessExpiry = (tokens: oidc.TokenEndpointResponse & oidc.TokenEndpointResponseHelpers) => now() + (tokens.expiresIn() ?? 300) * 1000;

  async function revokeAtProvider(session: Session): Promise<void> {
    try {
      const found = await provider();
      if (session.refreshToken && found.serverMetadata().revocation_endpoint) await oidc.tokenRevocation(found, session.refreshToken);
    } catch (error) {
      log({ level: 'warn', msg: 'provider revocation failed', error: describe(error) });
    }
  }

  async function login(url: URL): Promise<Response> {
    const found = await provider();
    const state = oidc.randomState();
    const value: Login = {
      state,
      nonce: oidc.randomNonce(),
      verifier: oidc.randomPKCECodeVerifier(),
      returnTo: safeReturnPath(url.searchParams.get('return_to')),
      expiresAt: now() + LOGIN_SECONDS * 1000,
    };
    const target = oidc.buildAuthorizationUrl(found, {
      ...config.authorizationParams,
      redirect_uri: config.redirectUri,
      scope: config.scope,
      state,
      nonce: value.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(value.verifier),
      code_challenge_method: 'S256',
    });
    return redirect(target.href, [loginLine(state, sealing.seal('login', value), LOGIN_SECONDS)]);
  }

  async function callback(request: Request, url: URL): Promise<Response> {
    const state = url.searchParams.get('state') ?? '';
    const known = /^[A-Za-z0-9_-]{16,128}$/.test(state);
    const done = known ? [loginLine(state, '', 0)] : []; // one attempt per login
    const refuse = (code: string, error?: unknown) => {
      log({ level: 'warn', msg: 'login refused', code, ...(error !== undefined && { error: describe(error) }) });
      return redirect(`${config.appOrigin}/login?error=${code}`, done);
    };
    const pending = known ? sealing.open<Login>('login', readCookie(request, loginCookie(state)) ?? '') : null;
    if (!pending || pending.state !== state || pending.expiresAt <= now()) return refuse('state_mismatch');
    try {
      const found = await provider();
      // Built from configuration, so a forged Host header cannot change the redirect URI.
      const current = new URL(config.redirectUri);
      current.search = url.search;
      const tokens = await oidc.authorizationCodeGrant(found, current, {
        pkceCodeVerifier: pending.verifier,
        expectedState: pending.state,
        expectedNonce: pending.nonce,
        idTokenExpected: true,
      });
      // The access token is checked exactly as every service will check it, audience included.
      const { subject } = await verifier.verify(tokens.access_token);
      const previous = sealing.parseHandle(readCookie(request, sessionCookie));
      const id = randomBytes(24).toString('base64url'); // always new: prevents session fixation
      const session: Session = {
        subject,
        generation: 1,
        rotatedAt: now(),
        endsAt: now() + config.sessionTtlSeconds * 1000,
        accessToken: tokens.access_token,
        accessExpiresAt: accessExpiry(tokens),
        refreshToken: tokens.refresh_token,
        idToken: tokens.id_token,
      };
      const cookies = [...done, ...issued(id, session)];
      await save(id, session);
      if (previous) await sessions.delete(previous.id);
      return redirect(config.appOrigin + pending.returnTo, cookies);
    } catch (error) {
      if (error instanceof oidc.AuthorizationResponseError) return refuse(error.error === 'access_denied' ? 'access_denied' : 'login_failed', error);
      if (error instanceof VerifierUnavailableError) return refuse('provider_unavailable', error);
      return refuse('login_failed', error);
    }
  }

  async function refresh(request: Request): Promise<Response> {
    const expired = new AuthError(401, 'UNAUTHENTICATED', 'Session expired', true);
    const handle = sealing.parseHandle(readCookie(request, sessionCookie));
    if (!handle) throw expired;
    return sessions.exclusive(handle.id, async () => {
      const session = await load(handle.id);
      if (!session) throw expired;
      if (handle.generation !== session.generation) {
        // Two tabs, or a repeat after a lost response, send the previous handle: answer with the same result.
        if (handle.generation === session.generation - 1 && now() - session.rotatedAt <= config.graceSeconds * 1000) {
          return respond(204, null, issued(handle.id, session));
        }
        await sessions.delete(handle.id);
        log({ level: 'warn', msg: 'security event: session handle replayed, session revoked', subject: session.subject });
        await revokeAtProvider(session);
        throw expired;
      }
      if (!session.refreshToken) throw expired;
      const found = await provider();
      let current = session;
      let next: Session;
      try {
        const rotated: { refreshToken?: string } = {};
        const grant = await Promise.allSettled([rotation.run(rotated, () => oidc.refreshTokenGrant(found, session.refreshToken!))]);
        if (rotated.refreshToken && rotated.refreshToken !== session.refreshToken) {
          // Before any check. Only the refresh token changes and it never leaves the server, so nothing unverified is
          // handed out; a later refresh continues from it. Still lost: a crash, or a store that is down, right here.
          current = { ...session, refreshToken: rotated.refreshToken };
          await saveWithRetry(handle.id, current).catch((error: unknown) => {
            log({ level: 'error', msg: 'rotated refresh token could not be stored', error: describe(error) });
            throw error;
          });
        }
        if (grant[0].status === 'rejected') throw grant[0].reason;
        const tokens = grant[0].value;
        const { subject } = await verifier.verify(tokens.access_token);
        if (subject !== session.subject) throw new InvalidTokenError('subject changed');
        next = {
          ...current,
          generation: session.generation + 1,
          rotatedAt: now(),
          accessToken: tokens.access_token,
          accessExpiresAt: accessExpiry(tokens),
          idToken: tokens.id_token ?? session.idToken,
        };
      } catch (error) {
        // Only a definite refusal ends the session. An unreachable provider, key set or store answers 503 and keeps it.
        const refused = error instanceof InvalidTokenError || (error instanceof oidc.ResponseBodyError && error.error === 'invalid_grant');
        if (!refused) throw error;
        await sessions.delete(handle.id);
        throw expired;
      }
      const cookies = issued(handle.id, next);
      await saveWithRetry(handle.id, next); // if this fails the old handle still works, with the rotated token
      return respond(204, null, cookies);
    });
  }

  async function logout(request: Request): Promise<Response> {
    const handle = sealing.parseHandle(readCookie(request, sessionCookie));
    const body: LogoutResult = { logout_url: null };
    if (handle) {
      const session = await sessions.exclusive(handle.id, async () => {
        const current = await load(handle.id);
        await sessions.delete(handle.id);
        return current;
      });
      if (session) {
        await revokeAtProvider(session);
        const found = await provider().catch(() => null); // local logout works without the provider
        if (found?.serverMetadata().end_session_endpoint) {
          body.logout_url = oidc.buildEndSessionUrl(found, {
            post_logout_redirect_uri: `${config.appOrigin}/`,
            ...(session.idToken && { id_token_hint: session.idToken }),
          }).href;
        }
      }
    }
    return respond(200, body, cleared());
  }

  async function me(request: Request): Promise<Response> {
    const token = bearerToken(request.headers.get('authorization')) ?? bearerToken(`Bearer ${readCookie(request, config.cookieName) ?? ''}`);
    if (!token) throw new AuthError(401, 'UNAUTHENTICATED', 'Missing access token');
    const body: Me = toMe(await verifier.verify(token));
    return respond(200, body);
  }

  async function route(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const write = url.pathname === AUTH_PATHS.refresh || url.pathname === AUTH_PATHS.logout;
    const read = url.pathname === AUTH_PATHS.login || url.pathname === AUTH_PATHS.callback || url.pathname === AUTH_PATHS.me;
    if (!write && !read) throw new AuthError(404, 'NOT_FOUND', 'No route');
    if (request.method !== (write ? 'POST' : 'GET')) throw new AuthError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
    if (write && !cookieWriteAllowed(request.headers, config.allowedOrigins)) throw new AuthError(403, 'ORIGIN_NOT_ALLOWED', 'Origin not allowed');
    switch (url.pathname) {
      case AUTH_PATHS.login: return login(url);
      case AUTH_PATHS.callback: return callback(request, url);
      case AUTH_PATHS.refresh: return refresh(request);
      case AUTH_PATHS.logout: return logout(request);
      default: return me(request);
    }
  }

  async function handle(request: Request): Promise<Response> {
    const supplied = request.headers.get('x-request-id') ?? '';
    const requestId = /^[\w-]{8,128}$/.test(supplied) ? supplied : crypto.randomUUID();
    let response: Response;
    try {
      response = await route(request);
    } catch (error) {
      const known =
        error instanceof AuthError ? error
        : error instanceof InvalidTokenError ? new AuthError(401, 'UNAUTHENTICATED', 'Invalid access token')
        : new AuthError(503, 'AUTH_UNAVAILABLE', 'Sign-in is not available now');
      if (known.status >= 500) log({ level: 'error', msg: 'request failed', requestId, code: known.code, error: describe(error) });
      response = respond(
        known.status,
        { error: { code: known.code, message: known.message, requestId } },
        known.clear ? cleared() : [],
        known.status === 401 ? { 'www-authenticate': 'Bearer' } : {},
      );
    }
    response.headers.set('x-request-id', requestId);
    return response;
  }

  return { handle, ready: () => Promise.all([sessions.ping(), provider()]) };
}
