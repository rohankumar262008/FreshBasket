import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:freshbasket_customer/app.dart';
import 'package:freshbasket_customer/core/config/app_config.dart';
import 'package:freshbasket_customer/core/network/api_client.dart';
import 'package:freshbasket_customer/core/network/token_storage.dart';
import 'package:freshbasket_customer/core/providers/core_providers.dart';
import 'package:freshbasket_customer/core/router/app_router.dart';
import 'package:freshbasket_customer/features/auth/data/auth_repository.dart';
import 'package:freshbasket_customer/features/auth/domain/auth_models.dart';
import 'package:freshbasket_customer/features/auth/presentation/auth_controller.dart';
import 'package:freshbasket_customer/features/cart/presentation/cart_screen.dart';
import 'package:freshbasket_customer/features/catalog/domain/catalog_models.dart';
import 'package:freshbasket_customer/features/catalog/presentation/catalog_controller.dart';
import 'package:freshbasket_customer/features/orders/presentation/orders_controller.dart';
import 'package:freshbasket_customer/features/orders/presentation/orders_screen.dart';
import 'package:freshbasket_customer/features/profile/presentation/profile_screen.dart';

class _MemoryTokenStorage implements TokenStorage {
  String? accessToken;
  String? refreshToken;
  int clearCount = 0;

  @override
  Future<String?> getAccessToken() async => accessToken;

  @override
  Future<String?> getRefreshToken() async => refreshToken;

  @override
  Future<void> saveTokens({
    required String accessToken,
    required String refreshToken,
  }) async {
    this.accessToken = accessToken;
    this.refreshToken = refreshToken;
  }

  @override
  Future<void> clearTokens() async {
    clearCount += 1;
    accessToken = null;
    refreshToken = null;
  }
}

typedef _DioHandler = Future<ResponseBody> Function(RequestOptions options);

class _FakeHttpClientAdapter implements HttpClientAdapter {
  _FakeHttpClientAdapter(this.handler);

  _DioHandler handler;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) {
    return handler(options);
  }

  @override
  void close({bool force = false}) {}
}

ResponseBody _jsonResponse(Map<String, dynamic> body, int statusCode) {
  return ResponseBody.fromString(
    jsonEncode(body),
    statusCode,
    headers: {
      Headers.contentTypeHeader: [Headers.jsonContentType],
    },
  );
}

ApiClient _createTestApiClient({
  required TokenStorage storage,
  required _FakeHttpClientAdapter adapter,
  void Function()? onSessionExpired,
}) {
  final client = ApiClient(
    config: const AppConfig(
      apiBaseUrl: 'https://api.freshbasket.test/api/v1',
      environment: 'test',
      googleMapsApiKey: '',
      razorpayKeyId: '',
    ),
    tokenStorage: storage,
    onSessionExpired: onSessionExpired,
  );
  client.dio.httpClientAdapter = adapter;
  // Also attach adapter to internal _refreshDio? ApiClient creates _refreshDio privately,
  // so for refresh-interceptor tests we test via restoreSession / real Dio adapter on dio,
  // and we can test _refreshDio behavior via a thin subclass or adapter if needed.
  return client;
}

class _ControlledAuthController extends AuthController {
  _ControlledAuthController(this._initialState);
  final AuthState _initialState;

  @override
  AuthState build() => _initialState;

  void setAuthState(AuthState next) => state = next;
}

class _TestCatalogController extends CatalogController {
  @override
  CatalogState build() => const CatalogState(isLoading: false);
}

