import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/network/token_storage.dart';
import '../../../core/providers/core_providers.dart';
import '../domain/auth_models.dart';

final authRepositoryProvider = Provider<AuthRepository>((ref) {
  return AuthRepository(
    client: ref.watch(apiClientProvider),
    tokenStorage: ref.watch(tokenStorageProvider),
  );
});

enum SessionRestoreStatus { authenticated, unauthenticated, transientFailure }

class SessionRestoreResult {
  const SessionRestoreResult._({
    required this.status,
    this.user,
    this.errorMessage,
  });

  const SessionRestoreResult.authenticated(CustomerUser user)
      : this._(status: SessionRestoreStatus.authenticated, user: user);

  const SessionRestoreResult.unauthenticated()
      : this._(status: SessionRestoreStatus.unauthenticated);

  const SessionRestoreResult.transientFailure([String? errorMessage])
      : this._(
          status: SessionRestoreStatus.transientFailure,
          errorMessage: errorMessage,
        );

  final SessionRestoreStatus status;
  final CustomerUser? user;
  final String? errorMessage;
}

class AuthRepository {
  AuthRepository({
    required ApiClient client,
    required TokenStorage tokenStorage,
  })  : _client = client,
        _tokenStorage = tokenStorage;

  final ApiClient _client;
  final TokenStorage _tokenStorage;

  Future<OtpRequestResult> requestOtp({required String phone}) async {
    try {
      final res = await _client.dio.post(
        ApiEndpoints.otpRequest,
        data: {'phone': phone.trim()},
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return OtpRequestResult.fromJson(data);
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<AuthSession> verifyOtp({
    required String phone,
    required String otp,
    String? name,
  }) async {
    try {
      final res = await _client.dio.post(
        ApiEndpoints.otpVerify,
        data: {
          'phone': phone.trim(),
          'otp': otp.trim(),
          if (name != null && name.trim().isNotEmpty) 'name': name.trim(),
        },
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      final session = AuthSession.fromJson(data);
      await _tokenStorage.saveTokens(
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
      );
      return session;
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<SessionRestoreResult> restoreSession() async {
    final accessToken = await _tokenStorage.getAccessToken();
    final refreshToken = await _tokenStorage.getRefreshToken();
    if ((accessToken == null || accessToken.isEmpty) &&
        (refreshToken == null || refreshToken.isEmpty)) {
      return const SessionRestoreResult.unauthenticated();
    }

    try {
      final res = await _client.dio.get(ApiEndpoints.me);
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      final role = data['role'] as String?;
      if (role != 'customer') {
        await _tokenStorage.clearTokens();
        return const SessionRestoreResult.unauthenticated();
      }
      final profile = (data['profile'] as Map<String, dynamic>?) ?? const {};
      return SessionRestoreResult.authenticated(CustomerUser.fromJson(profile));
    } on DioException catch (err) {
      final status = err.response?.statusCode;
      if (status == 403) {
        await _tokenStorage.clearTokens();
        return const SessionRestoreResult.unauthenticated();
      }
      if (status == 401) {
        // ApiClient clears tokens only if /auth/refresh was explicitly rejected (401/403).
        // If refreshToken is still present, the refresh attempt failed transiently (e.g. timeout/5xx).
        final remainingRefresh = await _tokenStorage.getRefreshToken();
        if (remainingRefresh == null || remainingRefresh.isEmpty) {
          await _tokenStorage.clearTokens();
          return const SessionRestoreResult.unauthenticated();
        }
        return SessionRestoreResult.transientFailure(
          ApiException.fromDioException(err).message,
        );
      }
      // Preserve tokens on network errors, timeouts, Render cold starts, and 5xx responses.
      return SessionRestoreResult.transientFailure(
        ApiException.fromDioException(err).message,
      );
    }
  }

  Future<void> logout() async {
    final refreshToken = await _tokenStorage.getRefreshToken();
    try {
      if (refreshToken != null && refreshToken.isNotEmpty) {
        await _client.dio.post(
          ApiEndpoints.logout,
          data: {'refreshToken': refreshToken},
        );
      }
    } catch (_) {
      // Always clear local tokens even if server revocation fails
    } finally {
      await _tokenStorage.clearTokens();
    }
  }
}
