import 'package:dio/dio.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../domain/notification_model.dart';

final deliveryNotificationRepoProvider = Provider<DeliveryNotificationRepository>((ref) {
  return DeliveryNotificationRepository(ref.watch(apiClientProvider));
});

final deliveryNotificationsProvider = FutureProvider<List<DeliveryNotificationItem>>((ref) {
  return ref.watch(deliveryNotificationRepoProvider).list();
});

class DeliveryNotificationRepository {
  DeliveryNotificationRepository(this._client);

  final ApiClient _client;

  Future<List<DeliveryNotificationItem>> list() async {
    try {
      final res = await _client.dio.get<Map<String, dynamic>>(ApiEndpoints.notifications);
      final data = res.data?['data'] as Map<String, dynamic>? ?? {};
      final list = data['notifications'] as List? ?? [];
      return list
          .whereType<Map<String, dynamic>>()
          .map(DeliveryNotificationItem.fromJson)
          .toList();
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }

  Future<void> markRead(String id) async {
    try {
      await _client.dio.patch<void>(ApiEndpoints.markNotificationRead(id));
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }

  Future<void> syncFcmTokenIfAvailable() async {
    if (Firebase.apps.isEmpty) return;
    try {
      final messaging = FirebaseMessaging.instance;
      await messaging.requestPermission();
      final token = await messaging.getToken();
      if (token != null && token.isNotEmpty) {
        await _client.dio.post<void>(ApiEndpoints.fcmToken, data: {'token': token});
      }
    } catch (_) {
      // Safe fallback when FCM is unavailable
    }
  }

  Future<void> unregisterFcmTokenIfAvailable() async {
    if (Firebase.apps.isEmpty) return;
    try {
      final token = await FirebaseMessaging.instance.getToken();
      if (token != null && token.isNotEmpty) {
        await _client.dio.delete<void>(ApiEndpoints.fcmToken, data: {'token': token});
      }
    } catch (_) {
      // Ignore on logout
    }
  }
}
