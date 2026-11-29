import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

typedef Tokens = ({String accessToken, String refreshToken});

abstract interface class TokenStore {
  Future<Tokens?> read();
  Future<void> write(Tokens tokens);
  Future<void> clear();
}

/// Keychain on iOS, Keystore-backed storage on Android.
final class SecureTokenStore implements TokenStore {
  const SecureTokenStore([
    this._storage = const FlutterSecureStorage(
      iOptions: IOSOptions(
        accessibility: KeychainAccessibility.unlocked_this_device,
      ),
    ),
  ]);

  final FlutterSecureStorage _storage;
  static const _key = 'auth.tokens';

  @override
  Future<Tokens?> read() async {
    final raw = await _storage.read(key: _key);
    if (raw == null) return null;
    final json = jsonDecode(raw) as Map<String, dynamic>;
    return (
      accessToken: json['accessToken'] as String,
      refreshToken: json['refreshToken'] as String,
    );
  }

  @override
  Future<void> write(Tokens tokens) => _storage.write(
    key: _key,
    value: jsonEncode({
      'accessToken': tokens.accessToken,
      'refreshToken': tokens.refreshToken,
    }),
  );

  @override
  Future<void> clear() => _storage.delete(key: _key);
}
