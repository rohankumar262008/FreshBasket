import 'package:dio/dio.dart';

import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';
import '../../auth/domain/delivery_partner.dart';
import '../domain/delivery_models.dart';

class DeliveryRepository {
  DeliveryRepository(this._client);

  final ApiClient _client;

  Future<DeliveryPartnerModel> setAvailability(bool isAvailable) async {
    try {
      final response = await _client.dio.patch<Map<String, dynamic>>(
        ApiEndpoints.availability,
        data: {'isAvailable': isAvailable},
      );
      final data = response.data?['data'] as Map<String, dynamic>? ?? {};
      return DeliveryPartnerModel.fromJson(
        data['deliveryPartner'] as Map<String, dynamic>? ?? {},
      );
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }

  Future<List<DeliveryOrderModel>> listAssignedOrders() async {
    try {
      final response = await _client.dio.get<Map<String, dynamic>>(
        ApiEndpoints.orders,
      );
      final data = response.data?['data'] as Map<String, dynamic>? ?? {};
      final list = data['orders'] as List? ?? [];
      return list
          .whereType<Map<String, dynamic>>()
          .map(DeliveryOrderModel.fromJson)
          .toList();
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }

  Future<DeliveryOrderModel> getOrderDetail(String orderId) async {
    try {
      final response = await _client.dio.get<Map<String, dynamic>>(
        ApiEndpoints.orderDetail(orderId),
      );
      final data = response.data?['data'] as Map<String, dynamic>? ?? {};
      return DeliveryOrderModel.fromJson(
        data['order'] as Map<String, dynamic>? ?? {},
      );
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }

  Future<DeliveryOrderModel> respondToAssignment({
    required String orderId,
    required String action,
    String? reason,
  }) async {
    try {
      final response = await _client.dio.post<Map<String, dynamic>>(
        ApiEndpoints.respondOrder(orderId),
        data: {
          'action': action,
          if (reason != null && reason.isNotEmpty) 'reason': reason,
        },
      );
      final data = response.data?['data'] as Map<String, dynamic>? ?? {};
      return DeliveryOrderModel.fromJson(
        data['order'] as Map<String, dynamic>? ?? {},
      );
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }

  Future<DeliveryOrderModel> updateStatus({
    required String orderId,
    required String status,
    String? deliveryOtp,
    bool cashCollectedConfirmed = false,
  }) async {
    try {
      final response = await _client.dio.patch<Map<String, dynamic>>(
        ApiEndpoints.updateOrderStatus(orderId),
        data: {
          'status': status,
          if (deliveryOtp != null && deliveryOtp.isNotEmpty)
            'deliveryOtp': deliveryOtp,
          if (cashCollectedConfirmed) 'cashCollectedConfirmed': true,
        },
      );
      final data = response.data?['data'] as Map<String, dynamic>? ?? {};
      return DeliveryOrderModel.fromJson(
        data['order'] as Map<String, dynamic>? ?? {},
      );
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }

  Future<List<DeliveryOrderModel>> getHistory() async {
    try {
      final response = await _client.dio.get<Map<String, dynamic>>(
        ApiEndpoints.history,
      );
      final data = response.data?['data'] as Map<String, dynamic>? ?? {};
      final list = data['orders'] as List? ?? [];
      return list
          .whereType<Map<String, dynamic>>()
          .map(DeliveryOrderModel.fromJson)
          .toList();
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }

  Future<DeliveryEarningsSummary> getEarnings() async {
    try {
      final response = await _client.dio.get<Map<String, dynamic>>(
        ApiEndpoints.earnings,
      );
      final data = response.data?['data'] as Map<String, dynamic>? ?? {};
      return DeliveryEarningsSummary.fromJson(
        data['earnings'] as Map<String, dynamic>? ?? {},
      );
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }
}
