import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';

import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';

final locationTrackingServiceProvider = Provider<LocationTrackingService>((ref) {
  final svc = LocationTrackingService(ref.watch(apiClientProvider));
  ref.onDispose(svc.stop);
  return svc;
});

/// Privacy-controlled GPS updater:
/// - Collects location ONLY when partner is explicitly online or has active deliveries.
/// - Handles foreground and background permissions separately.
/// - Stops immediately when shift goes offline or active deliveries reach 0.
class LocationTrackingService {
  LocationTrackingService(this._client);

  final ApiClient _client;
  StreamSubscription<Position>? _sub;
  DateTime? _lastSentAt;

  bool get isTracking => _sub != null;

  static bool shouldCollect({required bool isAvailable, required int activeDeliveriesCount}) {
    return isAvailable || activeDeliveriesCount > 0;
  }

  Future<void> syncTrackingState({
    required bool isAvailable,
    required int activeDeliveriesCount,
  }) async {
    if (!shouldCollect(isAvailable: isAvailable, activeDeliveriesCount: activeDeliveriesCount)) {
      await stop();
      return;
    }
    if (_sub != null) return;

    try {
      final enabled = await Geolocator.isLocationServiceEnabled();
      if (!enabled) return;

      // 1. Foreground permission first
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) {
        perm = await Geolocator.requestPermission();
      }
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
        return;
      }

      // 2. Separately request background (always) permission if currently whileInUse; continue in foreground if declined
      if (perm == LocationPermission.whileInUse) {
        await Geolocator.requestPermission();
      }

      _sub = Geolocator.getPositionStream(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          distanceFilter: 50,
        ),
      ).listen((pos) async {
        final now = DateTime.now();
        if (_lastSentAt != null && now.difference(_lastSentAt!).inSeconds < 15) {
          return;
        }
        _lastSentAt = now;
        try {
          await _client.dio.patch<void>(
            ApiEndpoints.location,
            data: {'lat': pos.latitude, 'lng': pos.longitude},
          );
        } catch (_) {
          // Ignore transient network errors during background ping
        }
      });
    } catch (_) {
      // Safe fallback on unsupported platforms/tests
    }
  }

  Future<void> stop() async {
    await _sub?.cancel();
    _sub = null;
  }
}
