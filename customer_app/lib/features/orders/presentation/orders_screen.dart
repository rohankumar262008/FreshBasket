import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/money_formatter.dart';
import '../../../shared/widgets/app_states.dart';
import '../../auth/presentation/auth_controller.dart';
import 'orders_controller.dart';

class OrdersScreen extends ConsumerWidget {
  const OrdersScreen({super.key, required this.onBrowseCatalog});

  final VoidCallback onBrowseCatalog;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    if (auth.status == AuthStatus.unknown) {
      return Scaffold(
        appBar: AppBar(title: const Text('My Orders', style: TextStyle(fontWeight: FontWeight.w800))),
        body: auth.sessionRestoreFailed
            ? AppErrorView(
                message: auth.errorMessage ??
                    'Unable to restore your session. Please check your connection and try again.',
                onRetry: () => ref.read(authControllerProvider.notifier).restoreSession(),
              )
            : const AppLoadingView(message: 'Restoring your session...'),
      );
    }
    if (!auth.isAuthenticated) {
      return Scaffold(
        appBar: AppBar(title: const Text('My Orders', style: TextStyle(fontWeight: FontWeight.w800))),
        body: AppEmptyView(
          icon: Icons.receipt_long_outlined,
          title: 'Sign in to view your orders',
          subtitle: 'Track live order status, view invoices, and reorder anytime.',
          actionLabel: 'Sign In',
          onAction: () => context.push('/login'),
        ),
      );
    }

    final ordersAsync = ref.watch(ordersListProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('My Orders', style: TextStyle(fontWeight: FontWeight.w800))),
      body: RefreshIndicator(
        color: AppColors.primary,
        onRefresh: () async => ref.invalidate(ordersListProvider),
        child: ordersAsync.when(
          loading: () => const AppLoadingView(message: 'Loading your orders...'),
          error: (err, _) => AppErrorView(
            message: err.toString(),
            onRetry: () => ref.invalidate(ordersListProvider),
          ),
          data: (orders) {
            if (orders.isEmpty) {
              return AppEmptyView(
                icon: Icons.receipt_long_outlined,
                title: 'No orders yet',
                subtitle: 'Your placed FreshBasket grocery orders will appear here.',
                actionLabel: 'Start Shopping',
                onAction: onBrowseCatalog,
              );
            }

            return ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: orders.length,
              separatorBuilder: (_, _) => const SizedBox(height: 12),
              itemBuilder: (context, index) {
                final order = orders[index];
                return Card(
                  child: ListTile(
                    contentPadding: const EdgeInsets.all(14),
                    title: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(order.orderNumber, style: const TextStyle(fontWeight: FontWeight.w800)),
                        Chip(
                          backgroundColor: AppColors.primarySoft,
                          label: Text(
                            order.status,
                            style: const TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w700,
                              color: AppColors.primaryDark,
                            ),
                          ),
                        ),
                      ],
                    ),
                    subtitle: Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Text(
                        '${order.items.length} item(s) • ${order.paymentMethod} (${order.paymentStatus}) • ${MoneyFormatter.formatPaise(order.pricing.totalAmountPaise)}',
                      ),
                    ),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/orders/${order.id}'),
                  ),
                );
              },
            );
          },
        ),
      ),
    );
  }
}
