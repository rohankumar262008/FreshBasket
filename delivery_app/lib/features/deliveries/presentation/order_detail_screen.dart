import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/utils/money_formatter.dart';
import '../../auth/presentation/auth_controller.dart';
import '../domain/delivery_models.dart';
import 'delivery_controllers.dart';

class OrderDetailScreen extends ConsumerStatefulWidget {
  const OrderDetailScreen({super.key, required this.orderId});

  final String orderId;

  @override
  ConsumerState<OrderDetailScreen> createState() => _OrderDetailScreenState();
}

class _OrderDetailScreenState extends ConsumerState<OrderDetailScreen> {
  final _otpController = TextEditingController();
  bool _cashConfirmed = false;
  bool _submitting = false;

  @override
  void dispose() {
    _otpController.dispose();
    super.dispose();
  }

  Future<void> _callCustomer(String phone) async {
    final uri = Uri(scheme: 'tel', path: phone);
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri);
    }
  }

  Future<void> _openMaps(DeliveryAddress address) async {
    final query = (address.lat != null && address.lng != null)
        ? '${address.lat},${address.lng}'
        : Uri.encodeComponent(address.formatted);
    final uri = Uri.parse(
      'https://www.google.com/maps/dir/?api=1&destination=$query',
    );
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  Future<void> _advanceStatus(
    DeliveryOrderModel order,
    String nextStatus,
  ) async {
    if (nextStatus == 'DELIVERED') {
      if (_otpController.text.trim().length != 6) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Enter the 6-digit delivery OTP from the customer'),
          ),
        );
        return;
      }
      if (order.codAmountToCollectPaise > 0 && !_cashConfirmed) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Confirm COD cash collection before completing'),
          ),
        );
        return;
      }
    }

    setState(() => _submitting = true);
    try {
      await ref.read(deliveryRepositoryProvider).updateStatus(
            orderId: order.id,
            status: nextStatus,
            deliveryOtp:
                nextStatus == 'DELIVERED' ? _otpController.text.trim() : null,
            cashCollectedConfirmed:
                nextStatus == 'DELIVERED' && order.codAmountToCollectPaise > 0
                    ? _cashConfirmed
                    : false,
          );
      ref.invalidate(orderDetailProvider(widget.orderId));
      ref.invalidate(activeOrdersProvider);
      ref.invalidate(historyOrdersProvider);
      ref.invalidate(earningsSummaryProvider);
      await ref.read(authControllerProvider.notifier).restoreSession();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Order marked ${nextStatus.replaceAll('_', ' ')}')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final detailAsync = ref.watch(orderDetailProvider(widget.orderId));

    return Scaffold(
      appBar: AppBar(title: const Text('Delivery Details')),
      body: detailAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (err, _) => Center(child: Text(err.toString())),
        data: (order) => ListView(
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
                          style: const TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        Text(
                          order.status.replaceAll('_', ' '),
                          style: const TextStyle(
                            color: AppColors.primaryDark,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Text(
                      order.address.recipientName,
                      style: const TextStyle(
                        fontWeight: FontWeight.w600,
                        fontSize: 15,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      order.address.formatted,
                      style: const TextStyle(color: AppColors.textSecondary),
                    ),
                    if (order.deliveryInstructions.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Text(
                        'Note: ${order.deliveryInstructions}',
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontStyle: FontStyle.italic,
                        ),
                      ),
                    ],
                    const SizedBox(height: 14),
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: () => _callCustomer(order.address.phone),
                            icon: const Icon(Icons.call_outlined),
                            label: const Text('Call Customer'),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: () => _openMaps(order.address),
                            icon: const Icon(Icons.navigation_outlined),
                            label: const Text('Navigate'),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),
            if (order.codAmountToCollectPaise > 0)
              Card(
                color: AppColors.warning.withValues(alpha: 0.1),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(
                    children: [
                      const Icon(Icons.payments_outlined,
                          color: AppColors.warning),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          'Collect COD Cash: ${formatPaise(order.codAmountToCollectPaise)}',
                          style: const TextStyle(
                            fontWeight: FontWeight.bold,
                            fontSize: 15,
                          ),
                        ),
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
                    const Text(
                      'Order Items',
                      style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                    ),
                    const SizedBox(height: 10),
                    ...order.items.map(
                      (item) => Padding(
                        padding: const EdgeInsets.symmetric(vertical: 4),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Text('${item.quantity}x ${item.name}'),
                            ),
                            Text(formatPaise(item.lineTotalPaise)),
                          ],
                        ),
                      ),
                    ),
                    const Divider(height: 20),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text('Your Delivery Payout'),
                        Text(
                          formatPaise(order.deliveryFeePayoutPaise),
                          style: const TextStyle(
                            fontWeight: FontWeight.bold,
                            color: AppColors.primaryDark,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            if (order.status == 'ASSIGNED' &&
                order.assignmentStatus == 'ACCEPTED')
              FilledButton(
                onPressed: _submitting
                    ? null
                    : () => _advanceStatus(order, 'PICKED_UP'),
                child: const Text('Mark Picked Up'),
              )
            else if (order.status == 'PICKED_UP')
              FilledButton(
                onPressed: _submitting
                    ? null
                    : () => _advanceStatus(order, 'OUT_FOR_DELIVERY'),
                child: const Text('Start Delivery (Out for Delivery)'),
              )
            else if (order.status == 'OUT_FOR_DELIVERY')
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Text(
                        'Complete Delivery Verification',
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 15,
                        ),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _otpController,
                        keyboardType: TextInputType.number,
                        maxLength: 6,
                        decoration: const InputDecoration(
                          labelText: 'Customer 6-digit Delivery OTP',
                          counterText: '',
                        ),
                      ),
                      if (order.codAmountToCollectPaise > 0) ...[
                        const SizedBox(height: 8),
                        CheckboxListTile(
                          value: _cashConfirmed,
                          contentPadding: EdgeInsets.zero,
                          title: Text(
                            'Confirmed cash collected (${formatPaise(order.codAmountToCollectPaise)})',
                          ),
                          onChanged: (v) =>
                              setState(() => _cashConfirmed = v == true),
                        ),
                      ],
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed: _submitting
                            ? null
                            : () => _advanceStatus(order, 'DELIVERED'),
                        child: const Text('Verify OTP & Mark Delivered'),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
