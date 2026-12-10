import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/providers/core_providers.dart';
import '../data/auth_repository.dart';
import '../domain/delivery_partner.dart';

final authRepositoryProvider = Provider<AuthRepository>((ref) {
  return AuthRepository(
    ref.watch(apiClientProvider),
    ref.watch(tokenStorageProvider),
  );
});

class AuthState {
  const AuthState({
    this.partner,
    this.isLoading = false,
    this.isInitialized = false,
    this.error,
  });

  final DeliveryPartnerModel? partner;
  final bool isLoading;
  final bool isInitialized;
  final String? error;

  bool get isAuthenticated => partner != null;

  AuthState copyWith({
    DeliveryPartnerModel? partner,
    bool clearPartner = false,
    bool? isLoading,
    bool? isInitialized,
    String? error,
    bool clearError = false,
  }) {
    return AuthState(
      partner: clearPartner ? null : (partner ?? this.partner),
      isLoading: isLoading ?? this.isLoading,
      isInitialized: isInitialized ?? this.isInitialized,
      error: clearError ? null : (error ?? this.error),
    );
  }
}

final authControllerProvider = NotifierProvider<AuthController, AuthState>(
  AuthController.new,
);

class AuthController extends Notifier<AuthState> {
  @override
  AuthState build() {
    ref.listen<int>(sessionExpiredTickProvider, (_, __) {
      state = state.copyWith(clearPartner: true, isInitialized: true);
    });
    Future.microtask(restoreSession);
    return const AuthState();
  }

  Future<void> restoreSession() async {
    state = state.copyWith(isLoading: true, clearError: true);
    final partner = await ref.read(authRepositoryProvider).restoreSession();
    state = state.copyWith(
      partner: partner,
      clearPartner: partner == null,
      isLoading: false,
      isInitialized: true,
    );
  }

  Future<bool> login({
    required String identifier,
    required String password,
  }) async {
    state = state.copyWith(isLoading: true, clearError: true);
    try {
      final partner = await ref.read(authRepositoryProvider).login(
            identifier: identifier,
            password: password,
          );
      state = state.copyWith(
        partner: partner,
        isLoading: false,
        isInitialized: true,
      );
      return true;
    } catch (e) {
      state = state.copyWith(
        isLoading: false,
        error: e.toString(),
      );
      return false;
    }
  }

  void updatePartner(DeliveryPartnerModel partner) {
    state = state.copyWith(partner: partner);
  }

  Future<void> logout() async {
    state = state.copyWith(isLoading: true);
    await ref.read(authRepositoryProvider).logout();
    state = const AuthState(isInitialized: true);
  }
}
