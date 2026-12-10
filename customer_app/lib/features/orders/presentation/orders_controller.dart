import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../auth/presentation/auth_controller.dart';
import '../data/order_repository.dart';
import '../domain/order_models.dart';

final ordersListProvider = FutureProvider<List<OrderModel>>((ref) async {
  final auth = ref.watch(authControllerProvider);
  if (!auth.isAuthenticated) return const [];
  return ref.watch(orderRepositoryProvider).listOrders();
});

final orderDetailProvider = FutureProvider.family<OrderModel, String>((ref, orderId) async {
  return ref.watch(orderRepositoryProvider).getOrder(orderId);
});
