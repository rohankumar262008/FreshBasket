import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/providers/core_providers.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/money_formatter.dart';
import '../../../shared/widgets/app_states.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../cart/domain/cart_models.dart';
import '../../cart/presentation/cart_controller.dart';
import '../../profile/domain/address_model.dart';
import '../../profile/presentation/profile_controller.dart';
import '../data/order_repository.dart';
import '../data/razorpay_payment_service.dart';
import 'orders_controller.dart';

enum _CheckoutStep { address, confirmDetails, payment }

enum _PaymentOption { cod, upi, cards, netBanking }

class CheckoutScreen extends ConsumerStatefulWidget {
  const CheckoutScreen({super.key});

  @override
  ConsumerState<CheckoutScreen> createState() => _CheckoutScreenState();
}

class _CheckoutScreenState extends ConsumerState<CheckoutScreen> {
  _CheckoutStep _step = _CheckoutStep.address;
  String? _selectedAddressId;
  _PaymentOption _paymentOption = _PaymentOption.cod;
  final _instructionsController = TextEditingController();
  final _couponController = TextEditingController();
  bool _submitting = false;
  bool _couponBusy = false;
  String? _couponMessage;

  @override
  void dispose() {
    _instructionsController.dispose();
    _couponController.dispose();
    super.dispose();
  }

  CustomerAddress? _resolveSelectedAddress(List<CustomerAddress> addresses) {
    if (addresses.isEmpty) return null;
    if (_selectedAddressId != null) {
      for (final addr in addresses) {
        if (addr.id == _selectedAddressId) return addr;
      }
    }
    return addresses.firstWhere((a) => a.isDefault, orElse: () => addresses.first);
  }

  Future<void> _applyCoupon(String code) async {
    final trimmed = code.trim().toUpperCase();
    if (trimmed.isEmpty || _couponBusy) return;
    setState(() {
      _couponBusy = true;
      _couponMessage = null;
    });
    try {
      await ref.read(cartControllerProvider.notifier).applyCoupon(trimmed);
      _couponController.clear();
      if (!mounted) return;
      setState(() => _couponMessage = 'Coupon $trimmed applied');
    } catch (e) {
      if (!mounted) return;
      setState(() => _couponMessage = e.toString());
    } finally {
      if (mounted) setState(() => _couponBusy = false);
    }
  }

  Future<void> _removeCoupon() async {
    if (_couponBusy) return;
    setState(() {
      _couponBusy = true;
      _couponMessage = null;
    });
    try {
      await ref.read(cartControllerProvider.notifier).removeCoupon();
      if (!mounted) return;
      setState(() => _couponMessage = 'Coupon removed');
    } catch (e) {
      if (!mounted) return;
      setState(() => _couponMessage = e.toString());
    } finally {
      if (mounted) setState(() => _couponBusy = false);
    }
  }

  Future<void> _placeOrder(List<CustomerAddress> addresses) async {
    if (_submitting) return;
    final selectedAddress = _resolveSelectedAddress(addresses);
    if (selectedAddress == null) {
      setState(() => _step = _CheckoutStep.address);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please select or add a delivery address')),
      );
      return;
    }

    final isOnline = _paymentOption != _PaymentOption.cod;
    final paymentMethod = isOnline ? 'RAZORPAY' : 'COD';

    setState(() => _submitting = true);
    final idempotencyKey = 'fb-${DateTime.now().microsecondsSinceEpoch}';

