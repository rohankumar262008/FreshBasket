import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/money_formatter.dart';
import '../../../shared/widgets/app_states.dart';
import '../../cart/presentation/cart_controller.dart';
import '../../profile/presentation/profile_controller.dart';
import '../data/order_repository.dart';
import 'orders_controller.dart';

class CheckoutScreen extends ConsumerStatefulWidget {
  const CheckoutScreen({super.key});

  @override
  ConsumerState<CheckoutScreen> createState() => _CheckoutScreenState();
}

class _CheckoutScreenState extends ConsumerState<CheckoutScreen> {
  String? _selectedAddressId;
  String _paymentMethod = 'COD';
  final _instructionsController = TextEditingController();
  bool _submitting = false;

  @override
  void dispose() {
    _instructionsController.dispose();
    super.dispose();
  }

  Future<void> _placeOrder() async {
    final addressId = _selectedAddressId;
    if (addressId == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please select or add a delivery address')),
      );
      return;
    }

    setState(() => _submitting = true);
    final idempotencyKey = 'fb-${DateTime.now().microsecondsSinceEpoch}';

    try {
      final result = await ref.read(orderRepositoryProvider).placeOrder(
            addressId: addressId,
            paymentMethod: _paymentMethod,
            deliveryInstructions: _instructionsController.text,
            idempotencyKey: idempotencyKey,
          );

      await ref.read(cartControllerProvider.notifier).loadCart();
      ref.invalidate(ordersListProvider);

      if (!mounted) return;
      context.go('/orders/${result.order.id}');
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cartState = ref.watch(cartControllerProvider);
    final addressesAsync = ref.watch(addressesProvider);
    final config = ref.watch(appConfigProvider);
    final pricing = cartState.cart.pricing;

    return Scaffold(
      appBar: AppBar(title: const Text('Checkout', style: TextStyle(fontWeight: FontWeight.w800))),
      body: addressesAsync.when(
        loading: () => const AppLoadingView(message: 'Loading checkout...'),
        error: (err, _) => AppErrorView(
          message: err.toString(),
          onRetry: () => ref.invalidate(addressesProvider),
        ),
        data: (addresses) {
          if (_selectedAddressId == null && addresses.isNotEmpty) {
            final def = addresses.firstWhere((a) => a.isDefault, orElse: () => addresses.first);
            _selectedAddressId = def.id;
          }

          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'Delivery Address',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
                  ),
                  TextButton(
                    onPressed: () => context.push('/addresses'),
                    child: const Text('Manage'),
                  ),
                ],
              ),
              if (addresses.isEmpty)
                Card(
                  child: ListTile(
                    leading: const Icon(Icons.add_location_alt_outlined, color: AppColors.primary),
                    title: const Text('Add a delivery address'),
                    onTap: () => context.push('/addresses'),
                  ),
                )
              else
                ...addresses.map(
                  (addr) => Card(
                    margin: const EdgeInsets.only(bottom: 8),
                    child: RadioListTile<String>(
                      value: addr.id,
                      groupValue: _selectedAddressId,
                      activeColor: AppColors.primary,
                      onChanged: (val) => setState(() => _selectedAddressId = val),
                      title: Text('${addr.label} • ${addr.recipientName}'),
                      subtitle: Text(addr.shortSummary),
                    ),
                  ),
                ),
              const SizedBox(height: 16),
              Text(
                'Delivery Instructions',
                style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _instructionsController,
                maxLines: 2,
                decoration: const InputDecoration(
                  hintText: 'Leave at door, ring bell, etc. (optional)',
                ),
              ),
              const SizedBox(height: 16),
              Text(
                'Payment Method',
                style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 8),
              Card(
                child: Column(
                  children: [
                    RadioListTile<String>(
                      value: 'COD',
                      groupValue: _paymentMethod,
                      activeColor: AppColors.primary,
                      onChanged: (val) => setState(() => _paymentMethod = val ?? 'COD'),
                      title: const Text('Cash on Delivery (COD)'),
                      subtitle: const Text('Pay cash when your groceries arrive'),
                    ),
                    const Divider(height: 1),
                    RadioListTile<String>(
                      value: 'RAZORPAY',
                      groupValue: _paymentMethod,
                      activeColor: AppColors.primary,
                      onChanged: (val) => setState(() => _paymentMethod = val ?? 'RAZORPAY'),
                      title: const Text('Razorpay Online Payment'),
                      subtitle: Text(
                        config.hasRazorpayKey
                            ? 'UPI, Cards, NetBanking via Razorpay'
                            : 'Reserves stock & creates Razorpay order (configure RAZORPAY_KEY_ID for live SDK)',
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('Order Summary', style: TextStyle(fontWeight: FontWeight.w800)),
                      const SizedBox(height: 8),
                      Text('${cartState.cart.totalQuantity} item(s)'),
                      const SizedBox(height: 6),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Text('Total Payable', style: TextStyle(fontWeight: FontWeight.w700)),
                          Text(
                            MoneyFormatter.formatPaise(pricing.totalAmountPaise),
                            style: const TextStyle(
                              fontWeight: FontWeight.w800,
                              fontSize: 18,
                              color: AppColors.primaryDark,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 20),
              FilledButton(
                onPressed: (_submitting || cartState.cart.items.isEmpty) ? null : _placeOrder,
                child: _submitting
                    ? const SizedBox(
                        height: 20,
                        width: 20,
                        child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                      )
                    : Text(_paymentMethod == 'COD' ? 'Place COD Order' : 'Reserve & Proceed to Pay'),
              ),
            ],
          );
        },
      ),
    );
  }
}
