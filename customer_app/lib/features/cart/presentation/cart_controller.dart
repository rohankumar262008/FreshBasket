import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../auth/presentation/auth_controller.dart';
import '../data/cart_repository.dart';
import '../domain/cart_models.dart';

class CartState {
  const CartState({
    this.cart = const CartModel(),
    this.isLoading = false,
    this.isMutating = false,
    this.errorMessage,
  });

  final CartModel cart;
  final bool isLoading;
  final bool isMutating;
  final String? errorMessage;

  CartState copyWith({
    CartModel? cart,
    bool? isLoading,
    bool? isMutating,
    String? errorMessage,
    bool clearError = false,
  }) {
    return CartState(
      cart: cart ?? this.cart,
      isLoading: isLoading ?? this.isLoading,
      isMutating: isMutating ?? this.isMutating,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

final availableCouponsProvider = FutureProvider<List<CouponOption>>((ref) async {
  final auth = ref.watch(authControllerProvider);
  if (!auth.isAuthenticated) return const [];
  return ref.watch(cartRepositoryProvider).listAvailableCoupons();
});

final cartControllerProvider = NotifierProvider<CartController, CartState>(CartController.new);

class CartController extends Notifier<CartState> {
  @override
  CartState build() {
    final auth = ref.watch(authControllerProvider);
    if (!auth.isAuthenticated) {
      return const CartState();
    }
    Future.microtask(loadCart);
    return const CartState(isLoading: true);
  }

  Future<void> loadCart() async {
    state = state.copyWith(isLoading: true, clearError: true);
    try {
      final cart = await ref.read(cartRepositoryProvider).getCart();
      state = state.copyWith(cart: cart, isLoading: false);
    } catch (e) {
      state = state.copyWith(isLoading: false, errorMessage: e.toString());
    }
  }

  Future<void> addItem(String productId, {int quantity = 1}) async {
    state = state.copyWith(isMutating: true, clearError: true);
    try {
      final cart = await ref.read(cartRepositoryProvider).addItem(productId: productId, quantity: quantity);
      state = state.copyWith(cart: cart, isMutating: false);
    } catch (e) {
      state = state.copyWith(isMutating: false, errorMessage: e.toString());
      rethrow;
    }
  }

  Future<void> updateQuantity(String productId, int quantity) async {
    state = state.copyWith(isMutating: true, clearError: true);
    try {
      final cart = await ref
          .read(cartRepositoryProvider)
          .updateItemQuantity(productId: productId, quantity: quantity);
      state = state.copyWith(cart: cart, isMutating: false);
    } catch (e) {
      state = state.copyWith(isMutating: false, errorMessage: e.toString());
      rethrow;
    }
  }

  Future<void> applyCoupon(String code) async {
    state = state.copyWith(isMutating: true, clearError: true);
    try {
      final cart = await ref.read(cartRepositoryProvider).applyCoupon(code);
      state = state.copyWith(cart: cart, isMutating: false);
    } catch (e) {
      state = state.copyWith(isMutating: false, errorMessage: e.toString());
      rethrow;
    }
  }

  Future<void> removeCoupon() async {
    state = state.copyWith(isMutating: true, clearError: true);
    try {
      final cart = await ref.read(cartRepositoryProvider).removeCoupon();
      state = state.copyWith(cart: cart, isMutating: false);
    } catch (e) {
      state = state.copyWith(isMutating: false, errorMessage: e.toString());
      rethrow;
    }
  }

  Future<void> clear() async {
    state = state.copyWith(isMutating: true, clearError: true);
    try {
      final cart = await ref.read(cartRepositoryProvider).clearCart();
      state = state.copyWith(cart: cart, isMutating: false);
    } catch (e) {
      state = state.copyWith(isMutating: false, errorMessage: e.toString());
    }
  }
}
