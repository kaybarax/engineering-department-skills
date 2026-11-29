enum AppEnv { local, test, staging, production }

/// Values compiled in with `--dart-define-from-file=config/<flavor>.json`. Never put a secret
/// there: anyone can read it out of the app.
final class AppConfig {
  const AppConfig({required this.env, required this.apiBaseUrl});

  factory AppConfig.parse({required String env, required String apiBaseUrl}) {
    final parsedEnv = AppEnv.values.asNameMap()[env];
    if (parsedEnv == null) {
      throw StateError('APP_ENV "$env" is missing or invalid');
    }
    final url = Uri.tryParse(apiBaseUrl);
    if (url == null ||
        !url.hasScheme ||
        url.host.isEmpty ||
        (url.path != '' && url.path != '/')) {
      throw StateError('API_BASE_URL must be an origin');
    }
    final released =
        parsedEnv == AppEnv.staging || parsedEnv == AppEnv.production;
    if (released && url.scheme != 'https') {
      throw StateError('API_BASE_URL must use https');
    }
    return AppConfig(env: parsedEnv, apiBaseUrl: Uri.parse(url.origin));
  }

  factory AppConfig.fromEnvironment() => AppConfig.parse(
    env: const String.fromEnvironment('APP_ENV'),
    apiBaseUrl: const String.fromEnvironment('API_BASE_URL'),
  );

  final AppEnv env;
  final Uri apiBaseUrl;
}
