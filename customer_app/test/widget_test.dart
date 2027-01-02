import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:razorpay_flutter/razorpay_flutter.dart';
import 'package:freshbasket_customer/app.dart';
import 'package:freshbasket_customer/core/config/app_config.dart';
import 'package:freshbasket_customer/core/network/api_exception.dart';
import 'package:freshbasket_customer/core/providers/core_providers.dart';
import 'package:freshbasket_customer/core/router/app_router.dart';
import 'package:freshbasket_customer/core/utils/money_formatter.dart';
import 'package:freshbasket_customer/features/auth/domain/auth_models.dart';
import 'package:freshbasket_customer/features/auth/presentation/auth_controller.dart';
import 'package:freshbasket_customer/features/profile/data/profile_repository.dart';
import 'package:freshbasket_customer/features/profile/presentation/addresses_screen.dart';
import 'package:freshbasket_customer/features/profile/presentation/profile_controller.dart';
import 'package:freshbasket_customer/features/profile/presentation/profile_screen.dart';
import 'package:freshbasket_customer/features/cart/domain/cart_models.dart';
import 'package:freshbasket_customer/features/cart/presentation/cart_controller.dart';
import 'package:freshbasket_customer/features/catalog/domain/catalog_models.dart';
import 'package:freshbasket_customer/features/catalog/presentation/catalog_controller.dart';
import 'package:freshbasket_customer/features/catalog/presentation/catalog_screen.dart';
import 'package:freshbasket_customer/features/orders/data/order_repository.dart';
import 'package:freshbasket_customer/features/orders/data/razorpay_payment_service.dart';
import 'package:freshbasket_customer/features/orders/domain/order_models.dart';
import 'package:freshbasket_customer/features/orders/presentation/checkout_screen.dart';
import 'package:freshbasket_customer/features/orders/presentation/order_detail_screen.dart';
import 'package:freshbasket_customer/features/orders/presentation/orders_controller.dart';
import 'package:freshbasket_customer/features/profile/domain/address_model.dart';
import 'package:freshbasket_customer/shared/widgets/app_states.dart';
import 'package:freshbasket_customer/shared/widgets/product_card.dart';

class _TestAuthController extends AuthController {
  @override
  AuthState build() => const AuthState.unauthenticated();
}

class _TestCatalogController extends CatalogController {
  @override
  CatalogState build() => const CatalogState(isLoading: false);
}

