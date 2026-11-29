import 'package:flutter_appauth/flutter_appauth.dart';

import 'token_store.dart';

/// The provider definitely refused the refresh token.
final class SessionEndedException implements Exception {
  const SessionEndedException();
}

/// Native sign-in talks to the identity provider directly, as a public client: system browser,
/// authorization code, PKCE (AppAuth adds PKCE, state and nonce). The cookie endpoints under
/// /api/v1/auth are for browsers; the only one used here is GET /api/v1/auth/me, with a Bearer token.
final class Oidc {
  const Oidc({
    required this.issuer,
    required this.clientId,
    required this.redirectUrl,
    required this.scopes,
    this.parameters,
    this.appAuth = const FlutterAppAuth(),
  });

  final String issuer;
  final String clientId;

  /// Registered at the provider.
  final String redirectUrl;

  /// Must include whatever makes the provider issue a refresh token, often `offline_access`.
  final List<String> scopes;

  /// How this provider selects the API audience, for example `{'audience': 'https://api.example.com'}`.
  final Map<String, String>? parameters;
  final FlutterAppAuth appAuth;

  /// Null when the user closes the browser.
  Future<Tokens?> signIn() async {
    try {
      final response = await appAuth.authorizeAndExchangeCode(
        AuthorizationTokenRequest(
          clientId,
          redirectUrl,
          issuer: issuer,
          scopes: scopes,
          additionalParameters: parameters,
        ),
      );
      return _tokens(response);
    } on FlutterAppAuthUserCancelledException {
      return null;
    }
  }

  /// Providers that rotate answer with a new refresh token; the old one is dead from then on.
  Future<Tokens> refresh(String refreshToken) async {
    try {
      final response = await appAuth.token(
        TokenRequest(
          clientId,
          redirectUrl,
          issuer: issuer,
          refreshToken: refreshToken,
          scopes: scopes,
        ),
      );
      return _tokens(response, refreshToken);
    } on FlutterAppAuthPlatformException catch (error) {
      if (error.platformErrorDetails.error ==
          FlutterAppAuthOAuthError.invalidGrant) {
        throw const SessionEndedException();
      }
      rethrow;
    }
  }

  static Tokens _tokens(TokenResponse response, [String? previous]) {
    final access = response.accessToken;
    final refresh = response.refreshToken ?? previous;
    if (access == null || refresh == null) {
      throw StateError('the provider sent no access or refresh token');
    }
    return (accessToken: access, refreshToken: refresh);
  }
}
