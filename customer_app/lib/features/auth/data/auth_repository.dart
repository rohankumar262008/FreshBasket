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

  Future<CustomerUser?> restoreSession() async {
    final accessToken = await _tokenStorage.getAccessToken();
    final refreshToken = await _tokenStorage.getRefreshToken();
    if ((accessToken == null || accessToken.isEmpty) &&
        (refreshToken == null || refreshToken.isEmpty)) {
      return null;
    }

    try {
      final res = await _client.dio.get(ApiEndpoints.me);
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      final role = data['role'] as String?;
      if (role != 'customer') {
        await _tokenStorage.clearTokens();
        return null;
      }
      final profile = (data['profile'] as Map<String, dynamic>?) ?? const {};
      return CustomerUser.fromJson(profile);
    } on DioException {
      await _tokenStorage.clearTokens();
      return null;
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
