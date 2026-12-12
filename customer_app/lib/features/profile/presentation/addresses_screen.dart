import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/theme/app_theme.dart';
import '../../../shared/widgets/app_states.dart';
import '../data/profile_repository.dart';
import '../domain/address_model.dart';
import 'profile_controller.dart';

class LocationFetchException implements Exception {
  const LocationFetchException(this.message);
  final String message;

  @override
  String toString() => message;
}

typedef CurrentLocationFetcher = Future<({double lat, double lng})> Function();

final currentLocationFetcherProvider = Provider<CurrentLocationFetcher>((ref) {
  return _defaultFetchCurrentLocation;
});

Future<({double lat, double lng})> _defaultFetchCurrentLocation() async {
  final serviceEnabled = await Geolocator.isLocationServiceEnabled();
  if (!serviceEnabled) {
    throw const LocationFetchException('Location services disabled; enter address manually.');
  }
  var perm = await Geolocator.checkPermission();
  if (perm == LocationPermission.denied) {
    perm = await Geolocator.requestPermission();
  }
  if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
    throw const LocationFetchException('Location permission denied; enter address manually.');
  }
  final pos = await Geolocator.getCurrentPosition();
  return (lat: pos.latitude, lng: pos.longitude);
}

class AddressesScreen extends ConsumerWidget {
  const AddressesScreen({super.key});

