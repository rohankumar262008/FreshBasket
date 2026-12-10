import 'package:dio/dio.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../domain/notification_model.dart';

final notificationRepositoryProvider = Provider<NotificationRepository>((ref) {
  return NotificationRepository(client: ref.watch(apiClientProvider));
});

final notificationsProvider = FutureProvider<NotificationsPageData>((ref) {
  return ref.watch(notificationRepositoryProvider).listNotifications();
});

class NotificationRepository {
  NotificationRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  Future<NotificationsPageData> listNotifications({int page = 1, int limit = 30}) async {
    try {
      final res = await _client.dio.get(
        ApiEndpoints.notifications,
        queryParameters: {'page': page, 'limit': limit},
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      final list = (data['notifications'] as List?) ?? const [];
      return NotificationsPageData(
        items: list.whereType<Map<String, dynamic>>().map(NotificationItem.fromJson).toList(),
        unreadCount: (data['unreadCount'] as num?)?.toInt() ?? 0,
      );
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<void> markRead(String notificationId) async {
    try {
      await _client.dio.patch(ApiEndpoints.markNotificationRead(notificationId));
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<void> markAllRead() async {
    try {
      await _client.dio.patch(ApiEndpoints.markAllNotificationsRead);
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  /// Registers device FCM token if Firebase is initialized in this build; otherwise no-ops safely.
  Future<void> syncFcmTokenIfAvailable() async {
    if (Firebase.apps.isEmpty) return;
    try {
      final messaging = FirebaseMessaging.instance;
      await messaging.requestPermission();
      final token = await messaging.getToken();
      if (token != null && token.isNotEmpty) {
        await _client.dio.post(ApiEndpoints.fcmToken, data: {'token': token});
      }
    } catch (_) {
      // Safe fallback when FCM is unavailable on local dev/emulator
    }
  }

  Future<void> unregisterFcmTokenIfAvailable() async {
    if (Firebase.apps.isEmpty) return;
    try {
      final token = await FirebaseMessaging.instance.getToken();
      if (token != null && token.isNotEmpty) {
        await _client.dio.delete(ApiEndpoints.fcmToken, data: {'token': token});
      }
    } catch (_) {
      // Ignore during logout
    }
  }
}