void main() {
  test('MoneyFormatter formats integer paise accurately', () {
    expect(MoneyFormatter.formatPaise(0), '\u20B90');
    expect(MoneyFormatter.formatPaise(12000), '\u20B9120');
    expect(MoneyFormatter.formatPaise(1999), '\u20B919.99');
    expect(MoneyFormatter.formatPaise(505), '\u20B95.05');
  });

  test('AppConfig defaults cleanly without hardcoded secrets', () {
    final config = AppConfig.fromEnvironment();
    expect(config.apiBaseUrl, isNotEmpty);
    expect(config.hasGoogleMapsKey, isFalse);
    expect(config.hasRazorpayKey, isFalse);
  });

  test('ProductItem and CustomerAddress parse backend JSON cleanly', () {
    final product = ProductItem.fromJson({
      'id': 'p1',
      'name': 'Alphonso Mangoes',
      'slug': 'alphonso-mangoes',
      'description': 'Sweet mangoes',
      'sku': 'FRT-MNG-01',
      'categoryId': 'c1',
      'images': [
        {'url': 'https://example.com/mango.jpg', 'alt': 'Mango'}
      ],
      'unitType': 'kg',
      'unitValue': 1,
      'sellingPricePaise': 12000,
      'mrpPaise': 15000,
      'discountPaise': 3000,
      'discountPercent': 20,
      'availableStock': 15,
      'inStock': true,
      'isAvailable': true,
      'isFeatured': true,
    });

    expect(product.unitLabel, '1 kg');
    expect(product.discountPercent, 20);
    expect(product.inStock, isTrue);

    final manualAddr = CustomerAddress.fromJson({
      'id': 'a1',
      'label': 'Home',
      'recipientName': 'Rohan',
      'phone': '+919876543210',
      'line1': '12 MG Road',
      'city': 'Bengaluru',
      'state': 'Karnataka',
      'postalCode': '560001',
      'location': null,
      'isDefault': true,
    });
    expect(manualAddr.location, isNull);
    expect(manualAddr.shortSummary, '12 MG Road, Bengaluru - 560001');
  });

  testWidgets('ProductCard displays discount badge, price, and Out of Stock state', (tester) async {
    const inStockProduct = ProductItem(
      id: 'p1',
      name: 'Fresh Spinach',
      slug: 'fresh-spinach',
      description: '',
      sku: 'VEG-1',
      categoryId: 'c1',
      images: [],
      unitType: 'gram',
      unitValue: 250,
      sellingPricePaise: 3500,
      mrpPaise: 4000,
      discountPaise: 500,
      discountPercent: 13,
      availableStock: 10,
      inStock: true,
      isAvailable: true,
      isFeatured: false,
      isPopular: false,
      isBestSeller: false,
      isRecommended: false,
    );

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SizedBox(
            height: 250,
            width: 170,
            child: ProductCard(product: inStockProduct, onTap: () {}),
          ),
        ),
      ),
    );

    expect(find.text('Fresh Spinach'), findsOneWidget);
    expect(find.text('250 gram'), findsOneWidget);
    expect(find.text('\u20B935'), findsOneWidget);
    expect(find.text('13% OFF'), findsOneWidget);
  });

  testWidgets('AppErrorView invokes retry callback', (tester) async {
    var retried = false;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: AppErrorView(
            message: 'Network timeout',
            onRetry: () => retried = true,
          ),
        ),
      ),
    );

    expect(find.text('Network timeout'), findsOneWidget);
    await tester.tap(find.text('Try Again'));
    expect(retried, isTrue);
  });

  testWidgets('FreshBasketApp renders Home feed and bottom navigation cleanly', (tester) async {
    const fakeFeed = HomeFeedData(
      categories: [
        CategoryItem(
          id: 'c1',
          name: 'Fruits',
          slug: 'fruits',
          description: '',
          imageUrl: '',
          displayOrder: 1,
        ),
      ],
      featuredProducts: [],
      popularProducts: [],
      latestProducts: [
        ProductItem(
          id: 'p1',
          name: 'Organic Apples',
          slug: 'organic-apples',
          description: '',
          sku: 'FRT-APL-01',
          categoryId: 'c1',
          images: [],
          unitType: 'kg',
          unitValue: 1,
          sellingPricePaise: 18000,
          mrpPaise: 20000,
          discountPaise: 2000,
          discountPercent: 10,
          availableStock: 12,
          inStock: true,
          isAvailable: true,
          isFeatured: true,
          isPopular: false,
          isBestSeller: false,
          isRecommended: false,
        ),
      ],
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authControllerProvider.overrideWith(_TestAuthController.new),
          catalogControllerProvider.overrideWith(_TestCatalogController.new),
          homeFeedProvider.overrideWith((ref) async => fakeFeed),
          categoriesProvider.overrideWith((ref) async => fakeFeed.categories),
        ],
        child: const FreshBasketApp(),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('FreshBasket'), findsOneWidget);
    expect(find.text('Fruits'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Organic Apples'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Organic Apples'), findsOneWidget);
    expect(find.text('Home'), findsOneWidget);
    expect(find.text('Catalog'), findsOneWidget);
    expect(find.text('Cart'), findsOneWidget);
    expect(find.text('Orders'), findsOneWidget);
    expect(find.text('Account'), findsOneWidget);
  });

  test('CartModel and OrderModel parse backend pricing and cancellation rules cleanly', () {
    final cart = CartModel.fromJson({
      'items': [
        {
          'productId': 'p1',
          'name': 'Basmati Rice',
          'slug': 'basmati-rice',
          'sku': 'RCE-1',
          'unitType': 'kg',
          'unitValue': 5,
          'unitPricePaise': 50000,
          'gstRateBps': 500,
          'quantity': 2,
          'availableStock': 10,
          'inStock': true,
          'lineTotalPaise': 100000,
          'taxPaise': 5000,
        }
      ],
      'couponCode': 'SAVE10',
      'pricing': {
        'subtotalPaise': 100000,
        'discountPaise': 10000,
        'discountedSubtotalPaise': 90000,
        'deliveryFeePaise': 0,
        'deliveryTaxPaise': 0,
        'itemTaxPaise': 4500,
        'taxPaise': 4500,
        'totalAmountPaise': 94500,
      }
    });
    expect(cart.totalQuantity, 2);
    expect(cart.pricing.totalAmountPaise, 94500);

    final placedOrder = OrderModel.fromJson({
      'id': 'o1',
      'orderNumber': 'FB-20261209-1234',
      'items': [],
      'pricing': {'totalAmountPaise': 94500},
      'paymentMethod': 'RAZORPAY',
      'paymentStatus': 'PENDING',
      'status': 'AWAITING_PAYMENT',
      'inventoryState': 'RESERVED',
    });
    expect(placedOrder.canCustomerCancel, isTrue);
    expect(placedOrder.needsPayment, isTrue);

    final packedOrder = OrderModel.fromJson({
      'id': 'o2',
      'orderNumber': 'FB-20261209-5678',
      'items': [],
      'pricing': {'totalAmountPaise': 94500},
      'paymentMethod': 'COD',
      'paymentStatus': 'PENDING',
      'status': 'PACKED',
      'inventoryState': 'DEDUCTED',
    });
    expect(packedOrder.canCustomerCancel, isFalse);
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
        rawUrl: 'https://localhost:5000/api/v1',
        environment: 'prod',
      ),
      throwsStateError,
    );
    expect(
      AppConfig.validateApiBaseUrl(
        rawUrl: 'https://staging-api.freshbasket.example/api/v1/',
        environment: 'prod',
      ),
      'https://staging-api.freshbasket.example/api/v1',
    );
  });

  test('appRouterProvider stays stable when AuthState isBusy or error changes', () {
    final container = ProviderContainer(
      overrides: [
        authControllerProvider.overrideWith(_TestAuthController.new),
      ],
    );
    addTearDown(container.dispose);

    final routerBefore = container.read(appRouterProvider);
    final notifier = container.read(authControllerProvider.notifier) as _TestAuthController;

    notifier.emitState(const AuthState.unauthenticated().copyWith(isBusy: true));
    final routerDuringBusy = container.read(appRouterProvider);
    expect(identical(routerBefore, routerDuringBusy), isTrue);

    notifier.emitState(const AuthState.unauthenticated(errorMessage: 'Some error'));
    final routerAfterError = container.read(appRouterProvider);
    expect(identical(routerBefore, routerAfterError), isTrue);
  });

  testWidgets('Home header shows FreshBasket and Send OTP keeps LoginScreen mounted for OTP entry',
      (tester) async {
    const fakeFeed = HomeFeedData(
      categories: [],
      featuredProducts: [],
      popularProducts: [],
      latestProducts: [],
    );
    final otpCompleter = Completer<OtpRequestResult>();

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authControllerProvider.overrideWith(() => _OtpFlowTestAuthController(otpCompleter)),
          catalogControllerProvider.overrideWith(_TestCatalogController.new),
          homeFeedProvider.overrideWith((ref) async => fakeFeed),
        ],
        child: const FreshBasketApp(),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('FreshBasket'), findsOneWidget);
    expect(find.text('FreshBasket Delivery'), findsNothing);

    // Navigate to LoginScreen via header tap
    await tester.tap(find.text('Tap to sign in & set delivery address'));
    await tester.pumpAndSettle();

    expect(find.text('Send OTP'), findsOneWidget);

    // Enter a synthetic 10-digit input and tap Send OTP
    await tester.enterText(find.byType(TextFormField).first, '9000000001');
    await tester.tap(find.text('Send OTP'));
    await tester.pump();

    // While isBusy == true, LoginScreen must remain mounted (not reset to Home)
    expect(find.text('Welcome to FreshBasket'), findsOneWidget);

    // Complete OTP request -> OTP entry UI is displayed on LoginScreen
    otpCompleter.complete(
      const OtpRequestResult(
        phone: '+919000000001',
        expiresInSeconds: 300,
        resendAfterSeconds: 60,
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Verify & Continue'), findsOneWidget);
    expect(find.text('6-Digit OTP'), findsOneWidget);

    // Protected route redirects to /login when unauthenticated, then back after auth change
    final router = ProviderScope.containerOf(
      tester.element(find.byType(FreshBasketApp)),
    ).read(appRouterProvider);
    router.go('/addresses');
    await tester.pumpAndSettle();
    expect(find.text('Welcome to FreshBasket'), findsOneWidget);
  });

  testWidgets('AddressesScreen opens, uses current location, edits fields, saves, and handles mid-flight close safely',
      (tester) async {
    final fakeRepo = _FakeProfileRepository();
    var fetcherCalls = 0;

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          profileRepositoryProvider.overrideWithValue(fakeRepo),
          addressesProvider.overrideWith((ref) async => const []),
          currentLocationFetcherProvider.overrideWithValue(() async {
            fetcherCalls += 1;
            if (fetcherCalls == 1) {
              return (lat: 12.971600, lng: 77.594600);
            }
            throw const LocationFetchException('Location permission denied; enter address manually.');
          }),
        ],
        child: const MaterialApp(home: AddressesScreen()),
      ),
    );
    await tester.pumpAndSettle();

    // Open Add Address sheet and close it without saving -> no disposed controller / GlobalKey errors
    await tester.tap(find.text('Add Address').first);
    await tester.pumpAndSettle();
    expect(find.text('Use Current Location (Optional)'), findsOneWidget);
    Navigator.of(tester.element(find.byType(AddAddressFormSheet))).pop();
    await tester.pumpAndSettle();

    // Reopen sheet, tap Use Current Location, edit fields, and save
    await tester.tap(find.text('Add Address').first);
    await tester.pumpAndSettle();

    await tester.ensureVisible(find.text('Use Current Location (Optional)'));
    await tester.tap(find.text('Use Current Location (Optional)'));
    await tester.pumpAndSettle();
    expect(find.text('12.971600'), findsOneWidget);
    expect(find.text('77.594600'), findsOneWidget);

    await tester.enterText(find.widgetWithText(TextFormField, 'Recipient Name'), 'Test User');
    await tester.enterText(find.widgetWithText(TextFormField, 'Phone Number'), '9000000001');
    await tester.enterText(
      find.widgetWithText(TextFormField, 'House / Flat / Street (Line 1)'),
      '101 Main St',
    );
    await tester.enterText(find.widgetWithText(TextFormField, 'City'), 'Bengaluru');
    await tester.enterText(find.widgetWithText(TextFormField, 'State'), 'Karnataka');
    await tester.enterText(find.widgetWithText(TextFormField, 'Postal Code'), '560001');

    await tester.ensureVisible(find.text('Save Address'));
    await tester.tap(find.text('Save Address'));
    await tester.pumpAndSettle();

    expect(fakeRepo.savedCount, 1);
    expect(fakeRepo.lastSavedLocation?.lat, 12.9716);

    // Reopen and verify permission-denied graceful fallback + safe disposal
    await tester.tap(find.text('Add Address').first);
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Use Current Location (Optional)'));
    await tester.tap(find.text('Use Current Location (Optional)'));
    await tester.pumpAndSettle();
    expect(find.text('Location permission denied; enter address manually.'), findsOneWidget);
  });

  testWidgets('Reverse geocoding populates readable address fields, allows editing, and handles incomplete/error fallbacks',
      (tester) async {
    var mode = 'complete';
    final fakeRepo = _FakeProfileRepository(
      onReverseGeocode: (lat, lng) async {
        if (mode == 'complete') {
          return ReverseGeocodeResult(
            formattedAddress: '12, Indiranagar 100 Feet Rd, Bengaluru',
            line1: '12, Indiranagar 100 Feet Rd',
            line2: 'HAL 2nd Stage',
            landmark: 'Metro Station',
            city: 'Bengaluru',
            state: 'Karnataka',
            postalCode: '560038',
            lat: lat,
            lng: lng,
            attribution: '© OpenStreetMap contributors',
          );
        }
        if (mode == 'rate_limit') {
          throw const ApiException(
            message: 'Geocoding rate limit reached',
            statusCode: 429,
            code: 'GEOCODING_RATE_LIMITED',
          );
        }
        if (mode == 'incomplete') {
          return ReverseGeocodeResult(
            line1: '',
            line2: 'HAL 2nd Stage',
            city: 'Bengaluru',
            state: '',
            postalCode: '',
            lat: lat,
            lng: lng,
          );
        }
        throw const ApiException(
          message: 'Maps geocoding is not configured on this server',
          statusCode: 503,
          code: 'MAPS_NOT_CONFIGURED',
        );
      },
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          profileRepositoryProvider.overrideWithValue(fakeRepo),
          addressesProvider.overrideWith((ref) async => const []),
          currentLocationFetcherProvider.overrideWithValue(
            () async => (lat: 12.978400, lng: 77.640800),
          ),
        ],
        child: const MaterialApp(home: AddressesScreen()),
      ),
    );
    await tester.pumpAndSettle();

    // 1. Complete reverse geocode populates all fields & allows user edit before save
    await tester.tap(find.text('Add Address').first);
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Use Current Location (Optional)'));
    await tester.tap(find.text('Use Current Location (Optional)'));
    await tester.pumpAndSettle();

    expect(find.text('12, Indiranagar 100 Feet Rd'), findsOneWidget);
    expect(find.text('HAL 2nd Stage'), findsOneWidget);
    expect(find.text('Metro Station'), findsOneWidget);
    expect(find.text('Bengaluru'), findsOneWidget);
    expect(find.text('Karnataka'), findsOneWidget);
    expect(find.text('560038'), findsOneWidget);
    expect(find.text('12.978400'), findsOneWidget);
    expect(find.text('77.640800'), findsOneWidget);
    expect(find.text('© OpenStreetMap contributors'), findsOneWidget);

    await tester.enterText(find.widgetWithText(TextFormField, 'Recipient Name'), 'Asha');
    await tester.enterText(find.widgetWithText(TextFormField, 'Phone Number'), '9876543210');
    await tester.enterText(
      find.widgetWithText(TextFormField, 'House / Flat / Street (Line 1)'),
      'Flat 4B, 12 Indiranagar',
    );
    await tester.ensureVisible(find.text('Save Address'));
    await tester.tap(find.text('Save Address'));
    await tester.pumpAndSettle();
    expect(fakeRepo.savedCount, 1);
    expect(fakeRepo.lastSavedLine1, 'Flat 4B, 12 Indiranagar');

    // 2. Incomplete reverse geocode shows partial-fill guidance
    mode = 'incomplete';
    await tester.tap(find.text('Add Address').first);
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Use Current Location (Optional)'));
    await tester.tap(find.text('Use Current Location (Optional)'));
    await tester.pumpAndSettle();
    expect(
      find.text('Address partially filled from location. Please complete any missing fields.'),
      findsOneWidget,
    );
    Navigator.of(tester.element(find.byType(AddAddressFormSheet))).pop();
    await tester.pumpAndSettle();

    // 3. MAPS_NOT_CONFIGURED preserves coordinates and shows manual fallback
    mode = 'error';
    await tester.tap(find.text('Add Address').first);
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Use Current Location (Optional)'));
    await tester.tap(find.text('Use Current Location (Optional)'));
    await tester.pumpAndSettle();
    expect(find.text('12.978400'), findsOneWidget);
    expect(find.text('77.640800'), findsOneWidget);
    expect(
      find.text('Coordinates pinned; address lookup unavailable. Enter address details manually.'),
      findsOneWidget,
    );
    Navigator.of(tester.element(find.byType(AddAddressFormSheet))).pop();
    await tester.pumpAndSettle();

    // 4. Rate limit (429) preserves coordinates and shows manual fallback
    mode = 'rate_limit';
    await tester.tap(find.text('Add Address').first);
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Use Current Location (Optional)'));
    await tester.tap(find.text('Use Current Location (Optional)'));
    await tester.pumpAndSettle();
    expect(find.text('12.978400'), findsOneWidget);
    expect(find.text('77.640800'), findsOneWidget);
    expect(
      find.text('Coordinates pinned; address lookup is busy. Enter address details manually.'),
      findsOneWidget,
    );
  });

  testWidgets('Reverse geocoding asks confirmation before overwriting manually entered address fields',
      (tester) async {
    final fakeRepo = _FakeProfileRepository(
      onReverseGeocode: (lat, lng) async => ReverseGeocodeResult(
        line1: 'Detected Street 99',
        line2: 'Detected Colony',
        city: 'Detected City',
        state: 'Karnataka',
        postalCode: '560002',
        lat: lat,
        lng: lng,
      ),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          profileRepositoryProvider.overrideWithValue(fakeRepo),
          addressesProvider.overrideWith((ref) async => const []),
          currentLocationFetcherProvider.overrideWithValue(
            () async => (lat: 12.971600, lng: 77.594600),
          ),
        ],
        child: const MaterialApp(home: AddressesScreen()),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('Add Address').first);
    await tester.pumpAndSettle();

    // Enter manual line1 while leaving line2/city/state/postal empty
    await tester.enterText(
      find.widgetWithText(TextFormField, 'House / Flat / Street (Line 1)'),
      'My Custom House 7',
    );
    await tester.ensureVisible(find.text('Use Current Location (Optional)'));
    await tester.tap(find.text('Use Current Location (Optional)'));
    await tester.pumpAndSettle();

    // Confirmation dialog appears; choose Keep Existing
    expect(find.text('Replace existing address?'), findsOneWidget);
    await tester.tap(find.text('Keep Existing'));
    await tester.pumpAndSettle();

    expect(find.text('My Custom House 7'), findsOneWidget);
    expect(find.text('Detected Street 99'), findsNothing);
    expect(find.text('Detected Colony'), findsOneWidget);
    expect(find.text('Detected City'), findsOneWidget);

    // Tap Use Current Location again and choose Replace
    await tester.ensureVisible(find.text('Use Current Location (Optional)'));
    await tester.tap(find.text('Use Current Location (Optional)'));
    await tester.pumpAndSettle();
    expect(find.text('Replace existing address?'), findsOneWidget);
    await tester.tap(find.text('Replace'));
    await tester.pumpAndSettle();

    expect(find.text('Detected Street 99'), findsOneWidget);
    expect(find.text('My Custom House 7'), findsNothing);
  });

  test('RazorpayPaymentService handles verify, fail, dismissal, missing key, and duplicate in-flight guard',
      () async {
    final fakeRepo = _FakeOrderRepository();
    final fakeGateway = _FakeRazorpayGatewayClient();
    const config = AppConfig(
      environment: 'test',
      apiBaseUrl: 'https://api.example.com/api/v1',
      googleMapsApiKey: '',
      razorpayKeyId: '',
    );

    final service = RazorpayPaymentService(
      orderRepository: fakeRepo,
      gatewayClient: fakeGateway,
      appConfig: config,
    );

    final pendingOrder = _sampleOrder(
      id: 'ord_1',
      status: 'AWAITING_PAYMENT',
      paymentMethod: 'RAZORPAY',
      paymentStatus: 'PENDING',
    );
    const gwInfo = GatewayPaymentInfo(
      status: 'CREATED',
      gatewayOrderId: 'order_rzp_1',
      amountPaise: 15500,
      currency: 'INR',
      razorpayKeyId: 'rzp_test_pub_123',
    );

    // 1. Success -> calls verifyRazorpayPayment and returns verified
    fakeGateway.nextResult = (
      success: const RazorpayGatewaySuccess(
        paymentId: 'pay_rzp_1',
        orderId: 'order_rzp_1',
        signature: 'sig_abc',
      ),
      error: null,
    );
    final ok = await service.payForOrder(order: pendingOrder, initialGatewayInfo: gwInfo);
    expect(ok.isVerified, isTrue);
    expect(fakeRepo.verifyCalls, 1);

    // 2. Dismissal -> calls failRazorpayPayment(abandonCheckout: false) and returns dismissed
    fakeGateway.nextResult = (
      success: null,
      error: const RazorpayGatewayError(
        code: Razorpay.PAYMENT_CANCELLED,
        message: 'Cancelled by user',
      ),
    );
    final dismissed = await service.payForOrder(order: pendingOrder, initialGatewayInfo: gwInfo);
    expect(dismissed.status, RazorpayCheckoutStatus.dismissed);
    expect(fakeRepo.failCalls, 1);

    // 3. Failure -> calls failRazorpayPayment and returns failed
    fakeGateway.nextResult = (
      success: null,
      error: const RazorpayGatewayError(
        code: Razorpay.NETWORK_ERROR,
        message: 'Bank timeout',
      ),
    );
    final failed = await service.payForOrder(order: pendingOrder, initialGatewayInfo: gwInfo);
    expect(failed.status, RazorpayCheckoutStatus.failed);
    expect(fakeRepo.failCalls, 2);

    // 4. Missing gateway credentials -> returns unconfigured cleanly without crashing
    fakeRepo.throwUnconfiguredOnCreate = true;
    final unconfigured = await service.payForOrder(order: pendingOrder);
    expect(unconfigured.status, RazorpayCheckoutStatus.unconfigured);
    fakeRepo.throwUnconfiguredOnCreate = false;

    // 5. Duplicate concurrent checkout guard prevents launching second sheet
    final holdCompleter =
        Completer<({RazorpayGatewaySuccess? success, RazorpayGatewayError? error})>();
    fakeGateway.customCompleter = holdCompleter;
    final firstFuture = service.payForOrder(order: pendingOrder, initialGatewayInfo: gwInfo);
    await Future<void>.delayed(Duration.zero);
    final duplicate = await service.payForOrder(order: pendingOrder, initialGatewayInfo: gwInfo);
    expect(duplicate.status, RazorpayCheckoutStatus.failed);
    expect(duplicate.message, contains('already in progress'));
    holdCompleter.complete((
      success: const RazorpayGatewaySuccess(
        paymentId: 'pay_rzp_2',
        orderId: 'order_rzp_1',
        signature: 'sig_xyz',
      ),
      error: null,
    ));
    final firstOutcome = await firstFuture;
    expect(firstOutcome.isVerified, isTrue);
  });

  testWidgets('3-step CheckoutScreen disables online payments until configured and supports COD + Razorpay retry',
      (tester) async {
    final fakeOrderRepo = _FakeOrderRepository();
    final fakeGateway = _FakeRazorpayGatewayClient();
    final cartController = _TestCartController(_sampleCart());
    final addresses = [
      const CustomerAddress(
        id: 'addr_1',
        label: 'Home',
        recipientName: 'Rohan',
        phone: '9999999999',
        line1: '12 Main Rd',
        line2: '',
        landmark: '',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001',
        isDefault: true,
      ),
    ];

    final routerUnconfigured = GoRouter(
      initialLocation: '/checkout',
      routes: [
        GoRoute(
          path: '/checkout',
          builder: (_, _) => const CheckoutScreen(),
        ),
        GoRoute(
          path: '/orders/:id',
          builder: (_, state) => OrderDetailScreen(orderId: state.pathParameters['id']!),
        ),
      ],
    );

    // Part A: Razorpay unconfigured -> UPI/Cards/Net Banking disabled, COD works across 3 steps
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          cartControllerProvider.overrideWith(() => cartController),
          addressesProvider.overrideWith((ref) async => addresses),
          availableCouponsProvider.overrideWith((ref) async => const []),
          orderRepositoryProvider.overrideWithValue(fakeOrderRepo),
          razorpayGatewayClientProvider.overrideWithValue(fakeGateway),
          orderDetailProvider.overrideWith((ref, id) async => fakeOrderRepo.currentOrder),
          appConfigProvider.overrideWithValue(
            const AppConfig(
              environment: 'test',
              apiBaseUrl: 'https://api.example.com/api/v1',
              googleMapsApiKey: '',
              razorpayKeyId: '',
            ),
          ),
        ],
        child: MaterialApp.router(routerConfig: routerUnconfigured),
      ),
    );
    await tester.pumpAndSettle();

    // Step 1: Address
    expect(find.text('Select Delivery Address'), findsOneWidget);
    expect(find.text('Saved ₹20'), findsOneWidget);
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();

    // Step 2: Confirm Details (Change -> Step 1, then back to Step 2)
    expect(find.text('Delivering to Home'), findsOneWidget);
    await tester.tap(find.text('Change'));
    await tester.pumpAndSettle();
    expect(find.text('Select Delivery Address'), findsOneWidget);
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();

    expect(find.text('Estimated delivery in 20–30 mins'), findsOneWidget);
    expect(find.text('Fresh Tomatoes'), findsOneWidget);
    await tester.drag(find.byType(ListView), const Offset(0, -400));
    await tester.pumpAndSettle();
    expect(find.text('Coupons & Offers'), findsOneWidget);
    expect(find.text('Item Subtotal'), findsOneWidget);
    expect(find.text('Coupon Discount'), findsOneWidget);
    expect(find.text('Delivery Fee'), findsOneWidget);
    expect(find.text('GST & Taxes'), findsOneWidget);

    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();

    // Step 3: Payment (UPI/Cards/Net Banking unavailable, Cash on Delivery available)
    expect(find.text('UPI'), findsOneWidget);
    expect(find.text('Debit / Credit Cards'), findsOneWidget);
    expect(find.text('Net Banking'), findsOneWidget);
    expect(find.text('Unavailable'), findsNWidgets(3));
    expect(find.text('Cash on Delivery'), findsOneWidget);
    expect(find.text('Available'), findsOneWidget);

    // Tapping disabled UPI does not change CTA from Place COD Order
    await tester.tap(find.text('UPI'));
    await tester.pumpAndSettle();
    expect(find.text('Place COD Order'), findsOneWidget);

    await tester.tap(find.text('Place COD Order'));
    await tester.pumpAndSettle();
    expect(fakeOrderRepo.lastPaymentMethod, 'COD');
    expect(cartController.loadCartCalls, 1);

    // Part B: Razorpay configured -> UPI enabled, dismissal preserves cart, retry verifies
    final routerConfigured = GoRouter(
      initialLocation: '/checkout',
      routes: [
        GoRoute(
          path: '/checkout',
          builder: (_, _) => const CheckoutScreen(),
        ),
        GoRoute(
          path: '/orders/:id',
          builder: (_, state) => OrderDetailScreen(orderId: state.pathParameters['id']!),
        ),
      ],
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          cartControllerProvider.overrideWith(() => cartController),
          addressesProvider.overrideWith((ref) async => addresses),
          availableCouponsProvider.overrideWith((ref) async => const []),
          orderRepositoryProvider.overrideWithValue(fakeOrderRepo),
          razorpayGatewayClientProvider.overrideWithValue(fakeGateway),
          orderDetailProvider.overrideWith((ref, id) async => fakeOrderRepo.currentOrder),
          appConfigProvider.overrideWithValue(
            const AppConfig(
              environment: 'test',
              apiBaseUrl: 'https://api.example.com/api/v1',
              googleMapsApiKey: '',
              razorpayKeyId: 'rzp_test_pub_123',
            ),
          ),
        ],
        child: MaterialApp.router(routerConfig: routerConfigured),
      ),
    );
    await tester.pumpAndSettle();

    // Advance Step 1 -> Step 2 -> Step 3
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();

    expect(find.text('Available'), findsNWidgets(4));
    await tester.tap(find.text('UPI'));
    await tester.pumpAndSettle();
    expect(find.text('Pay ₹155'), findsOneWidget);

    fakeGateway.nextResult = (
      success: null,
      error: const RazorpayGatewayError(
        code: Razorpay.PAYMENT_CANCELLED,
        message: 'Cancelled',
      ),
    );
    await tester.tap(find.text('Pay ₹155'));
    await tester.pumpAndSettle();

    expect(fakeOrderRepo.failCalls, 1);
    expect(cartController.loadCartCalls, 1); // unchanged on dismissal
    expect(find.text('Payment Pending'), findsOneWidget);
    await tester.drag(find.byType(ListView), const Offset(0, -400));
    await tester.pumpAndSettle();

    fakeGateway.nextResult = (
      success: const RazorpayGatewaySuccess(
        paymentId: 'pay_retry_1',
        orderId: 'order_rzp_1',
        signature: 'sig_retry_1',
      ),
      error: null,
    );
    await tester.tap(find.text('Complete Payment (₹155)'));
    await tester.pumpAndSettle();

    expect(fakeOrderRepo.verifyCalls, 1);
    expect(cartController.loadCartCalls, 2);
    expect(find.text('Payment confirmed! Your order is placed.'), findsWidgets);
  });

  testWidgets('ProfileScreen uploads previewed photo, removes photo, and handles permission/upload errors',
      (tester) async {
    final validPngBytes = Uint8List.fromList([
      0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D,
      0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4, 0x89, 0x00, 0x00, 0x00,
      0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49,
      0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
    ]);
    var pickerMode = 'ok';
    final fakeRepo = _FakeProfileRepository();
    final testAuth = _TestAuthController();

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authControllerProvider.overrideWith(() => testAuth),
          profileRepositoryProvider.overrideWithValue(fakeRepo),
          profileImagePickerProvider.overrideWithValue(() async {
            if (pickerMode == 'permission_denied') {
              throw const ProfilePhotoException(
                'Gallery permission denied. Allow photo access in app settings and try again.',
              );
            }
            return PickedAvatarImage(
              bytes: validPngBytes,
              filename: 'me.png',
              mimeType: 'image/png',
            );
          }),
        ],
        child: const MaterialApp(home: ProfileScreen()),
      ),
    );
    testAuth.emitState(
      const AuthState.authenticated(
        CustomerUser(
          id: 'u1',
          phone: '+919999999999',
          name: 'Rohan',
          email: 'rohan@freshbasket.local',
          avatarUrl: '',
          isPhoneVerified: true,
        ),
      ),
    );
    await tester.pumpAndSettle();

    // 1. Upload profile photo via tap -> gallery -> preview -> Save Photo
    await tester.tap(find.byKey(const Key('profile_avatar_tap')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Upload Profile Photo'));
    await tester.pumpAndSettle();

    expect(find.text('Preview Profile Photo'), findsOneWidget);
    await tester.tap(find.text('Save Photo'));
    await tester.pumpAndSettle();

    expect(fakeRepo.uploadCalls, 1);
    expect(find.text('Profile photo updated'), findsOneWidget);

    // 2. Remove profile photo restores default avatar
    await tester.tap(find.byKey(const Key('profile_avatar_tap')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Remove Profile Photo'));
    await tester.pumpAndSettle();

    expect(fakeRepo.removeCalls, 1);
    expect(find.text('Profile photo removed'), findsOneWidget);

    // 3. Permission denied shows friendly error
    pickerMode = 'permission_denied';
    await tester.tap(find.byKey(const Key('profile_avatar_tap')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Upload Profile Photo'));
    await tester.pumpAndSettle();
    expect(
      find.text('Gallery permission denied. Allow photo access in app settings and try again.'),
      findsOneWidget,
    );

    // 4. Upload failure (CLOUDINARY_NOT_CONFIGURED) shows friendly message
    pickerMode = 'ok';
    fakeRepo.throwUnconfiguredOnUpload = true;
    await tester.tap(find.byKey(const Key('profile_avatar_tap')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Upload Profile Photo'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Save Photo'));
    await tester.pumpAndSettle();
    expect(find.text('Photo upload is temporarily unavailable on the server.'), findsOneWidget);
  });

  testWidgets('HomeScreen and CatalogScreen render category images with fallback icon',
      (tester) async {
    final parsedWithImage = CategoryItem.fromJson({
      'id': 'c_img',
      'name': 'Fresh Fruits',
      'slug': 'fresh-fruits',
      'description': '',
      'image': {'url': 'https://cdn.example.com/fruits.jpg', 'publicId': 'cat_1'},
      'displayOrder': 1,
    });
    final parsedWithoutImage = CategoryItem.fromJson({
      'id': 'c_no_img',
      'name': 'Bakery',
      'slug': 'bakery',
      'description': '',
      'displayOrder': 2,
    });
    expect(parsedWithImage.imageUrl, 'https://cdn.example.com/fruits.jpg');
    expect(parsedWithoutImage.imageUrl, '');

    final fakeFeed = HomeFeedData(
      categories: [parsedWithImage, parsedWithoutImage],
      featuredProducts: const [],
      popularProducts: const [],
      latestProducts: const [],
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authControllerProvider.overrideWith(_TestAuthController.new),
          catalogControllerProvider.overrideWith(_TestCatalogController.new),
          homeFeedProvider.overrideWith((ref) async => fakeFeed),
          categoriesProvider.overrideWith((ref) async => fakeFeed.categories),
        ],
        child: const MaterialApp(home: CatalogScreen()),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Fresh Fruits'), findsOneWidget);
    expect(find.text('Bakery'), findsOneWidget);
    expect(find.byType(Image), findsOneWidget);
    expect(find.byIcon(Icons.category_outlined), findsWidgets);
  });
}

class _FakeProfileRepository implements ProfileRepository {
  _FakeProfileRepository({this.onReverseGeocode});

  final Future<ReverseGeocodeResult> Function(double lat, double lng)? onReverseGeocode;
  int savedCount = 0;
  int uploadCalls = 0;
  int removeCalls = 0;
  bool throwUnconfiguredOnUpload = false;
  AddressLocation? lastSavedLocation;
  String? lastSavedLine1;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);

  @override
  Future<CustomerUser> uploadProfilePhoto({
    required Uint8List bytes,
    required String filename,
    required String mimeType,
  }) async {
    uploadCalls += 1;
    if (throwUnconfiguredOnUpload) {
      throw const ApiException(
        message: 'Cloudinary credentials are not configured on the server',
        statusCode: 503,
        code: 'CLOUDINARY_NOT_CONFIGURED',
      );
    }
    return const CustomerUser(
      id: 'u1',
      phone: '+919999999999',
      name: 'Rohan',
      email: 'rohan@freshbasket.local',
      avatarUrl: 'https://res.cloudinary.com/demo/image/upload/v1/avatar.png',
      isPhoneVerified: true,
    );
  }

  @override
  Future<CustomerUser> removeProfilePhoto() async {
    removeCalls += 1;
    return const CustomerUser(
      id: 'u1',
      phone: '+919999999999',
      name: 'Rohan',
      email: 'rohan@freshbasket.local',
      avatarUrl: '',
      isPhoneVerified: true,
    );
  }

  @override
  Future<List<CustomerAddress>> listAddresses() async => const [];

  @override
  Future<ReverseGeocodeResult> reverseGeocode({
    required double lat,
    required double lng,
  }) async {
    if (onReverseGeocode != null) {
      return onReverseGeocode!(lat, lng);
    }
    return ReverseGeocodeResult(lat: lat, lng: lng);
  }

  @override
  Future<CustomerAddress> createAddress({
    required String label,
    required String recipientName,
    required String phone,
    required String line1,
    String line2 = '',
    String landmark = '',
    required String city,
    required String state,
    required String postalCode,
    AddressLocation? location,
    bool isDefault = false,
  }) async {
    savedCount += 1;
    lastSavedLocation = location;
    lastSavedLine1 = line1;
    return CustomerAddress(
      id: 'addr1',
      label: label,
      recipientName: recipientName,
      phone: phone,
      line1: line1,
      line2: line2,
      landmark: landmark,
      city: city,
      state: state,
      postalCode: postalCode,
      location: location,
      isDefault: isDefault,
    );
  }
}

class _OtpFlowTestAuthController extends AuthController {
  _OtpFlowTestAuthController(this._completer);

  final Completer<OtpRequestResult> _completer;

  @override
  AuthState build() => const AuthState.unauthenticated();

  @override
  Future<OtpRequestResult> requestOtp(String phone) async {
    state = state.copyWith(isBusy: true, clearError: true);
    final res = await _completer.future;
    state = state.copyWith(isBusy: false);
    return res;
  }
}

extension on _TestAuthController {
  void emitState(AuthState next) {
    state = next;
  }
}

CartModel _sampleCart() {
  return const CartModel(
    items: [
      CartItemModel(
        productId: 'p1',
        name: 'Fresh Tomatoes',
        slug: 'fresh-tomatoes',
        sku: 'VEG-TOM-1',
        imageUrl: '',
        unitType: 'kg',
        unitValue: 1,
        unitPricePaise: 15000,
        gstRateBps: 500,
        quantity: 1,
        availableStock: 10,
        inStock: true,
        lineTotalPaise: 15000,
        taxPaise: 750,
      ),
    ],
    pricing: CartPricing(
      subtotalPaise: 15000,
      discountPaise: 2000,
      discountedSubtotalPaise: 13000,
      deliveryFeePaise: 1750,
      deliveryTaxPaise: 0,
      itemTaxPaise: 750,
      taxPaise: 750,
      totalAmountPaise: 15500,
    ),
  );
}

OrderModel _sampleOrder({
  required String id,
  required String status,
  required String paymentMethod,
  required String paymentStatus,
}) {
  return OrderModel(
    id: id,
    orderNumber: 'FB-20261212-001',
    items: const [
      OrderItemModel(
        productId: 'p1',
        name: 'Fresh Tomatoes',
        sku: 'VEG-TOM-1',
        imageUrl: '',
        quantity: 1,
        unit: '1 kg',
        unitPricePaise: 15000,
        lineTotalPaise: 15000,
        taxPaise: 750,
      ),
    ],
    pricing: _sampleCart().pricing,
    paymentMethod: paymentMethod,
    paymentStatus: paymentStatus,
    status: status,
    inventoryState: status == 'PLACED' ? 'DEDUCTED' : 'RESERVED',
    cancelReason: '',
    statusHistory: [
      OrderStatusEntry(
        status: status,
        changedByRole: 'customer',
        note: 'Order created',
        timestamp: DateTime(2026, 12, 12),
      ),
    ],
    reservationExpiresAt: DateTime.now().add(const Duration(minutes: 12)),
  );
}

class _TestCartController extends CartController {
  _TestCartController(this._initial);

  final CartModel _initial;
  int loadCartCalls = 0;

  @override
  CartState build() => CartState(cart: _initial);

  @override
  Future<void> loadCart() async {
    loadCartCalls += 1;
  }
}

class _FakeRazorpayGatewayClient implements RazorpayGatewayClient {
  ({RazorpayGatewaySuccess? success, RazorpayGatewayError? error})? nextResult;
  Completer<({RazorpayGatewaySuccess? success, RazorpayGatewayError? error})>? customCompleter;

  @override
  Future<({RazorpayGatewaySuccess? success, RazorpayGatewayError? error})> openCheckout(
    Map<String, Object?> options,
  ) {
    if (customCompleter != null) {
      final c = customCompleter!;
      customCompleter = null;
      return c.future;
    }
    return Future.value(
      nextResult ??
          (
            success: null,
            error: const RazorpayGatewayError(code: Razorpay.UNKNOWN_ERROR, message: 'No mock'),
          ),
    );
  }
}

class _FakeOrderRepository implements OrderRepository {
  int placeOrderCalls = 0;
  int verifyCalls = 0;
  int failCalls = 0;
  String? lastPaymentMethod;
  bool throwUnconfiguredOnCreate = false;

  OrderModel currentOrder = _sampleOrder(
    id: 'ord_1',
    status: 'AWAITING_PAYMENT',
    paymentMethod: 'RAZORPAY',
    paymentStatus: 'PENDING',
  );

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);

  @override
  Future<PlaceOrderResult> placeOrder({
    required String addressId,
    required String paymentMethod,
    String deliveryInstructions = '',
    String? idempotencyKey,
  }) async {
    placeOrderCalls += 1;
    lastPaymentMethod = paymentMethod;
    if (paymentMethod == 'COD') {
      currentOrder = _sampleOrder(
        id: 'ord_cod_1',
        status: 'PLACED',
        paymentMethod: 'COD',
        paymentStatus: 'PENDING',
      );
      return PlaceOrderResult(order: currentOrder);
    }
    currentOrder = _sampleOrder(
      id: 'ord_1',
      status: 'AWAITING_PAYMENT',
      paymentMethod: 'RAZORPAY',
      paymentStatus: 'PENDING',
    );
    return PlaceOrderResult(
      order: currentOrder,
      payment: const GatewayPaymentInfo(
        status: 'CREATED',
        gatewayOrderId: 'order_rzp_1',
        amountPaise: 15500,
        currency: 'INR',
        razorpayKeyId: 'rzp_test_pub_123',
      ),
    );
  }

  @override
  Future<GatewayPaymentInfo> createRazorpayOrder(String orderId) async {
    if (throwUnconfiguredOnCreate) {
      throw const ApiException(
        message: 'Razorpay credentials are not configured',
        statusCode: 500,
        code: 'PAYMENT_GATEWAY_UNCONFIGURED',
      );
    }
    return const GatewayPaymentInfo(
      status: 'CREATED',
      gatewayOrderId: 'order_rzp_1',
      amountPaise: 15500,
      currency: 'INR',
      razorpayKeyId: 'rzp_test_pub_123',
    );
  }

  @override
  Future<OrderModel> verifyRazorpayPayment({
    required String orderId,
    required String razorpayOrderId,
    required String razorpayPaymentId,
    required String razorpaySignature,
  }) async {
    verifyCalls += 1;
    currentOrder = _sampleOrder(
      id: orderId,
      status: 'PLACED',
      paymentMethod: 'RAZORPAY',
      paymentStatus: 'PAID',
    );
    return currentOrder;
  }

  @override
  Future<OrderModel> failRazorpayPayment({
    required String orderId,
    required String razorpayOrderId,
    String reason = 'Payment cancelled',
    bool abandonCheckout = false,
  }) async {
    failCalls += 1;
    return currentOrder;
  }
}
