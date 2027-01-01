import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/providers/core_providers.dart';
import '../data/auth_repository.dart';
import '../domain/auth_models.dart';

enum AuthStatus { unknown, unauthenticated, authenticated }

class AuthState {
  const AuthState({
    required this.status,
    this.user,
    this.isBusy = false,
    this.sessionRestoreFailed = false,
    this.errorMessage,
  });

  const AuthState.unknown({bool sessionRestoreFailed = false, String? errorMessage})
      : this(
          status: AuthStatus.unknown,
          sessionRestoreFailed: sessionRestoreFailed,
          errorMessage: errorMessage,
        );
  const AuthState.unauthenticated({String? errorMessage})
      : this(status: AuthStatus.unauthenticated, errorMessage: errorMessage);
  const AuthState.authenticated(CustomerUser user)
      : this(status: AuthStatus.authenticated, user: user);

  final AuthStatus status;
  final CustomerUser? user;
  final bool isBusy;
  final bool sessionRestoreFailed;
  final String? errorMessage;

  bool get isAuthenticated => status == AuthStatus.authenticated && user != null;

  AuthState copyWith({
    AuthStatus? status,
    CustomerUser? user,
    bool? isBusy,
    bool? sessionRestoreFailed,
    String? errorMessage,
    bool clearError = false,
  }) {
    return AuthState(
      status: status ?? this.status,
      user: user ?? this.user,
      isBusy: isBusy ?? this.isBusy,
      sessionRestoreFailed: sessionRestoreFailed ?? this.sessionRestoreFailed,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

final authControllerProvider = NotifierProvider<AuthController, AuthState>(AuthController.new);

class AuthController extends Notifier<AuthState> {
  @override
  AuthState build() {
    ref.listen<int>(sessionExpiredSignalProvider, (prev, next) {
      if (prev != null && next > prev) {
        state = const AuthState.unauthenticated(errorMessage: 'Your session expired. Please sign in again.');
      }
    });
    Future.microtask(restoreSession);
    return const AuthState.unknown();
  }

  Future<void> restoreSession() async {
    if (state.status == AuthStatus.unknown && state.sessionRestoreFailed) {
      state = const AuthState.unknown();
    }
    final repo = ref.read(authRepositoryProvider);
    final result = await repo.restoreSession();
    switch (result.status) {
      case SessionRestoreStatus.authenticated:
        state = AuthState.authenticated(result.user!);
      case SessionRestoreStatus.unauthenticated:
        state = const AuthState.unauthenticated();
      case SessionRestoreStatus.transientFailure:
        state = AuthState.unknown(
          sessionRestoreFailed: true,
          errorMessage: result.errorMessage,
        );
    }
  }

  Future<OtpRequestResult> requestOtp(String phone) async {
    state = state.copyWith(isBusy: true, clearError: true);
    try {
      final result = await ref.read(authRepositoryProvider).requestOtp(phone: phone);
      state = state.copyWith(isBusy: false);
      return result;
    } catch (e) {
      state = state.copyWith(isBusy: false, errorMessage: e.toString());
      rethrow;
    }
  }

  Future<AuthSession> verifyOtp({
    required String phone,
    required String otp,
    String? name,
  }) async {
    state = state.copyWith(isBusy: true, clearError: true);
    try {
      final session = await ref.read(authRepositoryProvider).verifyOtp(
            phone: phone,
            otp: otp,
            name: name,
          );
      state = AuthState.authenticated(session.user);
      return session;
    } catch (e) {
      state = state.copyWith(isBusy: false, errorMessage: e.toString());
      rethrow;
    }
  }

  void updateUser(CustomerUser user) {
    state = AuthState.authenticated(user);
  }

  Future<void> logout() async {
    state = state.copyWith(isBusy: true, clearError: true);
    await ref.read(authRepositoryProvider).logout();
    state = const AuthState.unauthenticated();
  }
}
