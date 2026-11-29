// A small OpenID provider on a real socket. Each switch makes it misbehave in one way.
import { createHash, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { SignJWT, exportJWK, generateKeyPair } from 'jose';

export const CLIENT = { id: 'web', secret: 'client-secret-for-tests', audience: 'api' };

export async function startProvider() {
  const good = await generateKeyPair('RS256');
  const rogue = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(good.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  const codes = new Map<string, { nonce: string; challenge: string; redirectUri: string }>();
  const live = new Set<string>();
  const state = {
    nonce: undefined as string | undefined,
    accessAudience: CLIENT.audience,
    accessSubject: 'user-1',
    rogueIdToken: false,
    expiresIn: 300,
    tokenStatus: 200,
    jwksStatus: 200,
    padding: '',
    refreshCalls: 0,
    revoked: [] as string[],
    issuer: '',
  };

  const sign = (claims: Record<string, unknown>, audience: string, key = good.privateKey) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(state.issuer).setAudience(audience).setIssuedAt().setExpirationTime('5m').sign(key);

  async function tokens(nonce?: string) {
    const refresh = randomUUID();
    live.add(refresh);
    return {
      access_token: await sign({ sub: state.accessSubject, tenant_id: 't1', roles: ['reader'], scope: 'read write', ...(state.padding && { padding: state.padding }) }, state.accessAudience),
      id_token: await sign({ sub: 'user-1', ...(nonce && { nonce: state.nonce ?? nonce }) }, CLIENT.id, state.rogueIdToken ? rogue.privateKey : good.privateKey),
      refresh_token: refresh,
      token_type: 'Bearer',
      expires_in: state.expiresIn,
    };
  }

  async function answer(req: IncomingMessage, res: ServerResponse) {
    const send = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    const base = state.issuer;
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const form = new URLSearchParams(raw);
    switch (req.url ?? '') {
      case '/.well-known/openid-configuration':
        return send(200, {
          issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, jwks_uri: `${base}/jwks`,
          revocation_endpoint: `${base}/revoke`, end_session_endpoint: `${base}/logout`, response_types_supported: ['code'],
          id_token_signing_alg_values_supported: ['RS256'], code_challenge_methods_supported: ['S256'],
        });
      case '/jwks':
        return send(state.jwksStatus, { keys: [jwk] });
      case '/revoke':
        state.revoked.push(form.get('token') ?? '');
        return send(200, {});
      case '/token': {
        if (state.tokenStatus !== 200) return send(state.tokenStatus, { oops: true });
        if (form.get('client_secret') !== CLIENT.secret) return send(401, { error: 'invalid_client' });
        if (form.get('grant_type') === 'refresh_token') {
          state.refreshCalls += 1;
          await new Promise((r) => setTimeout(r, 50)); // widens the window for parallel refreshes
          if (!live.delete(form.get('refresh_token') ?? '')) return send(400, { error: 'invalid_grant' }); // rotation: single use
          return send(200, await tokens());
        }
        const code = codes.get(form.get('code') ?? '');
        codes.delete(form.get('code') ?? '');
        const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
        if (!code || code.challenge !== challenge || code.redirectUri !== form.get('redirect_uri')) return send(400, { error: 'invalid_grant' });
        return send(200, await tokens(code.nonce));
      }
      default:
        return send(404, {});
    }
  }
  const server = createServer((req, res) => {
    answer(req, res).catch((error: unknown) => res.destroy(error as Error));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  state.issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    state,
    /** What the user's browser would bring back after signing in at `authorizationUrl`. */
    approve(authorizationUrl: string): URLSearchParams {
      const q = new URL(authorizationUrl).searchParams;
      const code = randomUUID();
      codes.set(code, { nonce: q.get('nonce') ?? '', challenge: q.get('code_challenge') ?? '', redirectUri: q.get('redirect_uri') ?? '' });
      return new URLSearchParams({ code, state: q.get('state') ?? '' });
    },
    killRefreshTokens: () => live.clear(),
    sign,
    stop: () => new Promise((resolve) => server.close(resolve)),
  };
}