    try {
      final result = await ref.read(orderRepositoryProvider).placeOrder(
            addressId: selectedAddress.id,
            paymentMethod: paymentMethod,
            deliveryInstructions: _instructionsController.text,
            idempotencyKey: idempotencyKey,
          );

      if (!isOnline) {
        await ref.read(cartControllerProvider.notifier).loadCart();
        ref.invalidate(ordersListProvider);
        if (!mounted) return;
        context.go('/orders/${result.order.id}');
        return;
      }

      final user = ref.read(authControllerProvider).user;
      final outcome = await ref.read(razorpayPaymentServiceProvider).payForOrder(
            order: result.order,
            initialGatewayInfo: result.payment,
            customerName: user?.name,
            customerPhone: user?.phone,
            customerEmail: user?.email,
          );

      if (outcome.isVerified) {
        await ref.read(cartControllerProvider.notifier).loadCart();
      }
      ref.invalidate(ordersListProvider);
      ref.invalidate(orderDetailProvider(result.order.id));

      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(outcome.message)),
      );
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
    final couponsAsync = ref.watch(availableCouponsProvider);
    final config = ref.watch(appConfigProvider);
    final pricing = cartState.cart.pricing;
    final onlineEnabled = config.hasRazorpayKey;

    if (!onlineEnabled && _paymentOption != _PaymentOption.cod) {
      _paymentOption = _PaymentOption.cod;
    }

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('Checkout', style: TextStyle(fontWeight: FontWeight.w800)),
        leading: IconButton(
          icon: const Icon(Icons.arrow_back),
          onPressed: () {
            if (_step == _CheckoutStep.payment) {
              setState(() => _step = _CheckoutStep.confirmDetails);
            } else if (_step == _CheckoutStep.confirmDetails) {
              setState(() => _step = _CheckoutStep.address);
            } else {
              context.pop();
            }
          },
        ),
      ),
      body: cartState.isLoading && cartState.cart.items.isEmpty
          ? const AppLoadingView(message: 'Loading your cart...')
          : cartState.cart.items.isEmpty
              ? AppEmptyView(
                  title: 'Your cart is empty',
                  subtitle: 'Add fresh groceries before checking out.',
                  icon: Icons.shopping_cart_outlined,
                  actionLabel: 'Back to Cart',
                  onAction: () => context.pop(),
                )
              : addressesAsync.when(
                  loading: () => const AppLoadingView(message: 'Loading delivery addresses...'),
                  error: (err, _) => AppErrorView(
                    message: err.toString(),
                    onRetry: () => ref.invalidate(addressesProvider),
                  ),
                  data: (addresses) {
                    final selectedAddress = _resolveSelectedAddress(addresses);
                    if (_selectedAddressId == null && selectedAddress != null) {
                      _selectedAddressId = selectedAddress.id;
                    }

                    return Column(
                      children: [
                        _CheckoutStepper(
                          currentStep: _step,
                          onSelectStep: (target) {
                            if (_submitting) return;
                            if (target == _CheckoutStep.address) {
                              setState(() => _step = _CheckoutStep.address);
                            } else if (target == _CheckoutStep.confirmDetails &&
                                selectedAddress != null) {
                              setState(() => _step = _CheckoutStep.confirmDetails);
                            } else if (target == _CheckoutStep.payment &&
                                selectedAddress != null) {
                              setState(() => _step = _CheckoutStep.payment);
                            }
                          },
                        ),
                        Expanded(
                          child: switch (_step) {
                            _CheckoutStep.address => _buildAddressStep(addresses, selectedAddress),
                            _CheckoutStep.confirmDetails => _buildConfirmDetailsStep(
                                cartState.cart,
                                selectedAddress,
                                couponsAsync,
                              ),
                            _CheckoutStep.payment => _buildPaymentStep(pricing, onlineEnabled),
                          },
                        ),
                      ],
                    );
                  },
                ),
      bottomNavigationBar: cartState.cart.items.isEmpty
          ? null
          : addressesAsync.maybeWhen(
              data: (addresses) {
                final selectedAddress = _resolveSelectedAddress(addresses);
                return _buildBottomBar(
                  pricing: pricing,
                  addresses: addresses,
                  selectedAddress: selectedAddress,
                );
              },
              orElse: () => null,
            ),
    );
  }

  Widget _buildAddressStep(
    List<CustomerAddress> addresses,
    CustomerAddress? selectedAddress,
  ) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              'Select Delivery Address',
              style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
            ),
            TextButton.icon(
              onPressed: () => context.push('/addresses'),
              icon: const Icon(Icons.add_location_alt_outlined, size: 18),
              label: const Text('Add / Manage'),
            ),
          ],
        ),
        const SizedBox(height: 8),
        if (addresses.isEmpty)
          _RoundedSurfaceCard(
            child: ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const CircleAvatar(
                backgroundColor: AppColors.primarySoft,
                child: Icon(Icons.add_location_alt_outlined, color: AppColors.primary),
              ),
              title: const Text(
                'No saved delivery address',
                style: TextStyle(fontWeight: FontWeight.w700),
              ),
              subtitle: const Text('Tap to add your home or work address'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => context.push('/addresses'),
            ),
          )
        else
          ...addresses.map(
            (addr) {
              final isSelected = selectedAddress?.id == addr.id;
              return Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: _RoundedSurfaceCard(
                  borderColor: isSelected ? AppColors.primary : AppColors.border,
                  backgroundColor: isSelected ? AppColors.primarySoft : AppColors.surface,
                  child: RadioListTile<String>(
                    value: addr.id,
                    groupValue: selectedAddress?.id,
                    activeColor: AppColors.primary,
                    contentPadding: EdgeInsets.zero,
                    onChanged: (val) => setState(() => _selectedAddressId = val),
                    title: Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                          decoration: BoxDecoration(
                            color: AppColors.primary.withValues(alpha: 0.12),
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Text(
                            addr.label,
                            style: const TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w700,
                              color: AppColors.primaryDark,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            addr.recipientName,
                            style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ],
                    ),
                    subtitle: Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Text(
                        '${addr.shortSummary}\nPhone: ${addr.phone}',
                        style: const TextStyle(fontSize: 13, color: AppColors.textSecondary),
                      ),
                    ),
                  ),
                ),
              );
            },
          ),
        const SizedBox(height: 12),
        Text(
          'Delivery Instructions',
          style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 8),
        TextField(
          controller: _instructionsController,
          maxLines: 2,
          decoration: const InputDecoration(
            hintText: 'Leave at door, call on arrival, etc. (optional)',
          ),
        ),
      ],
    );
  }

  Widget _buildConfirmDetailsStep(
    CartModel cart,
    CustomerAddress? selectedAddress,
    AsyncValue<List<CouponOption>> couponsAsync,
  ) {
    final pricing = cart.pricing;

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      children: [
        // 1. Selected Delivery Address Card with Change button
        _RoundedSurfaceCard(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const CircleAvatar(
                radius: 18,
                backgroundColor: AppColors.primarySoft,
                child: Icon(Icons.location_on_outlined, color: AppColors.primary, size: 20),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Text(
                          'Delivering to ${selectedAddress?.label ?? 'Address'}',
                          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                        ),
                        const Spacer(),
                        TextButton(
                          onPressed: () => setState(() => _step = _CheckoutStep.address),
                          style: TextButton.styleFrom(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                            minimumSize: Size.zero,
                            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          ),
                          child: const Text('Change'),
                        ),
                      ],
                    ),
                    if (selectedAddress != null) ...[
                      const SizedBox(height: 2),
                      Text(
                        '${selectedAddress.recipientName} • ${selectedAddress.phone}',
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        selectedAddress.shortSummary,
                        style: const TextStyle(fontSize: 12, color: AppColors.textSecondary),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        // 2. Estimated Delivery Info
        const _RoundedSurfaceCard(
          backgroundColor: AppColors.primarySoft,
          borderColor: Color(0xFFBBF7D0),
          child: Row(
            children: [
              Icon(Icons.bolt_rounded, color: AppColors.primaryDark, size: 22),
              SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Estimated delivery in 20–30 mins',
                      style: TextStyle(
                        fontWeight: FontWeight.w800,
                        fontSize: 13,
                        color: AppColors.primaryDark,
                      ),
                    ),
                    SizedBox(height: 2),
                    Text(
                      'Freshly packed from your nearest FreshBasket store',
                      style: TextStyle(fontSize: 12, color: AppColors.textSecondary),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        // 3. Cart Products Card
        _RoundedSurfaceCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Items in Your Order (${cart.totalQuantity})',
                style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
              ),
              const SizedBox(height: 10),
              ...cart.items.map(
                (item) => Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Row(
                    children: [
                      _ProductThumb(imageUrl: item.imageUrl),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              item.name,
                              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                            ),
                            const SizedBox(height: 2),
                            Text(
                              '${item.unitLabel} • Qty ${item.quantity}',
                              style: const TextStyle(fontSize: 12, color: AppColors.textSecondary),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(
                        MoneyFormatter.formatPaise(item.lineTotalPaise),
                        style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        // 4. Coupon / Offer Section
        _RoundedSurfaceCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Row(
                children: [
                  Icon(Icons.local_offer_outlined, color: AppColors.primary, size: 18),
                  SizedBox(width: 8),
                  Text(
                    'Coupons & Offers',
                    style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              if (cart.couponCode != null && cart.couponCode!.isNotEmpty)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(
                    color: AppColors.primarySoft,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: const Color(0xFFBBF7D0)),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.check_circle, color: AppColors.primary, size: 18),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          '${cart.couponCode} applied (${MoneyFormatter.formatPaise(pricing.discountPaise)} saved)',
                          style: const TextStyle(
                            fontWeight: FontWeight.w700,
                            fontSize: 13,
                            color: AppColors.primaryDark,
                          ),
                        ),
                      ),
                      TextButton(
                        onPressed: _couponBusy ? null : _removeCoupon,
                        child: const Text('Remove'),
                      ),
                    ],
                  ),
                )
              else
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
                      onPressed: _couponBusy ? null : () => _applyCoupon(_couponController.text),
                      child: Text(_couponBusy ? '...' : 'Apply'),
                    ),
                  ],
                ),
              if (_couponMessage != null) ...[
                const SizedBox(height: 6),
                Text(
                  _couponMessage!,
                  style: const TextStyle(fontSize: 12, color: AppColors.textSecondary),
                ),
              ],
              couponsAsync.maybeWhen(
                data: (coupons) {
                  if (coupons.isEmpty ||
                      (cart.couponCode != null && cart.couponCode!.isNotEmpty)) {
                    return const SizedBox.shrink();
                  }
                  return Padding(
                    padding: const EdgeInsets.only(top: 10),
                    child: Wrap(
                      spacing: 8,
                      runSpacing: 6,
                      children: coupons
                          .take(4)
                          .map(
                            (c) => ActionChip(
                              label: Text(c.code),
                              avatar: const Icon(Icons.discount_outlined, size: 16),
                              onPressed: _couponBusy ? null : () => _applyCoupon(c.code),
                            ),
                          )
                          .toList(),
                    ),
                  );
                },
                orElse: () => const SizedBox.shrink(),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        // 5. Itemized Bill Details Card
        _RoundedSurfaceCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Bill Details',
                style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
              ),
              const SizedBox(height: 10),
              _BillRow(
                label: 'Item Subtotal',
                value: MoneyFormatter.formatPaise(pricing.subtotalPaise),
              ),
              if (pricing.discountPaise > 0) ...[
                const SizedBox(height: 6),
                _BillRow(
                  label: 'Coupon Discount',
                  value: '- ${MoneyFormatter.formatPaise(pricing.discountPaise)}',
                  valueColor: AppColors.primaryDark,
                ),
              ],
              const SizedBox(height: 6),
              _BillRow(
                label: 'Delivery Fee',
                value: pricing.deliveryFeePaise == 0
                    ? 'FREE'
                    : MoneyFormatter.formatPaise(pricing.deliveryFeePaise),
                valueColor: pricing.deliveryFeePaise == 0 ? AppColors.primaryDark : null,
              ),
              const SizedBox(height: 6),
              _BillRow(
                label: 'GST & Taxes',
                value: MoneyFormatter.formatPaise(pricing.taxPaise),
              ),
              const Divider(height: 20),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text(
                    'Total Payable',
                    style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
                  ),
                  Text(
                    MoneyFormatter.formatPaise(pricing.totalAmountPaise),
                    style: const TextStyle(
                      fontWeight: FontWeight.w900,
                      fontSize: 17,
                      color: AppColors.primaryDark,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildPaymentStep(CartPricing pricing, bool onlineEnabled) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      children: [
        Text(
          'Choose Payment Method',
          style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 4),
        Text(
          'Pay ${MoneyFormatter.formatPaise(pricing.totalAmountPaise)} securely',
          style: const TextStyle(fontSize: 13, color: AppColors.textSecondary),
        ),
        const SizedBox(height: 12),

        // Online Payment Methods (disabled until Razorpay is configured and verified)
        _PaymentMethodCard(
          option: _PaymentOption.upi,
          groupValue: _paymentOption,
          title: 'UPI',
          subtitle: onlineEnabled
              ? 'Google Pay, PhonePe, Paytm & any UPI app'
              : 'Currently unavailable — online payments not enabled yet',
          icon: Icons.qr_code_2_rounded,
          available: onlineEnabled,
          onSelect: () => setState(() => _paymentOption = _PaymentOption.upi),
        ),
        const SizedBox(height: 10),
        _PaymentMethodCard(
          option: _PaymentOption.cards,
          groupValue: _paymentOption,
          title: 'Debit / Credit Cards',
          subtitle: onlineEnabled
              ? 'Visa, Mastercard, RuPay'
              : 'Currently unavailable — online payments not enabled yet',
          icon: Icons.credit_card_rounded,
          available: onlineEnabled,
          onSelect: () => setState(() => _paymentOption = _PaymentOption.cards),
        ),
        const SizedBox(height: 10),
        _PaymentMethodCard(
          option: _PaymentOption.netBanking,
          groupValue: _paymentOption,
          title: 'Net Banking',
          subtitle: onlineEnabled
              ? 'All major Indian banks'
              : 'Currently unavailable — online payments not enabled yet',
          icon: Icons.account_balance_rounded,
          available: onlineEnabled,
          onSelect: () => setState(() => _paymentOption = _PaymentOption.netBanking),
        ),
        const SizedBox(height: 10),

        // Cash on Delivery (functional)
        _PaymentMethodCard(
          option: _PaymentOption.cod,
          groupValue: _paymentOption,
          title: 'Cash on Delivery',
          subtitle: 'Pay in cash or UPI at your doorstep on delivery',
          icon: Icons.payments_outlined,
          available: true,
          onSelect: () => setState(() => _paymentOption = _PaymentOption.cod),
        ),
      ],
    );
  }

  Widget _buildBottomBar({
    required CartPricing pricing,
    required List<CustomerAddress> addresses,
    required CustomerAddress? selectedAddress,
  }) {
    final String ctaLabel;
    final VoidCallback? onPressed;

    if (_step == _CheckoutStep.address) {
      ctaLabel = 'Continue';
      onPressed = selectedAddress == null
          ? null
          : () => setState(() => _step = _CheckoutStep.confirmDetails);
    } else if (_step == _CheckoutStep.confirmDetails) {
      ctaLabel = 'Continue';
      onPressed = () => setState(() => _step = _CheckoutStep.payment);
    } else {
      final isOnline = _paymentOption != _PaymentOption.cod;
      ctaLabel = isOnline
          ? 'Pay ${MoneyFormatter.formatPaise(pricing.totalAmountPaise)}'
          : 'Place COD Order';
      onPressed = _submitting ? null : () => _placeOrder(addresses);
    }

    return Container(
      decoration: BoxDecoration(
        color: AppColors.surface,
        border: const Border(top: BorderSide(color: AppColors.border)),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.05),
            blurRadius: 10,
            offset: const Offset(0, -2),
          ),
        ],
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (pricing.discountPaise > 0)
                      Text(
                        'Saved ${MoneyFormatter.formatPaise(pricing.discountPaise)}',
                        style: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          color: AppColors.primary,
                        ),
                      )
                    else
                      const Text(
                        'Total Payable',
                        style: TextStyle(fontSize: 12, color: AppColors.textSecondary),
                      ),
                    Text(
                      MoneyFormatter.formatPaise(pricing.totalAmountPaise),
                      style: const TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w900,
                        color: AppColors.primaryDark,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                flex: 2,
                child: FilledButton(
                  onPressed: onPressed,
                  child: _submitting
                      ? const SizedBox(
                          height: 20,
                          width: 20,
                          child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                        )
                      : Text(ctaLabel),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _CheckoutStepper extends StatelessWidget {
  const _CheckoutStepper({
    required this.currentStep,
    required this.onSelectStep,
  });

  final _CheckoutStep currentStep;
  final ValueChanged<_CheckoutStep> onSelectStep;

  @override
  Widget build(BuildContext context) {
    final steps = [
      (_CheckoutStep.address, 'Address', 1),
      (_CheckoutStep.confirmDetails, 'Confirm Details', 2),
      (_CheckoutStep.payment, 'Payment', 3),
    ];

    return Container(
      color: AppColors.surface,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        children: [
          for (var i = 0; i < steps.length; i++) ...[
            Expanded(
              child: InkWell(
                borderRadius: BorderRadius.circular(10),
                onTap: () => onSelectStep(steps[i].$1),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    CircleAvatar(
                      radius: 12,
                      backgroundColor: currentStep.index >= i
                          ? AppColors.primary
                          : AppColors.border,
                      child: currentStep.index > i
                          ? const Icon(Icons.check, size: 14, color: Colors.white)
                          : Text(
                              '${steps[i].$3}',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w800,
                                color: currentStep.index >= i
                                    ? Colors.white
                                    : AppColors.textSecondary,
                              ),
                            ),
                    ),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(
                        steps[i].$2,
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight:
                              currentStep.index == i ? FontWeight.w800 : FontWeight.w600,
                          color: currentStep.index >= i
                              ? AppColors.textPrimary
                              : AppColors.textSecondary,
                        ),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ),
              ),
            ),
            if (i < steps.length - 1)
              Container(
                width: 14,
                height: 2,
                color: currentStep.index > i ? AppColors.primary : AppColors.border,
              ),
          ],
        ],
      ),
    );
  }
}

class _RoundedSurfaceCard extends StatelessWidget {
  const _RoundedSurfaceCard({
    required this.child,
    this.borderColor = AppColors.border,
    this.backgroundColor = AppColors.surface,
  });

  final Widget child;
  final Color borderColor;
  final Color backgroundColor;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: backgroundColor,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: borderColor),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.03),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Material(
        type: MaterialType.transparency,
        child: child,
      ),
    );
  }
}

