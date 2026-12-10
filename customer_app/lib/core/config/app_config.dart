/// Build-time configuration injected via `--dart-define`.
/// Never hardcode secrets or production keys in source code.
class AppConfig {
  const AppConfig({
    required this.apiBaseUrl,
    required this.environment,
    required this.googleMapsApiKey,
    required this.razorpayKeyId,
  });

  final String apiBaseUrl;
  final String environment;
  final String googleMapsApiKey;
  final String razorpayKeyId;

  bool get isProduction => environment == 'prod';
  bool get hasGoogleMapsKey => googleMapsApiKey.isNotEmpty;
  bool get hasRazorpayKey => razorpayKeyId.isNotEmpty;

  static String validateApiBaseUrl({
    required String rawUrl,
    required String environment,
  }) {
    final normalized = rawUrl.endsWith('/')
        ? rawUrl.substring(0, rawUrl.length - 1)
        : rawUrl;
    if (environment == 'prod') {
      final uri = Uri.tryParse(normalized);
      if (uri == null || uri.scheme != 'https' || uri.host.isEmpty) {
        throw StateError('Production API_BASE_URL must use HTTPS');
      }
      final host = uri.host.toLowerCase();
      if (host == 'localhost' || host == '127.0.0.1' || host == '10.0.2.2') {
        throw StateError('Production API_BASE_URL cannot point to localhost or emulator host');
      }
    }
    return normalized;
  }

  factory AppConfig.fromEnvironment() {
    const rawBaseUrl = String.fromEnvironment(
      'API_BASE_URL',
      defaultValue: 'http://10.0.2.2:5000/api/v1',
    );
    const env = String.fromEnvironment('ENV', defaultValue: 'dev');
    const mapsKey = String.fromEnvironment('GOOGLE_MAPS_API_KEY', defaultValue: '');
    const razorpayKey = String.fromEnvironment('RAZORPAY_KEY_ID', defaultValue: '');

    return AppConfig(
      apiBaseUrl: validateApiBaseUrl(rawUrl: rawBaseUrl, environment: env),
      environment: env,
      googleMapsApiKey: mapsKey,
      razorpayKeyId: razorpayKey,
    );
  }
}
