import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/providers/core_providers.dart';
import '../data/delivery_repository.dart';
import '../domain/delivery_models.dart';

final deliveryRepositoryProvider = Provider<DeliveryRepository>((ref) {
  return DeliveryRepository(ref.watch(apiClientProvider));
});

final activeOrdersProvider = FutureProvider<List<DeliveryOrderModel>>((ref) {
  return ref.watch(deliveryRepositoryProvider).listAssignedOrders();
});

final historyOrdersProvider = FutureProvider<List<DeliveryOrderModel>>((ref) {
  return ref.watch(deliveryRepositoryProvider).getHistory();
});

final earningsSummaryProvider = FutureProvider<DeliveryEarningsSummary>((ref) {
  return ref.watch(deliveryRepositoryProvider).getEarnings();
});

final orderDetailProvider =
    FutureProvider.family<DeliveryOrderModel, String>((ref, orderId) {
  return ref.watch(deliveryRepositoryProvider).getOrderDetail(orderId);
});