  Future<void> _openAddAddressSheet(BuildContext context) async {
    await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (_) => const AddAddressFormSheet(),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final addressesAsync = ref.watch(addressesProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Saved Addresses')),
      floatingActionButton: FloatingActionButton.extended(
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
        onPressed: () => _openAddAddressSheet(context),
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
              onAction: () => _openAddAddressSheet(context),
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

class AddAddressFormSheet extends ConsumerStatefulWidget {
  const AddAddressFormSheet({super.key});

  @override
  ConsumerState<AddAddressFormSheet> createState() => _AddAddressFormSheetState();
}

class _AddAddressFormSheetState extends ConsumerState<AddAddressFormSheet> {
  final _formKey = GlobalKey<FormState>();
  final _nameCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _line1Ctrl = TextEditingController();
  final _line2Ctrl = TextEditingController();
  final _landmarkCtrl = TextEditingController();
  final _cityCtrl = TextEditingController();
  final _stateCtrl = TextEditingController();
  final _postalCtrl = TextEditingController();
  final _latCtrl = TextEditingController();
  final _lngCtrl = TextEditingController();

  String _label = 'Home';
  bool _isDefault = true;
  bool _locating = false;
  bool _saving = false;
  String? _statusMessage;
  String? _attribution;

  @override
  void dispose() {
    _nameCtrl.dispose();
    _phoneCtrl.dispose();
    _line1Ctrl.dispose();
    _line2Ctrl.dispose();
    _landmarkCtrl.dispose();
    _cityCtrl.dispose();
    _stateCtrl.dispose();
    _postalCtrl.dispose();
    _latCtrl.dispose();
    _lngCtrl.dispose();
    super.dispose();
  }

  bool _hasConflictingExistingAddress(ReverseGeocodeResult result) {
    final pairs = [
      (_line1Ctrl.text.trim(), result.line1),
      (_line2Ctrl.text.trim(), result.line2),
      (_landmarkCtrl.text.trim(), result.landmark),
      (_cityCtrl.text.trim(), result.city),
      (_stateCtrl.text.trim(), result.state),
      (_postalCtrl.text.trim(), result.postalCode),
    ];
    return pairs.any(
      (pair) => pair.$1.isNotEmpty && pair.$2.isNotEmpty && pair.$1 != pair.$2,
    );
  }

  void _applyReverseGeocode(
    ReverseGeocodeResult result, {
    required bool overwriteExisting,
  }) {
    final pairs = [
      (_line1Ctrl, result.line1),
      (_line2Ctrl, result.line2),
      (_landmarkCtrl, result.landmark),
      (_cityCtrl, result.city),
      (_stateCtrl, result.state),
      (_postalCtrl, result.postalCode),
    ];
    for (final (ctrl, value) in pairs) {
      if (value.isNotEmpty && (overwriteExisting || ctrl.text.trim().isEmpty)) {
        ctrl.text = value;
      }
    }
  }

  Future<void> _useCurrentLocation() async {
    if (_locating || _saving) return;
    setState(() {
      _locating = true;
      _statusMessage = null;
      _attribution = null;
    });

    try {
      final coords = await ref.read(currentLocationFetcherProvider)();
      if (!mounted) return;
      _latCtrl.text = coords.lat.toStringAsFixed(6);
      _lngCtrl.text = coords.lng.toStringAsFixed(6);

      String statusMessage;
      String? attribution;
      try {
        final result = await ref
            .read(profileRepositoryProvider)
            .reverseGeocode(lat: coords.lat, lng: coords.lng);
        if (!mounted) return;

        var overwriteExisting = true;
        if (_hasConflictingExistingAddress(result)) {
          setState(() => _locating = false);
          final confirmed = await showDialog<bool>(
            context: context,
            builder: (dialogContext) => AlertDialog(
              title: const Text('Replace existing address?'),
              content: const Text(
                'You have already entered address details. Do you want to replace them with the detected address or only fill empty fields?',
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.of(dialogContext).pop(false),
                  child: const Text('Keep Existing'),
                ),
                FilledButton(
                  onPressed: () => Navigator.of(dialogContext).pop(true),
                  child: const Text('Replace'),
                ),
              ],
            ),
          );
          if (!mounted) return;
          overwriteExisting = confirmed ?? false;
        }

        _applyReverseGeocode(result, overwriteExisting: overwriteExisting);
        attribution = result.attribution.isNotEmpty ? result.attribution : null;

        if (!result.hasAnyReadableField) {
          statusMessage =
              'Coordinates pinned; no readable address found. Enter address details manually.';
        } else if (result.isIncomplete) {
          statusMessage =
              'Address partially filled from location. Please complete any missing fields.';
        } else {
          statusMessage =
              'Address filled from current location. Review or edit if needed.';
        }
      } on ApiException catch (e) {
        if (!mounted) return;
        if (e.code == 'GEOCODING_RATE_LIMITED' || e.statusCode == 429) {
          statusMessage =
              'Coordinates pinned; address lookup is busy. Enter address details manually.';
        } else if (e.code == 'MAPS_NOT_CONFIGURED' ||
            e.code == 'GEOCODING_UNAVAILABLE' ||
            e.statusCode == 503) {
          statusMessage =
              'Coordinates pinned; address lookup unavailable. Enter address details manually.';
        } else if (e.code == 'NOT_FOUND' || e.statusCode == 404) {
          statusMessage =
              'Coordinates pinned; no address found for this spot. Enter address details manually.';
        } else {
          statusMessage =
              'Coordinates pinned; could not fetch address (${e.message}). Enter address details manually.';
        }
      } catch (_) {
        if (!mounted) return;
        statusMessage =
            'Coordinates pinned; could not fetch address. Enter address details manually.';
      }

      if (!mounted) return;
      setState(() {
        _locating = false;
        _statusMessage = statusMessage;
        _attribution = attribution;
      });
    } on LocationFetchException catch (e) {
      if (!mounted) return;
      setState(() {
        _locating = false;
        _statusMessage = e.message;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _locating = false;
        _statusMessage = 'Unable to read GPS; enter address manually.';
      });
    }
  }

  Future<void> _saveAddress() async {
    if (_saving) return;
    if (!_formKey.currentState!.validate()) return;

    setState(() {
      _saving = true;
      _statusMessage = null;
    });

    final lat = double.tryParse(_latCtrl.text.trim());
    final lng = double.tryParse(_lngCtrl.text.trim());
    final location = (lat != null && lng != null) ? AddressLocation(lat: lat, lng: lng) : null;

    try {
      await ref.read(profileRepositoryProvider).createAddress(
            label: _label,
            recipientName: _nameCtrl.text,
            phone: _phoneCtrl.text,
            line1: _line1Ctrl.text,
            line2: _line2Ctrl.text,
            landmark: _landmarkCtrl.text,
            city: _cityCtrl.text,
            state: _stateCtrl.text,
            postalCode: _postalCtrl.text,
            location: location,
            isDefault: _isDefault,
          );
      ref.invalidate(addressesProvider);
      if (!mounted) return;
      Navigator.of(context).pop(true);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _statusMessage = 'Failed to save: $e';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final config = ref.watch(appConfigProvider);

    return Padding(
      padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(context).viewInsets.bottom + 20),
      child: SingleChildScrollView(
        child: Form(
          key: _formKey,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Add Delivery Address',
                style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 6),
              Text(
                config.hasGoogleMapsKey
                    ? 'Google Maps key configured: pin coordinates or enter manually.'
                    : 'Manual address mode active (works without Google Maps credentials). Coordinates are optional.',
                style: Theme.of(context).textTheme.bodySmall?.copyWith(color: AppColors.textSecondary),
              ),
              const SizedBox(height: 14),
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'Home', label: Text('Home')),
                  ButtonSegment(value: 'Work', label: Text('Work')),
                  ButtonSegment(value: 'Other', label: Text('Other')),
                ],
                selected: {_label},
                onSelectionChanged: (sel) => setState(() => _label = sel.first),
              ),
              const SizedBox(height: 12),
              TextFormField(
                controller: _nameCtrl,
                decoration: const InputDecoration(labelText: 'Recipient Name'),
                validator: (v) => (v == null || v.trim().length < 2) ? 'Required' : null,
              ),
              const SizedBox(height: 10),
              TextFormField(
                controller: _phoneCtrl,
                keyboardType: TextInputType.phone,
                decoration: const InputDecoration(labelText: 'Phone Number'),
                validator: (v) => (v == null || v.trim().length < 8) ? 'Valid phone required' : null,
              ),
              const SizedBox(height: 10),
              TextFormField(
                controller: _line1Ctrl,
                decoration: const InputDecoration(labelText: 'House / Flat / Street (Line 1)'),
                validator: (v) => (v == null || v.trim().length < 3) ? 'Required' : null,
              ),
              const SizedBox(height: 10),
              TextFormField(
                controller: _line2Ctrl,
                decoration: const InputDecoration(labelText: 'Area / Colony (Optional)'),
              ),
              const SizedBox(height: 10),
              TextFormField(
                controller: _landmarkCtrl,
                decoration: const InputDecoration(labelText: 'Landmark (Optional)'),
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: TextFormField(
                      controller: _cityCtrl,
                      decoration: const InputDecoration(labelText: 'City'),
                      validator: (v) => (v == null || v.trim().length < 2) ? 'Required' : null,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: TextFormField(
                      controller: _stateCtrl,
                      decoration: const InputDecoration(labelText: 'State'),
                      validator: (v) => (v == null || v.trim().length < 2) ? 'Required' : null,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              TextFormField(
                controller: _postalCtrl,
                decoration: const InputDecoration(labelText: 'Postal Code'),
                validator: (v) => (v == null || v.trim().length < 4) ? 'Required' : null,
              ),
              const SizedBox(height: 10),
              OutlinedButton.icon(
                onPressed: _locating ? null : _useCurrentLocation,
                icon: _locating
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.my_location_rounded),
                label: Text(_locating ? 'Getting Location...' : 'Use Current Location (Optional)'),
              ),
              if (_statusMessage != null) ...[
                const SizedBox(height: 8),
                Text(
                  _statusMessage!,
                  style: const TextStyle(fontSize: 12, color: AppColors.textSecondary),
                ),
              ],
              if (_attribution != null) ...[
                const SizedBox(height: 4),
                Text(
                  _attribution!,
                  style: const TextStyle(fontSize: 11, color: AppColors.textSecondary),
                ),
              ],
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: TextFormField(
                      controller: _latCtrl,
                      keyboardType: const TextInputType.numberWithOptions(decimal: true, signed: true),
                      decoration: const InputDecoration(labelText: 'Lat (Optional)'),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: TextFormField(
                      controller: _lngCtrl,
                      keyboardType: const TextInputType.numberWithOptions(decimal: true, signed: true),
                      decoration: const InputDecoration(labelText: 'Lng (Optional)'),
                    ),
                  ),
                ],
              ),
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                value: _isDefault,
                onChanged: (val) => setState(() => _isDefault = val ?? false),
                title: const Text('Set as default delivery address'),
              ),
              const SizedBox(height: 8),
              FilledButton(
                onPressed: _saving ? null : _saveAddress,
                child: _saving
                    ? const SizedBox(
                        width: 20,
                        height: 20,
                        child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                      )
                    : const Text('Save Address'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
