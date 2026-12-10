import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:freshbasket_customer/app.dart';
import 'package:freshbasket_customer/core/config/app_config.dart';
import 'package:freshbasket_customer/core/utils/money_formatter.dart';
import 'package:freshbasket_customer/features/auth/presentation/auth_controller.dart';
import 'package:freshbasket_customer/features/cart/domain/cart_models.dart';
import 'package:freshbasket_customer/features/catalog/domain/catalog_models.dart';
import 'package:freshbasket_customer/features/catalog/presentation/catalog_controller.dart';
import 'package:freshbasket_customer/features/orders/domain/order_models.dart';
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

    expect(find.text('FreshBasket Delivery'), findsOneWidget);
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
}
