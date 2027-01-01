import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:razorpay_flutter/razorpay_flutter.dart';

import '../../../core/config/app_config.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../domain/order_models.dart';
import 'order_repository.dart';

enum RazorpayCheckoutStatus {
  verified,
  failed,
  dismissed,
  unconfigured,
}

class RazorpayCheckoutOutcome {
  const RazorpayCheckoutOutcome({
    required this.status,
    required this.message,
    this.order,
  });

  final RazorpayCheckoutStatus status;
  final String message;
  final OrderModel? order;

  bool get isVerified => status == RazorpayCheckoutStatus.verified;
}

class RazorpayGatewaySuccess {
  const RazorpayGatewaySuccess({
    required this.paymentId,
    required this.orderId,
    required this.signature,
  });

  final String paymentId;
  final String orderId;
  final String signature;
}

class RazorpayGatewayError {
  const RazorpayGatewayError({
    required this.code,
    required this.message,
  });

  final int code;
  final String message;

  bool get isCancelledByUser => code == Razorpay.PAYMENT_CANCELLED;
}

abstract class RazorpayGatewayClient {
  Future<({RazorpayGatewaySuccess? success, RazorpayGatewayError? error})> openCheckout(
    Map<String, Object?> options,
  );
}

class DefaultRazorpayGatewayClient implements RazorpayGatewayClient {
  @override
  Future<({RazorpayGatewaySuccess? success, RazorpayGatewayError? error})> openCheckout(
    Map<String, Object?> options,
  ) {
    final razorpay = Razorpay();
    final completer =
        Completer<({RazorpayGatewaySuccess? success, RazorpayGatewayError? error})>();

    void finish(({RazorpayGatewaySuccess? success, RazorpayGatewayError? error}) result) {
      if (!completer.isCompleted) {
        completer.complete(result);
      }
      razorpay.clear();
    }

    razorpay.on(Razorpay.EVENT_PAYMENT_SUCCESS, (dynamic response) {
      final res = response as PaymentSuccessResponse;
      finish((
        success: RazorpayGatewaySuccess(
          paymentId: (res.paymentId ?? '').trim(),
          orderId: (res.orderId ?? '').trim(),
          signature: (res.signature ?? '').trim(),
        ),
        error: null,
      ));
    });

    razorpay.on(Razorpay.EVENT_PAYMENT_ERROR, (dynamic response) {
      final res = response as PaymentFailureResponse;
      finish((
        success: null,
        error: RazorpayGatewayError(
          code: res.code ?? Razorpay.UNKNOWN_ERROR,
          message: (res.message ?? 'Payment was not completed').trim(),
        ),
      ));
    });

    razorpay.on(Razorpay.EVENT_EXTERNAL_WALLET, (dynamic _) {
      // External wallet flow still resolves via success/error events.
    });

    try {
      razorpay.open(options);
    } catch (err) {
      finish((
        success: null,
        error: RazorpayGatewayError(
          code: Razorpay.UNKNOWN_ERROR,
          message: err.toString(),
        ),
      ));
    }

    return completer.future;
  }
}

final razorpayGatewayClientProvider = Provider<RazorpayGatewayClient>((ref) {
  return DefaultRazorpayGatewayClient();
});

final razorpayPaymentServiceProvider = Provider<RazorpayPaymentService>((ref) {
  return RazorpayPaymentService(
    orderRepository: ref.watch(orderRepositoryProvider),
    gatewayClient: ref.watch(razorpayGatewayClientProvider),
    appConfig: ref.watch(appConfigProvider),
  );
});

class RazorpayPaymentService {
  RazorpayPaymentService({
    required OrderRepository orderRepository,
    required RazorpayGatewayClient gatewayClient,
    required AppConfig appConfig,
  })  : _orderRepository = orderRepository,
        _gatewayClient = gatewayClient,
        _appConfig = appConfig;

  final OrderRepository _orderRepository;
  final RazorpayGatewayClient _gatewayClient;
  final AppConfig _appConfig;

  bool _checkoutInFlight = false;
  final Set<String> _verifyingKeys = <String>{};

