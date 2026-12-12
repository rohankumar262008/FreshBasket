import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:freshbasket_delivery/core/config/app_config.dart';
import 'package:freshbasket_delivery/core/router/app_router.dart';
import 'package:freshbasket_delivery/core/utils/money_formatter.dart';
import 'package:freshbasket_delivery/features/auth/domain/delivery_partner.dart';
import 'package:freshbasket_delivery/features/auth/presentation/auth_controller.dart';
import 'package:freshbasket_delivery/features/auth/presentation/login_screen.dart';
import 'package:freshbasket_delivery/features/deliveries/data/location_tracking_service.dart';
import 'package:freshbasket_delivery/features/deliveries/domain/delivery_models.dart';
import 'package:freshbasket_delivery/features/notifications/domain/notification_model.dart';

void main() {
  test('formatPaise formats delivery payouts and COD amounts cleanly', () {
    expect(formatPaise(4000), '\u20B940.00');
    expect(formatPaise(24050), '\u20B9240.50');
  });

  test('DeliveryOrderModel parses pending acceptance and COD amount', () {
    final order = DeliveryOrderModel.fromJson({
      'id': 'ord1',
      'orderNumber': 'FB-20261209-ABC123',
      'status': 'ASSIGNED',
      'assignmentStatus': 'PENDING_ACCEPTANCE',
      'paymentMethod': 'COD',
      'paymentStatus': 'PENDING',
      'codAmountToCollectPaise': 14000,
      'deliveryFeePayoutPaise': 4000,
      'pricing': {'totalAmountPaise': 14000},
      'shippingAddress': {
        'recipientName': 'Customer One',
        'phone': '+919876500001',
        'line1': '123 Fresh Street',
        'city': 'Bengaluru',
        'state': 'Karnataka',
        'postalCode': '560001',
      },
      'items': [
        {
          'nameSnapshot': 'Organic Tomatoes',
          'quantity': 2,
          'unitSnapshot': '1 kg',
          'lineTotalPaise': 10000,
        },
      ],
    });

    expect(order.isPendingAcceptance, isTrue);
    expect(order.codAmountToCollectPaise, 14000);
    expect(order.deliveryFeePayoutPaise, 4000);
    expect(order.items.length, 1);
  });

  test('DeliveryPartnerModel parses earnings, payout, and COD ledger fields', () {
    final partner = DeliveryPartnerModel.fromJson({
      'id': 'p1',
      'name': 'Partner One',
      'phone': '+919900110001',
      'vehicleType': 'BIKE',
      'isAvailable': true,
      'isVerified': true,
      'maxActiveDeliveries': 3,
      'activeDeliveriesCount': 1,
      'earningsTotalPaise': 12000,
      'pendingPayoutPaise': 4000,
      'paidOutTotalPaise': 8000,
      'codPendingDepositPaise': 24000,
    });

    expect(partner.activeDeliveriesCount, 1);
    expect(partner.pendingPayoutPaise, 4000);
    expect(partner.codPendingDepositPaise, 24000);
  });

  testWidgets('LoginScreen renders FreshBasket Delivery sign-in form', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authControllerProvider.overrideWith(_FakeAuthController.new),
        ],
        child: const MaterialApp(home: LoginScreen()),
      ),
    );

    expect(find.text('FreshBasket Delivery'), findsOneWidget);
    expect(find.text('Sign In'), findsOneWidget);
  });

  test('LocationTrackingService only collects when online or active deliveries > 0', () {
    expect(
      LocationTrackingService.shouldCollect(isAvailable: false, activeDeliveriesCount: 0),
      isFalse,
    );
    expect(
      LocationTrackingService.shouldCollect(isAvailable: true, activeDeliveriesCount: 0),
      isTrue,
    );
    expect(
      LocationTrackingService.shouldCollect(isAvailable: false, activeDeliveriesCount: 1),
      isTrue,
    );

    final notif = DeliveryNotificationItem.fromJson({
      'id': 'dn1',
      'title': 'New Assignment',
      'body': 'Order FB-101 assigned',
      'type': 'DELIVERY_ASSIGNMENT',
      'isRead': false,
    });
    expect(notif.isRead, isFalse);
    expect(notif.title, 'New Assignment');
  });

  test('AppConfig.validateApiBaseUrl enforces HTTPS and rejects localhost in prod', () {
    expect(
      () => AppConfig.validateApiBaseUrl(
        rawUrl: 'http://10.0.2.2:5000/api/v1',
        environment: 'prod',
      ),
      throwsStateError,
    );
    expect(
      () => AppConfig.validateApiBaseUrl(
        rawUrl: 'https://127.0.0.1:5000/api/v1',
        environment: 'prod',
      ),
      throwsStateError,
    );
    expect(
      AppConfig.validateApiBaseUrl(
        rawUrl: 'https://staging-api.freshbasket.example/api/v1',
        environment: 'prod',
      ),
      'https://staging-api.freshbasket.example/api/v1',
    );
  });

  test('delivery routerProvider stays stable when isLoading or error changes', () {
    final container = ProviderContainer(
      overrides: [
        authControllerProvider.overrideWith(_FakeAuthController.new),
      ],
    );
    addTearDown(container.dispose);

    final r1 = container.read(routerProvider);
    final notifier = container.read(authControllerProvider.notifier) as _FakeAuthController;
    notifier.setRawState(const AuthState(isInitialized: true, isLoading: true));
    final r2 = container.read(routerProvider);
    expect(identical(r1, r2), isTrue);

    notifier.setRawState(const AuthState(isInitialized: true, error: 'Bad credentials'));
    final r3 = container.read(routerProvider);
    expect(identical(r1, r3), isTrue);
  });
}

class _FakeAuthController extends AuthController {
  @override
  AuthState build() => const AuthState(isInitialized: true);

  void setRawState(AuthState next) {
    state = next;
  }
}
