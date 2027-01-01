import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/utils/money_formatter.dart';
import '../../../shared/widgets/app_states.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../cart/presentation/cart_controller.dart';
import '../data/order_repository.dart';
import '../data/razorpay_payment_service.dart';
import '../domain/order_models.dart';
import 'orders_controller.dart';

class OrderDetailScreen extends ConsumerStatefulWidget {
  const OrderDetailScreen({super.key, required this.orderId});

  final String orderId;

  @override
  ConsumerState<OrderDetailScreen> createState() => _OrderDetailScreenState();
}

class _OrderDetailScreenState extends ConsumerState<OrderDetailScreen> {
  bool _busy = false;
  String? _paymentFeedback;
  bool _paymentFeedbackIsError = false;

  Future<void> _cancelOrder() async {
    setState(() => _busy = true);
    try {
      await ref.read(orderRepositoryProvider).cancelOrder(widget.orderId);
      ref.invalidate(orderDetailProvider(widget.orderId));
      ref.invalidate(ordersListProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Order cancelled')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _completePayment(OrderModel order) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _paymentFeedback = null;
      _paymentFeedbackIsError = false;
    });
    try {
      final user = ref.read(authControllerProvider).user;
      final outcome = await ref.read(razorpayPaymentServiceProvider).payForOrder(
            order: order,
            customerName: user?.name,
            customerPhone: user?.phone,
            customerEmail: user?.email,
          );

      if (outcome.isVerified) {
        await ref.read(cartControllerProvider.notifier).loadCart();
      }
      ref.invalidate(orderDetailProvider(widget.orderId));
      ref.invalidate(ordersListProvider);

      if (!mounted) return;
      setState(() {
        _paymentFeedback = outcome.message;
        _paymentFeedbackIsError = !outcome.isVerified;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(outcome.message)),
      );
    } catch (e) {
      if (mounted) {
        setState(() {
          _paymentFeedback = e.toString();
          _paymentFeedbackIsError = true;
        });
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _regenerateOtp() async {
    setState(() => _busy = true);
    try {
      await ref.read(orderRepositoryProvider).regenerateDeliveryOtp(widget.orderId);
      ref.invalidate(orderDetailProvider(widget.orderId));
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('New delivery OTP generated')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _reorder() async {
    setState(() => _busy = true);
    try {
      await ref.read(orderRepositoryProvider).reorder(widget.orderId);
      await ref.read(cartControllerProvider.notifier).loadCart();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Available items added to your cart')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _formatReservationText(DateTime expiresAt) {
    final local = expiresAt.toLocal();
    final now = DateTime.now();
    final diff = local.difference(now);
    final hh = local.hour.toString().padLeft(2, '0');
    final mm = local.minute.toString().padLeft(2, '0');
    if (diff.isNegative) {
      return 'Reservation expired at $hh:$mm. Please reorder if payment cannot be completed.';
    }
    final mins = diff.inMinutes;
    if (mins >= 1) {
      return 'Items reserved for ~$mins min (until $hh:$mm).';
    }
    return 'Items reserved for less than a minute (until $hh:$mm).';
  }

  @override
  Widget build(BuildContext context) {
    final orderAsync = ref.watch(orderDetailProvider(widget.orderId));

    return Scaffold(
      appBar: AppBar(title: const Text('Order Details')),
      body: orderAsync.when(
        loading: () => const AppLoadingView(message: 'Loading order details...'),
        error: (err, _) => AppErrorView(
          message: err.toString(),
          onRetry: () => ref.invalidate(orderDetailProvider(widget.orderId)),
        ),
        data: (order) {
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            order.orderNumber,
                            style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
                          ),
                          Chip(
                            backgroundColor: AppColors.primarySoft,
                            label: Text(
                              order.status,
                              style: const TextStyle(
                                color: AppColors.primaryDark,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text('Payment: ${order.paymentMethod} • ${order.paymentStatus}'),
                      if (order.cancelReason.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Text(
                            'Reason: ${order.cancelReason}',
                            style: const TextStyle(color: AppColors.error),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
              if (_paymentFeedback != null) ...[
                const SizedBox(height: 12),
                Card(
                  color: _paymentFeedbackIsError ? const Color(0xFFFEF2F2) : AppColors.primarySoft,
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Row(
                      children: [
                        Icon(
                          _paymentFeedbackIsError ? Icons.info_outline : Icons.check_circle_outline,
                          color: _paymentFeedbackIsError ? AppColors.error : AppColors.primaryDark,
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            _paymentFeedback!,
                            style: TextStyle(
                              fontWeight: FontWeight.w600,
                              color: _paymentFeedbackIsError
                                  ? AppColors.error
                                  : AppColors.primaryDark,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
              if (order.needsPayment) ...[
                const SizedBox(height: 12),
                Card(
                  color: const Color(0xFFFFFBEB),
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Row(
                          children: [
                            Icon(Icons.schedule, color: Color(0xFFB45309)),
                            SizedBox(width: 8),
                            Text(
                              'Payment Pending',
                              style: TextStyle(
                                fontWeight: FontWeight.w800,
                                fontSize: 15,
                                color: Color(0xFF92400E),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 6),
                        const Text(
                          'Complete online payment to confirm your order and begin packing.',
                          style: TextStyle(fontSize: 13, color: Color(0xFF78350F)),
                        ),
                        if (order.reservationExpiresAt != null) ...[
                          const SizedBox(height: 6),
                          Text(
                            _formatReservationText(order.reservationExpiresAt!),
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                              color: Color(0xFF92400E),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ],
              const SizedBox(height: 12),
              if (order.deliveryOtp != null && order.deliveryOtp!.isNotEmpty) ...[
                Card(
                  color: AppColors.primarySoft,
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            const Text(
                              'Delivery Verification OTP',
                              style: TextStyle(fontWeight: FontWeight.w800, color: AppColors.primaryDark),
                            ),
                            TextButton(
                              onPressed: _busy ? null : _regenerateOtp,
                              child: const Text('Regenerate OTP'),
                            ),
                          ],
                        ),
                        Text(
                          order.deliveryOtp!,
                          style: const TextStyle(
                            fontSize: 24,
                            letterSpacing: 6,
                            fontWeight: FontWeight.w900,
                            color: AppColors.primaryDark,
                          ),
                        ),
                        const SizedBox(height: 4),
                        const Text(
                          'Share this OTP with your delivery partner only when receiving your order.',
                          style: TextStyle(fontSize: 12, color: AppColors.textSecondary),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
              ],
              if (order.tracking != null) ...[
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text('Delivery Partner', style: TextStyle(fontWeight: FontWeight.w800)),
                        const SizedBox(height: 6),
                        Text('${order.tracking!.partnerName} (${order.tracking!.vehicleType})'),
                        Text('Phone: ${order.tracking!.partnerPhone}'),
                        if (order.tracking!.lat != null && order.tracking!.lng != null)
                          Text(
                            'Live Coordinates: ${order.tracking!.lat!.toStringAsFixed(4)}, ${order.tracking!.lng!.toStringAsFixed(4)}',
                            style: const TextStyle(fontSize: 12, color: AppColors.textSecondary),
                          ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
              ],
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('Items', style: TextStyle(fontWeight: FontWeight.w800)),
                      const SizedBox(height: 8),
                      ...order.items.map(
                        (item) => Padding(
                          padding: const EdgeInsets.symmetric(vertical: 4),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(child: Text('${item.name} x${item.quantity} (${item.unit})')),
                              Text(MoneyFormatter.formatPaise(item.lineTotalPaise)),
                            ],
                          ),
                        ),
                      ),
                      const Divider(height: 18),
                      _OrderBillRow(
                        label: 'Item Subtotal',
                        value: MoneyFormatter.formatPaise(order.pricing.subtotalPaise),
                      ),
                      if (order.pricing.discountPaise > 0) ...[
                        const SizedBox(height: 4),
                        _OrderBillRow(
                          label: 'Discount',
                          value: '- ${MoneyFormatter.formatPaise(order.pricing.discountPaise)}',
                        ),
                      ],
                      const SizedBox(height: 4),
                      _OrderBillRow(
                        label: 'Delivery Fee',
                        value: order.pricing.deliveryFeePaise == 0
                            ? 'FREE'
                            : MoneyFormatter.formatPaise(order.pricing.deliveryFeePaise),
                      ),
                      const SizedBox(height: 4),
                      _OrderBillRow(
                        label: 'Taxes & GST',
                        value: MoneyFormatter.formatPaise(order.pricing.taxPaise),
                      ),
                      const Divider(height: 18),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Text('Total Paid/Payable', style: TextStyle(fontWeight: FontWeight.w800)),
                          Text(
                            MoneyFormatter.formatPaise(order.pricing.totalAmountPaise),
                            style: const TextStyle(
                              fontWeight: FontWeight.w800,
                              color: AppColors.primaryDark,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 12),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('Status Timeline', style: TextStyle(fontWeight: FontWeight.w800)),
                      const SizedBox(height: 8),
                      ...order.statusHistory.map(
                        (h) => ListTile(
                          dense: true,
                          contentPadding: EdgeInsets.zero,
                          leading: const Icon(Icons.check_circle_outline, color: AppColors.primary, size: 18),
                          title: Text(h.status, style: const TextStyle(fontWeight: FontWeight.w700)),
                          subtitle: Text(h.note),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),
              if (order.needsPayment) ...[
                FilledButton.icon(
                  onPressed: _busy ? null : () => _completePayment(order),
                  icon: const Icon(Icons.payment),
                  label: Text(
                    _busy
                        ? 'Processing...'
                        : 'Complete Payment (${MoneyFormatter.formatPaise(order.pricing.totalAmountPaise)})',
                  ),
                ),
                const SizedBox(height: 10),
              ],
              if (order.canCustomerCancel) ...[
                OutlinedButton.icon(
                  onPressed: _busy ? null : _cancelOrder,
                  icon: const Icon(Icons.cancel_outlined, color: AppColors.error),
                  label: const Text('Cancel Order', style: TextStyle(color: AppColors.error)),
                ),
                const SizedBox(height: 10),
              ],
              FilledButton.tonalIcon(
                onPressed: _busy ? null : _reorder,
                icon: const Icon(Icons.replay),
                label: const Text('Reorder to Cart'),
              ),
            ],
          );
        },
      ),
    );
  }
}

class _OrderBillRow extends StatelessWidget {
  const _OrderBillRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(label, style: const TextStyle(color: AppColors.textSecondary, fontSize: 13)),
        Text(value, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
      ],
    );
  }
}
