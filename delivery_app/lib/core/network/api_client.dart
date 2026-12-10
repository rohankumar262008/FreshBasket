import 'dart:async';

import 'package:dio/dio.dart';

import '../config/app_config.dart';
import '../constants/api_endpoints.dart';
import 'token_storage.dart';

class ApiClient {
  ApiClient({
    required AppConfig config,
    required TokenStorage tokenStorage,
    required void Function() onSessionExpired,
  })  : _tokenStorage = tokenStorage,
        _onSessionExpired = onSessionExpired,
        dio = Dio(
          BaseOptions(
            baseUrl: config.apiBaseUrl,
            connectTimeout: const Duration(seconds: 15),
            receiveTimeout: const Duration(seconds: 20),
            headers: const {'Content-Type': 'application/json'},
          ),
        ) {
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final token = await _tokenStorage.readAccessToken();
          if (token != null && token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
          }
          handler.next(options);
        },
        onError: (error, handler) async {
          final status = error.response?.statusCode;
          final isAuthEndpoint = error.requestOptions.path.contains('/auth/');
          final alreadyRetried = error.requestOptions.extra['_retried'] == true;

          if (status == 401 && !isAuthEndpoint && !alreadyRetried) {
            final refreshed = await _refreshTokens();
            if (refreshed) {
              final token = await _tokenStorage.readAccessToken();
              final req = error.requestOptions;
              req.extra['_retried'] = true;
              req.headers['Authorization'] = 'Bearer $token';
              try {
                final response = await dio.fetch<dynamic>(req);
                handler.resolve(response);
                return;
              } catch (_) {
                // Fall through to normal error handling
              }
            }
          }
          handler.next(error);
        },
      ),
    );
  }

  final Dio dio;
  final TokenStorage _tokenStorage;
  final void Function() _onSessionExpired;
  Completer<bool>? _refreshCompleter;

  Future<bool> _refreshTokens() async {
    if (_refreshCompleter != null) {
      return _refreshCompleter!.future;
    }

    _refreshCompleter = Completer<bool>();
    try {
      final refreshToken = await _tokenStorage.readRefreshToken();
      if (refreshToken == null || refreshToken.isEmpty) {
        await _tokenStorage.clear();
        _onSessionExpired();
        _refreshCompleter!.complete(false);
        return false;
      }

      final refreshDio = Dio(
        BaseOptions(
          baseUrl: dio.options.baseUrl,
          headers: const {'Content-Type': 'application/json'},
        ),
      );
      final response = await refreshDio.post<Map<String, dynamic>>(
        ApiEndpoints.refresh,
        data: {'refreshToken': refreshToken},
      );
      final data = response.data?['data'] as Map<String, dynamic>?;
      final newAccess = data?['accessToken']?.toString();
      final newRefresh = data?['refreshToken']?.toString();
      if (newAccess != null && newRefresh != null) {
        await _tokenStorage.saveTokens(
          accessToken: newAccess,
          refreshToken: newRefresh,
        );
        _refreshCompleter!.complete(true);
        return true;
      }
      await _tokenStorage.clear();
      _onSessionExpired();
      _refreshCompleter!.complete(false);
      return false;
    } catch (_) {
      await _tokenStorage.clear();
      _onSessionExpired();
      _refreshCompleter!.complete(false);
      return false;
    } finally {
      _refreshCompleter = null;
    }
  }
}
