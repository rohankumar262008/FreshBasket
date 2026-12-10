import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../domain/order_models.dart';

final orderRepositoryProvider = Provider<OrderRepository>((ref) {
  return OrderRepository(client: ref.watch(apiClientProvider));
});

class OrderRepository {
  OrderRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  Future<PlaceOrderResult> placeOrder({
    required String addressId,
    required String paymentMethod,
    String deliveryInstructions = '',
    String? idempotencyKey,
  }) async {
    try {
      final res = await _client.dio.post(
        ApiEndpoints.orders,
        data: {
          'addressId': addressId,
          'paymentMethod': paymentMethod,
          'deliveryInstructions': deliveryInstructions.trim(),
        },
        options: idempotencyKey != null
            ? Options(headers: {'Idempotency-Key': idempotencyKey})
            : null,
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return PlaceOrderResult(
        order: OrderModel.fromJson((data['order'] as Map<String, dynamic>?) ?? const {}),
        payment: data['payment'] is Map<String, dynamic>
            ? GatewayPaymentInfo.fromJson(data['payment'] as Map<String, dynamic>)
            : null,
      );
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<List<OrderModel>> listOrders({int page = 1, int limit = 20}) async {
    try {
      final res = await _client.dio.get(
        ApiEndpoints.orders,
        queryParameters: {'page': page, 'limit': limit},
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      final list = (data['orders'] as List?) ?? const [];
      return list.whereType<Map<String, dynamic>>().map(OrderModel.fromJson).toList();
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<OrderModel> getOrder(String orderId) async {
    try {
      final res = await _client.dio.get(ApiEndpoints.orderById(orderId));
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return OrderModel.fromJson((data['order'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<String> regenerateDeliveryOtp(String orderId) async {
    try {
      final res = await _client.dio.post(ApiEndpoints.regenerateDeliveryOtp(orderId));
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return (data['deliveryOtp'] as String?) ?? '';
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<OrderModel> cancelOrder(String orderId, {String reason = 'Cancelled by customer'}) async {
    try {
      final res = await _client.dio.post(
        ApiEndpoints.cancelOrder(orderId),
        data: {'reason': reason},
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return OrderModel.fromJson((data['order'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<void> reorder(String orderId) async {
    try {
      await _client.dio.post(ApiEndpoints.reorder(orderId));
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<GatewayPaymentInfo> createRazorpayOrder(String orderId) async {
    try {
      final res = await _client.dio.post(
        ApiEndpoints.razorpayCreateOrder,
        data: {'orderId': orderId},
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return GatewayPaymentInfo.fromJson(data);
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<OrderModel> verifyRazorpayPayment({
    required String orderId,
    required String razorpayOrderId,
    required String razorpayPaymentId,
    required String razorpaySignature,
  }) async {
    try {
      final res = await _client.dio.post(
        ApiEndpoints.razorpayVerify,
        data: {
          'orderId': orderId,
          'razorpayOrderId': razorpayOrderId,
          'razorpayPaymentId': razorpayPaymentId,
          'razorpaySignature': razorpaySignature,
        },
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return OrderModel.fromJson((data['order'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<OrderModel> failRazorpayPayment({
    required String orderId,
    required String razorpayOrderId,
    String reason = 'Payment cancelled',
    bool abandonCheckout = false,
  }) async {
    try {
      final res = await _client.dio.post(
        ApiEndpoints.razorpayFail,
        data: {
          'orderId': orderId,
          'razorpayOrderId': razorpayOrderId,
          'reason': reason,
          'abandonCheckout': abandonCheckout,
        },
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return OrderModel.fromJson((data['order'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }
}
