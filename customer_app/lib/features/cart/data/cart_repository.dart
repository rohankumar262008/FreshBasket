import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../domain/cart_models.dart';

final cartRepositoryProvider = Provider<CartRepository>((ref) {
  return CartRepository(client: ref.watch(apiClientProvider));
});

class CartRepository {
  CartRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  Future<CartModel> getCart() async {
    try {
      final res = await _client.dio.get(ApiEndpoints.cart);
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return CartModel.fromJson((data['cart'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<CartModel> addItem({required String productId, int quantity = 1}) async {
    try {
      final res = await _client.dio.post(
        ApiEndpoints.cartItems,
        data: {'productId': productId, 'quantity': quantity},
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return CartModel.fromJson((data['cart'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<CartModel> updateItemQuantity({required String productId, required int quantity}) async {
    try {
      final res = await _client.dio.patch(
        ApiEndpoints.cartItemByProduct(productId),
        data: {'quantity': quantity},
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return CartModel.fromJson((data['cart'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<CartModel> removeItem(String productId) async {
    try {
      final res = await _client.dio.delete(ApiEndpoints.cartItemByProduct(productId));
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return CartModel.fromJson((data['cart'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<CartModel> clearCart() async {
    try {
      final res = await _client.dio.delete(ApiEndpoints.cart);
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return CartModel.fromJson((data['cart'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<CartModel> applyCoupon(String code) async {
    try {
      final res = await _client.dio.post(
        ApiEndpoints.cartCoupon,
        data: {'code': code.trim()},
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return CartModel.fromJson((data['cart'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<CartModel> removeCoupon() async {
    try {
      final res = await _client.dio.delete(ApiEndpoints.cartCoupon);
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return CartModel.fromJson((data['cart'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<List<CouponOption>> listAvailableCoupons() async {
    try {
      final res = await _client.dio.get(ApiEndpoints.availableCoupons);
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      final list = (data['coupons'] as List?) ?? const [];
      return list.whereType<Map<String, dynamic>>().map(CouponOption.fromJson).toList();
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }
}
