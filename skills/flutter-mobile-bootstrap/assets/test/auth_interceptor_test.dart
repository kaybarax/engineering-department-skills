import 'dart:convert';
import 'dart:typed_data';

import 'package:demo/core/auth/oidc.dart';
import 'package:demo/core/auth/token_store.dart';
import 'package:demo/core/config/app_config.dart';
import 'package:demo/core/network/auth_interceptor.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

final class _MemoryStore implements TokenStore {
  Tokens? tokens = (accessToken: 'old', refreshToken: 'r1');
  @override
  Future<Tokens?> read() async => tokens;
  @override
  Future<void> write(Tokens next) async => tokens = next;
  @override
  Future<void> clear() async => tokens = null;
}

final class _Gateway implements HttpClientAdapter {
  final paths = <String>[];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? body,
    Future<void>? cancel,
  ) async {
    paths.add(options.path);
    final ok = options.headers['authorization'] == 'Bearer new';
    return ResponseBody.fromString(
      jsonEncode({'ok': ok}),
      ok ? 200 : 401,
      headers: {
        Headers.contentTypeHeader: ['application/json'],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

({
  Dio dio,
  _MemoryStore store,
  _Gateway gateway,
  List<String> refreshed,
  List<int> signedOut,
})
_setup([Exception? failure]) {
  final gateway = _Gateway();
  final store = _MemoryStore();
  final refreshed = <String>[];
  final signedOut = <int>[];
  final dio = Dio(BaseOptions(baseUrl: 'https://api.example.test'))
    ..httpClientAdapter = gateway;
  dio.interceptors.add(
    AuthInterceptor(
      store: store,
      dio: dio,
      refresh: (token) async {
        refreshed.add(token);
        await Future<void>.delayed(const Duration(milliseconds: 20));
        if (failure != null) throw failure;
        return (accessToken: 'new', refreshToken: 'r2');
      },
      onSignedOut: () => signedOut.add(1),
    ),
  );
  return (
    dio: dio,
    store: store,
    gateway: gateway,
    refreshed: refreshed,
    signedOut: signedOut,
  );
}

void main() {
  test(
    'parallel 401 responses share one refresh, which never goes to our API',
    () async {
      final s = _setup();
      final results = await Future.wait([
        for (final p in ['/a', '/b', '/c']) s.dio.get<dynamic>(p),
      ]);
      expect(results.map((r) => r.statusCode), everyElement(200));
      expect(s.refreshed, ['r1']);
      expect(s.gateway.paths.where((p) => p.contains('/auth/')), isEmpty);
      expect(s.store.tokens?.refreshToken, 'r2');
    },
  );

  test('a rejected refresh signs the user out', () async {
    final s = _setup(const SessionEndedException());
    await expectLater(s.dio.get<dynamic>('/a'), throwsA(isA<DioException>()));
    expect(s.signedOut, hasLength(1));
    expect(s.store.tokens, isNull);
  });

  test('an unreachable provider keeps the session', () async {
    final s = _setup(Exception('network'));
    await expectLater(s.dio.get<dynamic>('/a'), throwsA(isA<DioException>()));
    expect(s.signedOut, isEmpty);
    expect(s.store.tokens, isNotNull);
  });

  test('configuration is validated', () {
    expect(
      () => AppConfig.parse(env: '', apiBaseUrl: 'https://a.test'),
      throwsStateError,
    );
    expect(
      () => AppConfig.parse(env: 'production', apiBaseUrl: 'http://a.test'),
      throwsStateError,
    );
    expect(
      () => AppConfig.parse(env: 'local', apiBaseUrl: 'http://a.test/path'),
      throwsStateError,
    );
    expect(
      AppConfig.parse(
        env: 'local',
        apiBaseUrl: 'http://localhost:4000',
      ).apiBaseUrl.port,
      4000,
    );
  });
}
