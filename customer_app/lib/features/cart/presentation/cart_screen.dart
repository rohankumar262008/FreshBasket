import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/money_formatter.dart';
import '../../../shared/widgets/app_states.dart';
import '../../auth/presentation/auth_controller.dart';
import 'cart_controller.dart';

class CartScreen extends ConsumerStatefulWidget {
  const CartScreen({super.key, required this.onBrowseCatalog});

  final VoidCallback onBrowseCatalog;

  @override
  ConsumerState<CartScreen> createState() => _CartScreenState();
}

class _CartScreenState extends ConsumerState<CartScreen> {
  final _couponController = TextEditingController();

  @override
  void dispose() {
    _couponController.dispose();
    super.dispose();
  }

  Future<void> _applyCoupon(String code) async {
    if (code.trim().isEmpty) return;
    try {
      await ref.read(cartControllerProvider.notifier).applyCoupon(code);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Coupon ${code.trim().toUpperCase()} applied')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    if (auth.status == AuthStatus.unknown) {
      return Scaffold(
        appBar: AppBar(title: const Text('My Cart', style: TextStyle(fontWeight: FontWeight.w800))),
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
        appBar: AppBar(title: const Text('My Cart', style: TextStyle(fontWeight: FontWeight.w800))),
        body: AppEmptyView(
          icon: Icons.shopping_cart_outlined,
          title: 'Sign in to view your cart',
          subtitle: 'Your FreshBasket cart syncs securely with your account.',
          actionLabel: 'Sign In',
          onAction: () => context.push('/login'),
        ),
      );
    }

    final state = ref.watch(cartControllerProvider);
    final couponsAsync = ref.watch(availableCouponsProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('My Cart', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          if (state.cart.items.isNotEmpty)
            TextButton(
              onPressed: state.isMutating
                  ? null
                  : () => ref.read(cartControllerProvider.notifier).clear(),
              child: const Text('Clear'),
            ),
        ],
      ),
      body: Builder(
        builder: (context) {
          if (state.isLoading) {
            return const AppLoadingView(message: 'Loading your cart...');
          }
          if (state.errorMessage != null && state.cart.items.isEmpty) {
            return AppErrorView(
              message: state.errorMessage!,
              onRetry: () => ref.read(cartControllerProvider.notifier).loadCart(),
            );
          }
          if (state.cart.items.isEmpty) {
            return AppEmptyView(
              icon: Icons.shopping_cart_outlined,
              title: 'Your cart is empty',
              subtitle: 'Add fresh groceries from the catalog to start checkout.',
              actionLabel: 'Browse Groceries',
              onAction: widget.onBrowseCatalog,
            );
          }

          final cart = state.cart;
          final pricing = cart.pricing;

          return Column(
            children: [
              Expanded(
                child: RefreshIndicator(
                  color: AppColors.primary,
                  onRefresh: () => ref.read(cartControllerProvider.notifier).loadCart(),
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      ...cart.items.map(
                        (item) => Card(
                          margin: const EdgeInsets.only(bottom: 12),
                          child: Padding(
                            padding: const EdgeInsets.all(12),
                            child: Row(
                              children: [
                                Container(
                                  width: 56,
                                  height: 56,
                                  decoration: BoxDecoration(
                                    color: AppColors.primarySoft,
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                  clipBehavior: Clip.antiAlias,
                                  child: item.imageUrl.isNotEmpty
                                      ? Image.network(
                                          item.imageUrl,
                                          fit: BoxFit.cover,
                                          errorBuilder: (_, _, _) => const Icon(
                                            Icons.eco_outlined,
                                            color: AppColors.primary,
                                          ),
                                        )
                                      : const Icon(Icons.eco_outlined, color: AppColors.primary),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        item.name,
                                        style: const TextStyle(fontWeight: FontWeight.w700),
                                      ),
                                      Text(
                                        '${item.unitLabel} • ${MoneyFormatter.formatPaise(item.unitPricePaise)}',
                                        style: const TextStyle(
                                          color: AppColors.textSecondary,
                                          fontSize: 12,
                                        ),
                                      ),
                                      const SizedBox(height: 4),
                                      Text(
                                        MoneyFormatter.formatPaise(item.lineTotalPaise),
                                        style: const TextStyle(
                                          color: AppColors.primaryDark,
                                          fontWeight: FontWeight.w800,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    IconButton(
                                      icon: const Icon(Icons.remove_circle_outline),
                                      onPressed: state.isMutating
                                          ? null
                                          : () => ref
                                              .read(cartControllerProvider.notifier)
                                              .updateQuantity(item.productId, item.quantity - 1),
                                    ),
                                    Text(
                                      '${item.quantity}',
                                      style: const TextStyle(fontWeight: FontWeight.w700),
                                    ),
                                    IconButton(
                                      icon: const Icon(Icons.add_circle_outline, color: AppColors.primary),
                                      onPressed: state.isMutating
                                          ? null
                                          : () async {
                                              try {
                                                await ref
                                                    .read(cartControllerProvider.notifier)
                                                    .updateQuantity(item.productId, item.quantity + 1);
                                              } catch (e) {
                                                if (context.mounted) {
                                                  ScaffoldMessenger.of(context).showSnackBar(
                                                    SnackBar(content: Text(e.toString())),
                                                  );
                                                }
                                              }
                                            },
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 8),
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text('Promo Coupon', style: TextStyle(fontWeight: FontWeight.w700)),
                              const SizedBox(height: 10),
                              if (cart.couponCode != null)
                                Row(
                                  children: [
                                    Chip(
                                      backgroundColor: AppColors.primarySoft,
                                      label: Text(
                                        'Applied: ${cart.couponCode}',
                                        style: const TextStyle(
                                          color: AppColors.primaryDark,
                                          fontWeight: FontWeight.w700,
                                        ),
                                      ),
                                    ),
                                    const Spacer(),
                                    TextButton(
                                      onPressed: state.isMutating
                                          ? null
                                          : () => ref.read(cartControllerProvider.notifier).removeCoupon(),
                                      child: const Text('Remove'),
                                    ),
                                  ],
                                )
                              else ...[
                                Row(
                                  children: [
                                    Expanded(
                                      child: TextField(
                                        controller: _couponController,
                                        textCapitalization: TextCapitalization.characters,
                                        decoration: const InputDecoration(
                                          hintText: 'Enter coupon code',
                                          isDense: true,
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    FilledButton(
                                      onPressed: state.isMutating
                                          ? null
                                          : () => _applyCoupon(_couponController.text),
                                      child: const Text('Apply'),
                                    ),
                                  ],
                                ),
                                couponsAsync.maybeWhen(
                                  data: (list) {
                                    if (list.isEmpty) return const SizedBox.shrink();
                                    return Padding(
                                      padding: const EdgeInsets.only(top: 10),
                                      child: Wrap(
                                        spacing: 8,
                                        runSpacing: 6,
                                        children: list
                                            .map(
                                              (c) => ActionChip(
                                                label: Text(c.code),
                                                onPressed:
                                                    state.isMutating ? null : () => _applyCoupon(c.code),
                                              ),
                                            )
                                            .toList(),
                                      ),
                                    );
                                  },
                                  orElse: () => const SizedBox.shrink(),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            children: [
                              _PriceRow('Subtotal', pricing.subtotalPaise),
                              if (pricing.discountPaise > 0)
                                _PriceRow('Coupon Discount', -pricing.discountPaise, isDiscount: true),
                              _PriceRow(
                                'Delivery Fee',
                                pricing.deliveryFeePaise,
                                zeroLabel: 'FREE',
                              ),
                              _PriceRow('GST & Taxes', pricing.taxPaise),
                              const Divider(height: 18),
                              _PriceRow('Total Payable', pricing.totalAmountPaise, isTotal: true),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              SafeArea(
                top: false,
                child: Container(
                  padding: const EdgeInsets.all(16),
                  decoration: const BoxDecoration(
                    color: AppColors.surface,
                    border: Border(top: BorderSide(color: AppColors.border)),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text('Total', style: TextStyle(color: AppColors.textSecondary, fontSize: 12)),
                            Text(
                              MoneyFormatter.formatPaise(pricing.totalAmountPaise),
                              style: const TextStyle(
                                fontSize: 18,
                                fontWeight: FontWeight.w800,
                                color: AppColors.primaryDark,
                              ),
                            ),
                          ],
                        ),
                      ),
                      FilledButton(
                        onPressed: state.isMutating ? null : () => context.push('/checkout'),
                        child: const Text('Proceed to Checkout'),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

class _PriceRow extends StatelessWidget {
  const _PriceRow(
    this.label,
    this.paise, {
    this.isTotal = false,
    this.isDiscount = false,
    this.zeroLabel,
  });

  final String label;
  final int paise;
  final bool isTotal;
  final bool isDiscount;
  final String? zeroLabel;

  @override
  Widget build(BuildContext context) {
    final valueText = (paise == 0 && zeroLabel != null)
        ? zeroLabel!
        : MoneyFormatter.formatPaise(paise);

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(
            label,
            style: TextStyle(
              fontWeight: isTotal ? FontWeight.w800 : FontWeight.w500,
              fontSize: isTotal ? 16 : 14,
            ),
          ),
          Text(
            valueText,
            style: TextStyle(
              fontWeight: isTotal ? FontWeight.w800 : FontWeight.w600,
              fontSize: isTotal ? 16 : 14,
              color: isDiscount
                  ? AppColors.primary
                  : (isTotal ? AppColors.primaryDark : AppColors.textPrimary),
            ),
          ),
        ],
      ),
    );
  }
}
