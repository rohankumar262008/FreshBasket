import 'dart:async';
import 'package:dio/dio.dart';
import '../config/app_config.dart';
import '../constants/api_endpoints.dart';
import 'token_storage.dart';

/// Dio client with single-flight JWT refresh token rotation on 401 responses.
class ApiClient {
  ApiClient({
    required AppConfig config,
    required TokenStorage tokenStorage,
    this.onSessionExpired,
  })  : _tokenStorage = tokenStorage,
        dio = Dio(
          BaseOptions(
            baseUrl: config.apiBaseUrl,
            connectTimeout: const Duration(seconds: 15),
            receiveTimeout: const Duration(seconds: 15),
            headers: const {'Content-Type': 'application/json', 'Accept': 'application/json'},
          ),
        ),
        _refreshDio = Dio(
          BaseOptions(
            baseUrl: config.apiBaseUrl,
            connectTimeout: const Duration(seconds: 15),
            receiveTimeout: const Duration(seconds: 15),
            headers: const {'Content-Type': 'application/json', 'Accept': 'application/json'},
          ),
        ) {
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final token = await _tokenStorage.getAccessToken();
          if (token != null && token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
          }
          handler.next(options);
        },
        onError: (err, handler) async {
          final status = err.response?.statusCode;
          final requestOptions = err.requestOptions;
          final alreadyRetried = requestOptions.extra['_retried'] == true;
          final isAuthRefresh = requestOptions.path.contains(ApiEndpoints.refresh);

          if (status == 401 && !alreadyRetried && !isAuthRefresh) {
            final refreshed = await _refreshTokensOnce();
            if (refreshed != null) {
              requestOptions.extra['_retried'] = true;
              requestOptions.headers['Authorization'] = 'Bearer $refreshed';
              try {
                final response = await dio.fetch(requestOptions);
                return handler.resolve(response);
              } on DioException catch (retryErr) {
                return handler.next(retryErr);
              }
            }
          }
          handler.next(err);
        },
      ),
    );
  }

  final Dio dio;
  final Dio _refreshDio;
  final TokenStorage _tokenStorage;
  final void Function()? onSessionExpired;

  Future<String?>? _inFlightRefresh;

  Future<String?> _refreshTokensOnce() {
    if (_inFlightRefresh != null) {
      return _inFlightRefresh!;
    }

    _inFlightRefresh = _performRefresh().whenComplete(() {
      _inFlightRefresh = null;
    });
    return _inFlightRefresh!;
  }

  Future<String?> _performRefresh() async {
    final refreshToken = await _tokenStorage.getRefreshToken();
    if (refreshToken == null || refreshToken.isEmpty) {
      await _tokenStorage.clearTokens();
      onSessionExpired?.call();
      return null;
    }

    try {
      final res = await _refreshDio.post(
        ApiEndpoints.refresh,
        data: {'refreshToken': refreshToken},
      );
      final data = res.data?['data'] as Map<String, dynamic>?;
      final newAccess = data?['accessToken'] as String?;
      final newRefresh = data?['refreshToken'] as String?;

      if (newAccess != null &&
          newAccess.isNotEmpty &&
          newRefresh != null &&
          newRefresh.isNotEmpty) {
        await _tokenStorage.saveTokens(accessToken: newAccess, refreshToken: newRefresh);
        return newAccess;
      }

      await _tokenStorage.clearTokens();
      onSessionExpired?.call();
      return null;
    } on DioException catch (err) {
      final status = err.response?.statusCode;
      // Clear tokens only when the backend explicitly rejects the refresh token/session.
      // Preserve tokens on network errors, timeouts, Render cold starts, or 5xx responses.
      if (status == 401 || status == 403) {
        await _tokenStorage.clearTokens();
        onSessionExpired?.call();
      }
      return null;
    } catch (_) {
      return null;
    }
  }
}
