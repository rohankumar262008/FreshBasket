import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/theme/app_theme.dart';
import '../../../shared/widgets/app_states.dart';
import '../data/profile_repository.dart';
import '../domain/address_model.dart';
import 'profile_controller.dart';

class AddressesScreen extends ConsumerWidget {
  const AddressesScreen({super.key});

  Future<void> _openAddAddressSheet(BuildContext context, WidgetRef ref) async {
    final config = ref.read(appConfigProvider);
    final formKey = GlobalKey<FormState>();
    String label = 'Home';
    bool isDefault = true;
    final nameCtrl = TextEditingController();
    final phoneCtrl = TextEditingController();
    final line1Ctrl = TextEditingController();
    final line2Ctrl = TextEditingController();
    final landmarkCtrl = TextEditingController();
    final cityCtrl = TextEditingController();
    final stateCtrl = TextEditingController();
    final postalCtrl = TextEditingController();
    final latCtrl = TextEditingController();
    final lngCtrl = TextEditingController();

    final created = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            return Padding(
              padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 20),
              child: SingleChildScrollView(
                child: Form(
                  key: formKey,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(
                        'Add Delivery Address',
                        style: Theme.of(ctx).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        config.hasGoogleMapsKey
                            ? 'Google Maps key configured: pin coordinates or enter manually.'
                            : 'Manual address mode active (works without Google Maps credentials). Coordinates are optional.',
                        style: Theme.of(ctx)
                            .textTheme
                            .bodySmall
                            ?.copyWith(color: AppColors.textSecondary),
                      ),
                      const SizedBox(height: 14),
                      SegmentedButton<String>(
                        segments: const [
                          ButtonSegment(value: 'Home', label: Text('Home')),
                          ButtonSegment(value: 'Work', label: Text('Work')),
                          ButtonSegment(value: 'Other', label: Text('Other')),
                        ],
                        selected: {label},
                        onSelectionChanged: (sel) => setModalState(() => label = sel.first),
                      ),
                      const SizedBox(height: 12),
                      TextFormField(
                        controller: nameCtrl,
                        decoration: const InputDecoration(labelText: 'Recipient Name'),
                        validator: (v) => (v == null || v.trim().length < 2) ? 'Required' : null,
                      ),
                      const SizedBox(height: 10),
                      TextFormField(
                        controller: phoneCtrl,
                        keyboardType: TextInputType.phone,
                        decoration: const InputDecoration(labelText: 'Phone Number'),
                        validator: (v) => (v == null || v.trim().length < 8) ? 'Valid phone required' : null,
                      ),
                      const SizedBox(height: 10),
                      TextFormField(
                        controller: line1Ctrl,
                        decoration: const InputDecoration(labelText: 'House / Flat / Street (Line 1)'),
                        validator: (v) => (v == null || v.trim().length < 3) ? 'Required' : null,
                      ),
                      const SizedBox(height: 10),
                      TextFormField(
                        controller: line2Ctrl,
                        decoration: const InputDecoration(labelText: 'Area / Colony (Optional)'),
                      ),
                      const SizedBox(height: 10),
                      TextFormField(
                        controller: landmarkCtrl,
                        decoration: const InputDecoration(labelText: 'Landmark (Optional)'),
                      ),
                      const SizedBox(height: 10),
                      OutlinedButton.icon(
                        onPressed: () async {
                          try {
                            final serviceEnabled = await Geolocator.isLocationServiceEnabled();
                            if (!serviceEnabled) {
                              if (ctx.mounted) {
                                ScaffoldMessenger.of(ctx).showSnackBar(
                                  const SnackBar(content: Text('Location services disabled; enter address manually.')),
                                );
                              }
                              return;
                            }
                            var perm = await Geolocator.checkPermission();
                            if (perm == LocationPermission.denied) {
                              perm = await Geolocator.requestPermission();
                            }
                            if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
                              if (ctx.mounted) {
                                ScaffoldMessenger.of(ctx).showSnackBar(
                                  const SnackBar(content: Text('Location permission denied; enter address manually.')),
                                );
                              }
                              return;
                            }
                            final pos = await Geolocator.getCurrentPosition();
                            latCtrl.text = pos.latitude.toStringAsFixed(6);
                            lngCtrl.text = pos.longitude.toStringAsFixed(6);
                            setModalState(() {});
                          } catch (_) {
                            if (ctx.mounted) {
                              ScaffoldMessenger.of(ctx).showSnackBar(
                                const SnackBar(content: Text('Unable to read GPS; enter address manually.')),
                              );
                            }
                          }
                        },
                        icon: const Icon(Icons.my_location_rounded),
                        label: const Text('Use Current Location (Optional)'),
                      ),
                      const SizedBox(height: 10),
                      Row(
                        children: [
                          Expanded(
                            child: TextFormField(
                              controller: cityCtrl,
                              decoration: const InputDecoration(labelText: 'City'),
                              validator: (v) => (v == null || v.trim().length < 2) ? 'Required' : null,
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: TextFormField(
                              controller: stateCtrl,
                              decoration: const InputDecoration(labelText: 'State'),
                              validator: (v) => (v == null || v.trim().length < 2) ? 'Required' : null,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      TextFormField(
                        controller: postalCtrl,
                        decoration: const InputDecoration(labelText: 'Postal Code'),
                        validator: (v) => (v == null || v.trim().length < 4) ? 'Required' : null,
                      ),
                      const SizedBox(height: 10),
                      OutlinedButton.icon(
                        onPressed: () async {
                          try {
                            final serviceEnabled = await Geolocator.isLocationServiceEnabled();
                            if (!serviceEnabled) {
                              if (ctx.mounted) {
                                ScaffoldMessenger.of(ctx).showSnackBar(
                                  const SnackBar(content: Text('Location services disabled; enter address manually.')),
                                );
                              }
                              return;
                            }
                            var perm = await Geolocator.checkPermission();
                            if (perm == LocationPermission.denied) {
                              perm = await Geolocator.requestPermission();
                            }
                            if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
                              if (ctx.mounted) {
                                ScaffoldMessenger.of(ctx).showSnackBar(
                                  const SnackBar(content: Text('Location permission denied; enter address manually.')),
                                );
                              }
                              return;
                            }
                            final pos = await Geolocator.getCurrentPosition();
                            latCtrl.text = pos.latitude.toStringAsFixed(6);
                            lngCtrl.text = pos.longitude.toStringAsFixed(6);
                            setModalState(() {});
                          } catch (_) {
                            if (ctx.mounted) {
                              ScaffoldMessenger.of(ctx).showSnackBar(
                                const SnackBar(content: Text('Unable to read GPS; enter address manually.')),
                              );
                            }
                          }
                        },
                        icon: const Icon(Icons.my_location_rounded),
                        label: const Text('Use Current Location (Optional)'),
                      ),
                      const SizedBox(height: 10),
                      Row(
                        children: [
                          Expanded(
                            child: TextFormField(
                              controller: latCtrl,
                              keyboardType: const TextInputType.numberWithOptions(decimal: true, signed: true),
                              decoration: const InputDecoration(labelText: 'Lat (Optional)'),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: TextFormField(
                              controller: lngCtrl,
                              keyboardType: const TextInputType.numberWithOptions(decimal: true, signed: true),
                              decoration: const InputDecoration(labelText: 'Lng (Optional)'),
                            ),
                          ),
                        ],
                      ),
                      CheckboxListTile(
                        contentPadding: EdgeInsets.zero,
                        value: isDefault,
                        onChanged: (val) => setModalState(() => isDefault = val ?? false),
                        title: const Text('Set as default delivery address'),
                      ),
                      const SizedBox(height: 8),
                      FilledButton(
                        onPressed: () {
                          if (formKey.currentState!.validate()) {
                            Navigator.pop(ctx, true);
                          }
                        },
                        child: const Text('Save Address'),
                      ),
                    ],
                  ),
                ),
              ),
            );
          },
        );
      },
    );

    if (created == true) {
      final lat = double.tryParse(latCtrl.text.trim());
      final lng = double.tryParse(lngCtrl.text.trim());
      final location = (lat != null && lng != null) ? AddressLocation(lat: lat, lng: lng) : null;

      try {
        await ref.read(profileRepositoryProvider).createAddress(
              label: label,
              recipientName: nameCtrl.text,
              phone: phoneCtrl.text,
              line1: line1Ctrl.text,
              line2: line2Ctrl.text,
              landmark: landmarkCtrl.text,
              city: cityCtrl.text,
              state: stateCtrl.text,
              postalCode: postalCtrl.text,
              location: location,
              isDefault: isDefault,
            );
        ref.invalidate(addressesProvider);
      } catch (e) {
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed to save: $e')));
        }
      }
    }

    nameCtrl.dispose();
    phoneCtrl.dispose();
    line1Ctrl.dispose();
    line2Ctrl.dispose();
    landmarkCtrl.dispose();
    cityCtrl.dispose();
    stateCtrl.dispose();
    postalCtrl.dispose();
    latCtrl.dispose();
    lngCtrl.dispose();
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final addressesAsync = ref.watch(addressesProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Saved Addresses')),
      floatingActionButton: FloatingActionButton.extended(
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
        onPressed: () => _openAddAddressSheet(context, ref),
        icon: const Icon(Icons.add),
        label: const Text('Add Address'),
      ),
      body: addressesAsync.when(
        loading: () => const AppLoadingView(message: 'Loading saved addresses...'),
        error: (err, _) => AppErrorView(
          message: err.toString(),
          onRetry: () => ref.invalidate(addressesProvider),
        ),
        data: (addresses) {
          if (addresses.isEmpty) {
            return AppEmptyView(
              icon: Icons.location_off_outlined,
              title: 'No saved addresses yet',
              subtitle: 'Add a delivery address manually or with map coordinates.',
              actionLabel: 'Add Address',
              onAction: () => _openAddAddressSheet(context, ref),
            );
          }

          return ListView.separated(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 88),
            itemCount: addresses.length,
            separatorBuilder: (_, _) => const SizedBox(height: 12),
            itemBuilder: (context, index) {
              final addr = addresses[index];
              return Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Chip(
                            label: Text(addr.label),
                            backgroundColor: addr.isDefault ? AppColors.primarySoft : null,
                          ),
                          if (addr.isDefault) ...[
                            const SizedBox(width: 8),
                            const Text(
                              'Default',
                              style: TextStyle(color: AppColors.primary, fontWeight: FontWeight.w700),
                            ),
                          ],
                          const Spacer(),
                          if (!addr.isDefault)
                            TextButton(
                              onPressed: () async {
                                await ref.read(profileRepositoryProvider).setDefaultAddress(addr.id);
                                ref.invalidate(addressesProvider);
                              },
                              child: const Text('Make Default'),
                            ),
                          IconButton(
                            icon: const Icon(Icons.delete_outline, color: AppColors.error),
                            onPressed: () async {
                              await ref.read(profileRepositoryProvider).deleteAddress(addr.id);
                              ref.invalidate(addressesProvider);
                            },
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(addr.recipientName, style: const TextStyle(fontWeight: FontWeight.w700)),
                      const SizedBox(height: 2),
                      Text('${addr.line1}${addr.line2.isNotEmpty ? ', ${addr.line2}' : ''}'),
                      Text('${addr.city}, ${addr.state} - ${addr.postalCode}'),
                      Text('Phone: ${addr.phone}', style: const TextStyle(color: AppColors.textSecondary)),
                      if (addr.location != null)
                        Text(
                          'Pinned: ${addr.location!.lat.toStringAsFixed(4)}, ${addr.location!.lng.toStringAsFixed(4)}',
                          style: const TextStyle(color: AppColors.primaryDark, fontSize: 12),
                        ),
                    ],
                  ),
                ),
              );
            },
          );
        },
      ),
    );
  }
}
