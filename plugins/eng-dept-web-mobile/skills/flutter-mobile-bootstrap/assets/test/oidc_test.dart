import 'package:demo/core/auth/oidc.dart';
import 'package:flutter_appauth/flutter_appauth.dart';
import 'package:flutter_test/flutter_test.dart';

final class _AppAuth extends FlutterAppAuth {
  _AppAuth(this.answer);
  final TokenResponse Function() answer;
  final requests = <TokenRequest>[];

  @override
  Future<TokenResponse> token(TokenRequest request) async {
    requests.add(request);
    return answer();
  }

  @override
  Future<AuthorizationTokenResponse> authorizeAndExchangeCode(
    AuthorizationTokenRequest request,
  ) async {
    requests.add(request);
    throw FlutterAppAuthUserCancelledException(
      code: 'cancelled',
      platformErrorDetails: FlutterAppAuthPlatformErrorDetails(),
    );
  }
}

Oidc _oidc(_AppAuth appAuth) => Oidc(
  issuer: 'https://id.example.test',
  clientId: 'native',
  redirectUrl: 'com.example.app:/callback',
  scopes: const ['openid', 'offline_access'],
  parameters: const {'audience': 'api'},
  appAuth: appAuth,
);

TokenResponse _response(String? access, String? refresh) =>
    TokenResponse(access, refresh, null, null, 'Bearer', null, null);

Never _fail(String error) => throw FlutterAppAuthPlatformException(
  code: 'token_failed',
  platformErrorDetails: FlutterAppAuthPlatformErrorDetails(error: error),
);

void main() {
  test(
    'refresh rotates, and keeps the old token when the provider does not',
    () async {
      final rotating = _oidc(_AppAuth(() => _response('a2', 'r2')));
      expect(await rotating.refresh('r1'), (
        accessToken: 'a2',
        refreshToken: 'r2',
      ));
      final fixed = _oidc(_AppAuth(() => _response('a2', null)));
      expect(await fixed.refresh('r1'), (
        accessToken: 'a2',
        refreshToken: 'r1',
      ));
    },
  );

  test('no client secret is sent', () async {
    final appAuth = _AppAuth(() => _response('a', 'r'));
    await _oidc(appAuth).refresh('r1');
    expect(appAuth.requests.single.clientSecret, isNull);
    expect(appAuth.requests.single.refreshToken, 'r1');
  });

  test('only invalid_grant ends the session', () async {
    await expectLater(
      _oidc(_AppAuth(() => _fail('invalid_grant'))).refresh('r1'),
      throwsA(isA<SessionEndedException>()),
    );
    await expectLater(
      _oidc(_AppAuth(() => _fail('temporarily_unavailable'))).refresh('r1'),
      throwsA(isA<FlutterAppAuthPlatformException>()),
    );
    await expectLater(
      _oidc(_AppAuth(() => _response(null, null))).refresh('r1'),
      throwsStateError,
    );
  });

  test('closing the browser is not an error', () async {
    final appAuth = _AppAuth(() => _response('a', 'r'));
    expect(await _oidc(appAuth).signIn(), isNull);
    expect(appAuth.requests.single.additionalParameters, {'audience': 'api'});
  });
}
