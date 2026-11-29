import 'package:dio/dio.dart';

import '../auth/oidc.dart';
import '../auth/token_store.dart';

/// Adds the access token and refreshes it once when several requests get 401 together.
final class AuthInterceptor extends Interceptor {
  AuthInterceptor({
    required this.store,
    required this.dio,
    required this.refresh,
    required this.onSignedOut,
  });

  final TokenStore store;

  /// The client this interceptor is attached to, used for the retry.
  final Dio dio;

  /// `Oidc.refresh`: talks to the identity provider, not to our API.
  final Future<Tokens> Function(String refreshToken) refresh;
  final void Function() onSignedOut;
  Future<Tokens?>? _refreshing;

  @override
  Future<void> onRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    final tokens = await store.read();
    if (tokens != null) {
      options.headers['authorization'] = 'Bearer ${tokens.accessToken}';
    }
    handler.next(options);
  }

  @override
  Future<void> onError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    final request = err.requestOptions;
    final sent = request.headers['authorization'];
    if (err.response?.statusCode != 401 ||
        sent == null ||
        request.extra['retried'] == true) {
      return handler.next(err);
    }
    try {
      final current = await store.read();
      if (current == null) return handler.next(err);
      // Another request may already have refreshed while this one was in flight.
      final next = sent == 'Bearer ${current.accessToken}'
          ? await (_refreshing ??= _refresh(
              current,
            ).whenComplete(() => _refreshing = null))
          : current;
      if (next == null) return handler.next(err);
      request.extra['retried'] = true;
      handler.resolve(await dio.fetch<dynamic>(request));
    } on DioException catch (error) {
      handler.next(error);
    } on Object catch (error) {
      // The provider could not be reached: the session stays, the request fails.
      handler.next(err.copyWith(error: error));
    }
  }

  Future<Tokens?> _refresh(Tokens tokens) async {
    try {
      final next = await refresh(tokens.refreshToken);
      await store.write(next);
      return next;
    } on SessionEndedException {
      // Only a definite rejection ends the session. A 5xx or lost connection must not.
      await store.clear();
      onSignedOut();
      return null;
    }
  }
}