class _ProductThumb extends StatelessWidget {
  const _ProductThumb({required this.imageUrl});

  final String imageUrl;

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(10),
      child: Container(
        width: 48,
        height: 48,
        color: AppColors.primarySoft,
        child: imageUrl.isNotEmpty
            ? Image.network(
                imageUrl,
                fit: BoxFit.cover,
                errorBuilder: (_, _, _) => const Icon(
                  Icons.local_grocery_store_outlined,
                  color: AppColors.primary,
                ),
              )
            : const Icon(
                Icons.local_grocery_store_outlined,
                color: AppColors.primary,
              ),
      ),
    );
  }
}

class _PaymentMethodCard extends StatelessWidget {
  const _PaymentMethodCard({
    required this.option,
    required this.groupValue,
    required this.title,
    required this.subtitle,
    required this.icon,
    required this.available,
    required this.onSelect,
  });

  final _PaymentOption option;
  final _PaymentOption groupValue;
  final String title;
  final String subtitle;
  final IconData icon;
  final bool available;
  final VoidCallback onSelect;

  @override
  Widget build(BuildContext context) {
    final isSelected = available && groupValue == option;
    return Opacity(
      opacity: available ? 1.0 : 0.6,
      child: _RoundedSurfaceCard(
        borderColor: isSelected ? AppColors.primary : AppColors.border,
        backgroundColor: isSelected ? AppColors.primarySoft : AppColors.surface,
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: available ? onSelect : null,
          child: Row(
            children: [
              CircleAvatar(
                radius: 20,
                backgroundColor:
                    available ? AppColors.primarySoft : const Color(0xFFF1F5F9),
                child: Icon(
                  icon,
                  color: available ? AppColors.primaryDark : AppColors.textSecondary,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Text(
                          title,
                          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                        ),
                        const SizedBox(width: 8),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                          decoration: BoxDecoration(
                            color: available
                                ? AppColors.primary.withValues(alpha: 0.14)
                                : const Color(0xFFE2E8F0),
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Text(
                            available ? 'Available' : 'Unavailable',
                            style: TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.w700,
                              color: available
                                  ? AppColors.primaryDark
                                  : AppColors.textSecondary,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 3),
                    Text(
                      subtitle,
                      style: const TextStyle(fontSize: 12, color: AppColors.textSecondary),
                    ),
                  ],
                ),
              ),
              Radio<_PaymentOption>(
                value: option,
                groupValue: groupValue,
                activeColor: AppColors.primary,
                onChanged: available ? (_) => onSelect() : null,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _BillRow extends StatelessWidget {
  const _BillRow({
    required this.label,
    required this.value,
    this.valueColor,
  });

  final String label;
  final String value;
  final Color? valueColor;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(label, style: const TextStyle(color: AppColors.textSecondary)),
        Text(
          value,
          style: TextStyle(
            fontWeight: FontWeight.w600,
            color: valueColor ?? AppColors.textPrimary,
          ),
        ),
      ],
    );
  }
}