  Future<RazorpayCheckoutOutcome> payForOrder({
    required OrderModel order,
    GatewayPaymentInfo? initialGatewayInfo,
    String? customerName,
    String? customerPhone,
    String? customerEmail,
  }) async {
    if (_checkoutInFlight) {
      return const RazorpayCheckoutOutcome(
        status: RazorpayCheckoutStatus.failed,
        message: 'A payment is already in progress. Please wait.',
      );
    }

    _checkoutInFlight = true;
    try {
      GatewayPaymentInfo gatewayInfo;
      if (initialGatewayInfo != null &&
          initialGatewayInfo.gatewayOrderId != null &&
          initialGatewayInfo.gatewayOrderId!.isNotEmpty) {
        gatewayInfo = initialGatewayInfo;
      } else {
        try {
          gatewayInfo = await _orderRepository.createRazorpayOrder(order.id);
        } on ApiException catch (e) {
          if (e.code == 'PAYMENT_GATEWAY_UNCONFIGURED' || e.statusCode == 500) {
            return const RazorpayCheckoutOutcome(
              status: RazorpayCheckoutStatus.unconfigured,
              message:
                  'Online payments are temporarily unavailable on the server. You can retry shortly or pay with Cash on Delivery.',
            );
          }
          return RazorpayCheckoutOutcome(
            status: RazorpayCheckoutStatus.failed,
            message: e.message,
          );
        } catch (_) {
          return const RazorpayCheckoutOutcome(
            status: RazorpayCheckoutStatus.failed,
            message: 'Unable to reach payment server. Check your connection and try again.',
          );
        }
      }

      final keyId = (gatewayInfo.razorpayKeyId ?? '').trim().isNotEmpty
          ? gatewayInfo.razorpayKeyId!.trim()
          : _appConfig.razorpayKeyId.trim();
      final rzpOrderId = (gatewayInfo.gatewayOrderId ?? '').trim();

      if (keyId.isEmpty || rzpOrderId.isEmpty) {
        return const RazorpayCheckoutOutcome(
          status: RazorpayCheckoutStatus.unconfigured,
          message:
              'Online payments are currently unavailable. Please retry later or place a Cash on Delivery order.',
        );
      }

      final prefill = <String, Object?>{
        if (customerName != null && customerName.trim().isNotEmpty) 'name': customerName.trim(),
        if (customerPhone != null && customerPhone.trim().isNotEmpty)
          'contact': customerPhone.trim(),
        if (customerEmail != null && customerEmail.trim().isNotEmpty)
          'email': customerEmail.trim(),
      };

      final options = <String, Object?>{
        'key': keyId,
        'amount': gatewayInfo.amountPaise,
        'currency': gatewayInfo.currency,
        'name': 'FreshBasket',
        'description': 'Order ${order.orderNumber}',
        'order_id': rzpOrderId,
        if (prefill.isNotEmpty) 'prefill': prefill,
        'theme': {'color': '#16A34A'},
      };

      final gatewayResult = await _gatewayClient.openCheckout(options);

      if (gatewayResult.success != null) {
        final success = gatewayResult.success!;
        final effectiveOrderId = success.orderId.isNotEmpty ? success.orderId : rzpOrderId;
        final verificationKey = '${order.id}:$effectiveOrderId:${success.paymentId}';
        if (_verifyingKeys.contains(verificationKey)) {
          return const RazorpayCheckoutOutcome(
            status: RazorpayCheckoutStatus.failed,
            message: 'Payment verification is already in progress.',
          );
        }
        _verifyingKeys.add(verificationKey);
        try {
          final verifiedOrder = await _orderRepository.verifyRazorpayPayment(
            orderId: order.id,
            razorpayOrderId: effectiveOrderId,
            razorpayPaymentId: success.paymentId,
            razorpaySignature: success.signature,
          );
          return RazorpayCheckoutOutcome(
            status: RazorpayCheckoutStatus.verified,
            message: 'Payment confirmed! Your order is placed.',
            order: verifiedOrder,
          );
        } on ApiException catch (e) {
          return RazorpayCheckoutOutcome(
            status: RazorpayCheckoutStatus.failed,
            message:
                'Payment could not be verified (${e.message}). If money was debited, it will be reconciled automatically.',
          );
        } catch (_) {
          return const RazorpayCheckoutOutcome(
            status: RazorpayCheckoutStatus.failed,
            message:
                'Unable to verify payment due to a network issue. Please tap Complete Payment to check status.',
          );
        } finally {
          _verifyingKeys.remove(verificationKey);
        }
      }

      final error = gatewayResult.error;
      if (error != null && error.isCancelledByUser) {
        await _recordFailureBestEffort(
          orderId: order.id,
          razorpayOrderId: rzpOrderId,
          reason: 'Payment dismissed by customer',
        );
        return const RazorpayCheckoutOutcome(
          status: RazorpayCheckoutStatus.dismissed,
          message: 'Payment was cancelled. You can complete payment from Order Details before expiry.',
        );
      }

      final reason = (error?.message.isNotEmpty ?? false) ? error!.message : 'Payment failed';
      await _recordFailureBestEffort(
        orderId: order.id,
        razorpayOrderId: rzpOrderId,
        reason: reason,
      );
      return RazorpayCheckoutOutcome(
        status: RazorpayCheckoutStatus.failed,
        message: 'Payment failed: $reason. You can retry from Order Details.',
      );
    } finally {
      _checkoutInFlight = false;
    }
  }

  Future<void> _recordFailureBestEffort({
    required String orderId,
    required String razorpayOrderId,
    required String reason,
  }) async {
    try {
      await _orderRepository.failRazorpayPayment(
        orderId: orderId,
        razorpayOrderId: razorpayOrderId,
        reason: reason,
        abandonCheckout: false,
      );
    } catch (_) {
      // Best-effort failure logging; reservation remains intact for retry until expiry.
    }
  }
}