void main() {
  group('Auth persistence & session restoration', () {
    test('OTP login saves tokens and reopening app restores authenticated session', () async {
      final storage = _MemoryTokenStorage();
      final adapter = _FakeHttpClientAdapter((options) async {
        if (options.path.endsWith('/auth/customer/otp/verify')) {
          return _jsonResponse({
            'success': true,
            'data': {
              'isNewUser': false,
              'accessToken': 'acc_1',
              'refreshToken': 'ref_1',
              'user': {
                'id': 'u1',
                'phone': '+919000000001',
                'name': 'Rohan',
                'email': 'rohan@example.com',
                'avatarUrl': '',
                'isPhoneVerified': true,
              },
            },
          }, 200);
        }
        if (options.path.endsWith('/auth/me')) {
          expect(options.headers['Authorization'], 'Bearer acc_1');
          return _jsonResponse({
            'success': true,
            'data': {
              'role': 'customer',
              'profile': {
                'id': 'u1',
                'phone': '+919000000001',
                'name': 'Rohan',
                'email': 'rohan@example.com',
                'avatarUrl': '',
                'isPhoneVerified': true,
              },
            },
          }, 200);
        }
        throw StateError('Unexpected path: ${options.path}');
      });

      // 1. First launch: verify OTP
      final client1 = _createTestApiClient(storage: storage, adapter: adapter);
      final repo1 = AuthRepository(client: client1, tokenStorage: storage);
      final session = await repo1.verifyOtp(phone: '9000000001', otp: '123456');
      expect(session.accessToken, 'acc_1');
      expect(await storage.getAccessToken(), 'acc_1');
      expect(await storage.getRefreshToken(), 'ref_1');

      // 2. Simulated app close & reopen / phone restart: new repository instance
      final client2 = _createTestApiClient(storage: storage, adapter: adapter);
      final repo2 = AuthRepository(client: client2, tokenStorage: storage);
      final restored = await repo2.restoreSession();
      expect(restored.status, SessionRestoreStatus.authenticated);
      expect(restored.user?.id, 'u1');
      expect(storage.clearCount, 0);
    });

    test('Internet disconnected, timeout, and Render cold-start 503 preserve saved tokens and recover on retry',
        () async {
      final storage = _MemoryTokenStorage()
        ..accessToken = 'acc_saved'
        ..refreshToken = 'ref_saved';

      var mode = 'timeout';
      final adapter = _FakeHttpClientAdapter((options) async {
        if (mode == 'timeout') {
          throw DioException(
            requestOptions: options,
            type: DioExceptionType.connectionTimeout,
            message: 'Connection timed out',
          );
        }
        if (mode == 'offline') {
          throw DioException(
            requestOptions: options,
            type: DioExceptionType.connectionError,
            message: 'No internet connection',
          );
        }
        if (mode == 'cold_start_503') {
          return _jsonResponse({'success': false, 'message': 'Service waking up'}, 503);
        }
        return _jsonResponse({
          'success': true,
          'data': {
            'role': 'customer',
            'profile': {
              'id': 'u1',
              'phone': '+919000000001',
              'name': 'Rohan',
              'email': '',
              'avatarUrl': '',
              'isPhoneVerified': true,
            },
          },
        }, 200);
      });

      final client = _createTestApiClient(storage: storage, adapter: adapter);
      final repo = AuthRepository(client: client, tokenStorage: storage);

      for (final m in ['timeout', 'offline', 'cold_start_503']) {
        mode = m;
        final res = await repo.restoreSession();
        expect(res.status, SessionRestoreStatus.transientFailure, reason: 'Failed on $m');
        expect(await storage.getAccessToken(), 'acc_saved', reason: 'Tokens wiped on $m');
        expect(await storage.getRefreshToken(), 'ref_saved', reason: 'Refresh wiped on $m');
        expect(storage.clearCount, 0);
      }

      // Backend wakes up / internet reconnects -> retry succeeds
      mode = 'ok';
      final recovered = await repo.restoreSession();
      expect(recovered.status, SessionRestoreStatus.authenticated);
      expect(recovered.user?.id, 'u1');
    });

    test('Explicitly rejected 401/403 session clears tokens; manual logout clears tokens', () async {
      final storage = _MemoryTokenStorage()
        ..accessToken = 'acc_bad'
        ..refreshToken = 'ref_bad';

      var statusToReturn = 403;
      final adapter = _FakeHttpClientAdapter((options) async {
        if (options.path.endsWith('/auth/logout')) {
          return _jsonResponse({'success': true, 'data': null}, 200);
        }
        return _jsonResponse({'success': false, 'message': 'Forbidden'}, statusToReturn);
      });

      final client = _createTestApiClient(storage: storage, adapter: adapter);
      final repo = AuthRepository(client: client, tokenStorage: storage);

      // 403 explicit rejection clears tokens
      final rejected = await repo.restoreSession();
      expect(rejected.status, SessionRestoreStatus.unauthenticated);
      expect(await storage.getAccessToken(), isNull);
      expect(await storage.getRefreshToken(), isNull);

      // Manual logout clears tokens
      await storage.saveTokens(accessToken: 'acc_2', refreshToken: 'ref_2');
      await repo.logout();
      expect(await storage.getAccessToken(), isNull);
      expect(await storage.getRefreshToken(), isNull);
    });

    test('401 on /auth/me when refreshToken is preserved (transient refresh failure) keeps tokens',
        () async {
      final storage = _MemoryTokenStorage()
        ..accessToken = 'acc_old'
        ..refreshToken = 'ref_valid';

      // Simulate /auth/me returning 401 while /auth/refresh fails with connection error
      // (since _refreshDio uses default adapter, unreachable test host fails transiently).
      final adapter = _FakeHttpClientAdapter((options) async {
        return _jsonResponse({'success': false, 'message': 'Unauthorized'}, 401);
      });

      var expiredSignalCount = 0;
      final client = _createTestApiClient(
        storage: storage,
        adapter: adapter,
        onSessionExpired: () => expiredSignalCount += 1,
      );
      final repo = AuthRepository(client: client, tokenStorage: storage);

      final res = await repo.restoreSession();
      expect(res.status, SessionRestoreStatus.transientFailure);
      expect(expiredSignalCount, 0);
      expect(await storage.getRefreshToken(), 'ref_valid');
    });
  });

  group('GoRouter & auth-gated screens during AuthStatus.unknown', () {
    testWidgets('Auth-gated screens show loading during AuthStatus.unknown instead of Sign In prompt',
        (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authControllerProvider.overrideWith(
              () => _ControlledAuthController(const AuthState.unknown()),
            ),
          ],
          child: MaterialApp(
            home: Column(
              children: [
                Expanded(child: ProfileScreen()),
                Expanded(child: OrdersScreen(onBrowseCatalog: () {})),
                Expanded(child: CartScreen(onBrowseCatalog: () {})),
              ],
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Restoring your session...'), findsNWidgets(3));
      expect(find.text('Sign in to FreshBasket'), findsNothing);
      expect(find.text('Sign in to view your orders'), findsNothing);
      expect(find.text('Sign in to view your cart'), findsNothing);
    });

    testWidgets('GoRouter waits for AuthStatus.unknown and redirects authenticated user away from /login',
        (tester) async {
      const fakeFeed = HomeFeedData(
        categories: [],
        featuredProducts: [],
        popularProducts: [],
        latestProducts: [],
      );
      late _ControlledAuthController controller;

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            tokenStorageProvider.overrideWithValue(_MemoryTokenStorage()),
            authControllerProvider.overrideWith(() {
              controller = _ControlledAuthController(const AuthState.unknown());
              return controller;
            }),
            catalogControllerProvider.overrideWith(_TestCatalogController.new),
            homeFeedProvider.overrideWith((ref) async => fakeFeed),
            categoriesProvider.overrideWith((ref) async => const <CategoryItem>[]),
            ordersListProvider.overrideWith((ref) async => const []),
          ],
          child: const FreshBasketApp(),
        ),
      );
      await tester.pump();

      final router = ProviderScope.containerOf(
        tester.element(find.byType(FreshBasketApp)),
      ).read(appRouterProvider);

      // Visiting /login while unknown stays until resolved; once authenticated, redirects to /
      router.go('/login');
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      expect(find.text('Welcome to FreshBasket'), findsOneWidget);

      controller.setAuthState(
        const AuthState.authenticated(
          CustomerUser(
            id: 'u1',
            phone: '+919000000001',
            name: 'Rohan',
            email: '',
            avatarUrl: '',
            isPhoneVerified: true,
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.text('FreshBasket'), findsOneWidget);
      expect(find.text('Welcome to FreshBasket'), findsNothing);
    });
  });
}
