import 'package:dio/dio.dart';

import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/network/token_storage.dart';
import '../domain/delivery_partner.dart';

class AuthRepository {
  AuthRepository(this._client, this._tokenStorage);

  final ApiClient _client;
  final TokenStorage _tokenStorage;

  Future<DeliveryPartnerModel> login({
    required String identifier,
    required String password,
  }) async {
    try {
      final response = await _client.dio.post<Map<String, dynamic>>(
        ApiEndpoints.deliveryLogin,
        data: {'identifier': identifier.trim(), 'password': password},
      );
      final data = response.data?['data'] as Map<String, dynamic>? ?? {};
      final accessToken = data['accessToken']?.toString() ?? '';
      final refreshToken = data['refreshToken']?.toString() ?? '';
      await _tokenStorage.saveTokens(
        accessToken: accessToken,
        refreshToken: refreshToken,
      );
      return DeliveryPartnerModel.fromJson(
        data['deliveryPartner'] as Map<String, dynamic>? ?? {},
      );
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }

  Future<DeliveryPartnerModel?> restoreSession() async {
    final token = await _tokenStorage.readAccessToken();
    if (token == null || token.isEmpty) {
      return null;
    }
    try {
      final response = await _client.dio.get<Map<String, dynamic>>(
        ApiEndpoints.profile,
      );
      final data = response.data?['data'] as Map<String, dynamic>? ?? {};
      return DeliveryPartnerModel.fromJson(
        data['deliveryPartner'] as Map<String, dynamic>? ?? {},
      );
    } on DioException {
      await _tokenStorage.clear();
      return null;
    }
  }

  Future<void> logout() async {
    try {
      final refreshToken = await _tokenStorage.readRefreshToken();
      if (refreshToken != null && refreshToken.isNotEmpty) {
        await _client.dio.post<void>(
          ApiEndpoints.logout,
          data: {'refreshToken': refreshToken},
        );
      }
    } catch (_) {
      // Clear local session regardless of network failure
    } finally {
      await _tokenStorage.clear();
    }
  }
}
