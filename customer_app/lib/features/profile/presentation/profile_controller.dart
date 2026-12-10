import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../auth/presentation/auth_controller.dart';
import '../data/profile_repository.dart';
import '../domain/address_model.dart';

final addressesProvider = FutureProvider<List<CustomerAddress>>((ref) async {
  final authState = ref.watch(authControllerProvider);
  if (!authState.isAuthenticated) {
    return const [];
  }
  return ref.watch(profileRepositoryProvider).listAddresses();
});
