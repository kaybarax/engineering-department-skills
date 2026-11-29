import * as AuthSession from 'expo-auth-session';
import { SessionEndedError } from './api-client';
import type { Tokens } from './token-store';

// Native sign-in talks to the identity provider directly, as a public client: system browser, authorization code, PKCE.
// The cookie endpoints under /api/v1/auth are for browsers; the only one used here is GET /api/v1/auth/me, with a Bearer token.
export interface OidcConfig {
  issuer: string;
  clientId: string;
  /** Registered at the provider. Prefer a claimed https link; a custom scheme can be claimed by another app too (PKCE covers the code). */
  redirectUri: string;
  /** Must include whatever makes the provider issue a refresh token, often `offline_access`. */
  scopes: string[];
  /** How this provider selects the API audience, for example `{ audience: 'https://api.example.com' }`. */
  extraParams?: Record<string, string>;
}

function toTokens(response: AuthSession.TokenResponse, previous?: string): Tokens {
  const refreshToken = response.refreshToken ?? previous;
  // An error page can be parsed into a response without a token.
  if (!response.accessToken || !refreshToken) throw new Error('the provider sent no access or refresh token');
  return { accessToken: response.accessToken, refreshToken };
}

export function createOidc(config: OidcConfig) {
  let found: Promise<AuthSession.DiscoveryDocument> | undefined;
  function discover() {
    found ??= AuthSession.fetchDiscoveryAsync(config.issuer).catch((error: unknown) => {
      found = undefined;
      throw error;
    });
    return found;
  }

  return {
    /** Null when the user closes the browser. `state` is checked by the library. */
    async signIn(): Promise<Tokens | null> {
      const discovery = await discover();
      const request = new AuthSession.AuthRequest({
        clientId: config.clientId,
        redirectUri: config.redirectUri,
        scopes: config.scopes,
        responseType: AuthSession.ResponseType.Code,
        usePKCE: true,
        codeChallengeMethod: AuthSession.CodeChallengeMethod.S256,
        extraParams: config.extraParams,
      });
      const result = await request.promptAsync(discovery);
      if (result.type === 'cancel' || result.type === 'dismiss') return null;
      const code = result.type === 'success' ? result.params.code : undefined;
      if (!code || !request.codeVerifier) throw new Error(`sign-in failed: ${result.type}`);
      return toTokens(
        await AuthSession.exchangeCodeAsync(
          { clientId: config.clientId, code, redirectUri: config.redirectUri, extraParams: { code_verifier: request.codeVerifier } },
          discovery,
        ),
      );
    },

    /** Providers that rotate answer with a new refresh token; the old one is dead from then on. */
    async refresh(refreshToken: string): Promise<Tokens> {
      const discovery = await discover();
      try {
        return toTokens(await AuthSession.refreshAsync({ clientId: config.clientId, refreshToken }, discovery), refreshToken);
      } catch (error) {
        if (error instanceof AuthSession.TokenError && error.code === 'invalid_grant') throw new SessionEndedError();
        throw error;
      }
    },

    /** Best effort at the provider; the caller clears the token store in any case. */
    async revoke(refreshToken: string): Promise<void> {
      const discovery = await discover();
      if (!discovery.revocationEndpoint) return;
      await AuthSession.revokeAsync({ clientId: config.clientId, token: refreshToken }, { revocationEndpoint: discovery.revocationEndpoint });
    },
  };
}
