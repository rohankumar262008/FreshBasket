import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';

import '../../../core/network/api_exception.dart';
import '../../../core/theme/app_theme.dart';
import '../../../shared/widgets/app_states.dart';
import '../../auth/domain/auth_models.dart';
import '../../auth/presentation/auth_controller.dart';
import '../data/profile_repository.dart';

const int _maxAvatarBytes = 5 * 1024 * 1024;

class ProfilePhotoException implements Exception {
  const ProfilePhotoException(this.message);
  final String message;

  @override
  String toString() => message;
}

class PickedAvatarImage {
  const PickedAvatarImage({
    required this.bytes,
    required this.filename,
    required this.mimeType,
  });

  final Uint8List bytes;
  final String filename;
  final String mimeType;
}

typedef ProfileImagePicker = Future<PickedAvatarImage?> Function();

String _inferImageMimeType(String filename) {
  final lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return '';
}

final profileImagePickerProvider = Provider<ProfileImagePicker>((ref) {
  return () async {
    try {
      final picker = ImagePicker();
      final picked = await picker.pickImage(
        source: ImageSource.gallery,
        maxWidth: 1024,
        maxHeight: 1024,
        imageQuality: 85,
      );
      if (picked == null) return null;

      final bytes = await picked.readAsBytes();
      final filename = picked.name.trim().isNotEmpty ? picked.name.trim() : 'avatar.jpg';
      final mimeType = _inferImageMimeType(filename);
      if (mimeType.isEmpty) {
        throw const ProfilePhotoException('Only JPEG, PNG, and WebP images are supported.');
      }
      return PickedAvatarImage(bytes: bytes, filename: filename, mimeType: mimeType);
    } on PlatformException catch (err) {
      final code = err.code.toLowerCase();
      if (code.contains('permission') || code.contains('access_denied')) {
        throw const ProfilePhotoException(
          'Gallery permission denied. Allow photo access in app settings and try again.',
        );
      }
      throw ProfilePhotoException(err.message ?? 'Unable to open photo gallery.');
    }
  };
});

class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});

  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> {
  bool _avatarBusy = false;

  void _showSnack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..clearSnackBars()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _onAvatarTapped(CustomerUser user) async {
    if (_avatarBusy) return;

    final action = await showModalBottomSheet<String>(
      context: context,
      builder: (sheetCtx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.photo_library_outlined, color: AppColors.primary),
              title: Text(user.avatarUrl.isEmpty ? 'Upload Profile Photo' : 'Change Profile Photo'),
              subtitle: const Text('Choose JPEG, PNG, or WebP from gallery (max 5 MB)'),
              onTap: () => Navigator.pop(sheetCtx, 'pick'),
            ),
            if (user.avatarUrl.isNotEmpty)
              ListTile(
                leading: const Icon(Icons.delete_outline, color: AppColors.error),
                title: const Text('Remove Profile Photo', style: TextStyle(color: AppColors.error)),
                onTap: () => Navigator.pop(sheetCtx, 'remove'),
              ),
          ],
        ),
      ),
    );

    if (!mounted || action == null) return;
    if (action == 'pick') {
      await _pickPreviewAndUpload();
    } else if (action == 'remove') {
      await _removeAvatar();
    }
  }

  Future<void> _pickPreviewAndUpload() async {
    PickedAvatarImage? picked;
    try {
      picked = await ref.read(profileImagePickerProvider)();
    } on ProfilePhotoException catch (e) {
      _showSnack(e.message);
      return;
    } catch (_) {
      _showSnack('Unable to select image from gallery.');
      return;
    }

    if (!mounted || picked == null) return;

    if (picked.bytes.isEmpty || picked.bytes.lengthInBytes > _maxAvatarBytes) {
      _showSnack('Profile photo must be between 1 byte and 5 MB.');
      return;
    }
    if (!const ['image/jpeg', 'image/png', 'image/webp'].contains(picked.mimeType)) {
      _showSnack('Only JPEG, PNG, and WebP images are supported.');
      return;
    }

    final sizeKb = (picked.bytes.lengthInBytes / 1024).toStringAsFixed(1);
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogCtx) => AlertDialog(
        title: const Text('Preview Profile Photo'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ClipOval(
              child: Image.memory(
                picked!.bytes,
                width: 120,
                height: 120,
                fit: BoxFit.cover,
              ),
            ),
            const SizedBox(height: 12),
            Text(
              '${picked.filename} ($sizeKb KB)',
              style: const TextStyle(fontSize: 12, color: AppColors.textSecondary),
              textAlign: TextAlign.center,
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogCtx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialogCtx, true),
            child: const Text('Save Photo'),
          ),
        ],
      ),
    );

    if (!mounted || confirmed != true) return;

    setState(() => _avatarBusy = true);
    try {
      final updated = await ref.read(profileRepositoryProvider).uploadProfilePhoto(
            bytes: picked.bytes,
            filename: picked.filename,
            mimeType: picked.mimeType,
          );
      if (!mounted) return;
      ref.read(authControllerProvider.notifier).updateUser(updated);
      _showSnack('Profile photo updated');
    } on ApiException catch (e) {
      if (e.code == 'CLOUDINARY_NOT_CONFIGURED' || e.statusCode == 503) {
        _showSnack('Photo upload is temporarily unavailable on the server.');
      } else {
        _showSnack('Failed to upload photo: ${e.message}');
      }
    } catch (_) {
      _showSnack('Failed to upload profile photo. Check your connection and try again.');
    } finally {
      if (mounted) setState(() => _avatarBusy = false);
    }
  }

  Future<void> _removeAvatar() async {
    setState(() => _avatarBusy = true);
    try {
      final updated = await ref.read(profileRepositoryProvider).removeProfilePhoto();
      if (!mounted) return;
      ref.read(authControllerProvider.notifier).updateUser(updated);
      _showSnack('Profile photo removed');
    } on ApiException catch (e) {
      _showSnack('Failed to remove photo: ${e.message}');
    } catch (_) {
      _showSnack('Failed to remove profile photo. Please try again.');
    } finally {
      if (mounted) setState(() => _avatarBusy = false);
    }
  }

  Future<void> _showEditProfileDialog(BuildContext context) async {
    final user = ref.read(authControllerProvider).user;
    if (user == null) return;

    final nameCtrl = TextEditingController(text: user.name);
    final emailCtrl = TextEditingController(text: user.email);

    final saved = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Edit Profile'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: nameCtrl,
              decoration: const InputDecoration(labelText: 'Full Name'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: emailCtrl,
              keyboardType: TextInputType.emailAddress,
              decoration: const InputDecoration(labelText: 'Email Address'),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Save')),
        ],
      ),
    );

    if (saved == true) {
      try {
        final updated = await ref.read(profileRepositoryProvider).updateProfile(
              name: nameCtrl.text,
              email: emailCtrl.text,
            );
        ref.read(authControllerProvider.notifier).updateUser(updated);
        _showSnack('Profile updated');
      } catch (e) {
        _showSnack('Failed to update profile: $e');
      }
    }

    nameCtrl.dispose();
    emailCtrl.dispose();
  }

  void _showInfoDialog(BuildContext context, String title, String content) {
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: Text(content),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final user = authState.user;

    return Scaffold(
      appBar: AppBar(title: const Text('My Account', style: TextStyle(fontWeight: FontWeight.w800))),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (authState.status == AuthStatus.unknown)
            if (authState.sessionRestoreFailed)
              SizedBox(
                height: 280,
                child: AppErrorView(
                  message: authState.errorMessage ??
                      'Unable to restore your session. Please check your connection and try again.',
                  onRetry: () => ref.read(authControllerProvider.notifier).restoreSession(),
                ),
              )
            else
              const SizedBox(
                height: 240,
                child: AppLoadingView(message: 'Restoring your session...'),
              )
          else if (!authState.isAuthenticated || user == null)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Icon(Icons.person_outline, size: 48, color: AppColors.primary),
                    const SizedBox(height: 12),
                    Text(
                      'Sign in to FreshBasket',
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Manage your profile and saved delivery addresses.',
                      textAlign: TextAlign.center,
                      style: Theme.of(context)
                          .textTheme
                          .bodyMedium
                          ?.copyWith(color: AppColors.textSecondary),
                    ),
                    const SizedBox(height: 16),
                    FilledButton(
                      onPressed: () => context.push('/login'),
                      child: const Text('Sign In with Mobile OTP'),
                    ),
                  ],
                ),
              ),
            )
          else ...[
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Row(
                  children: [
                    InkWell(
                      key: const Key('profile_avatar_tap'),
                      borderRadius: BorderRadius.circular(32),
                      onTap: _avatarBusy ? null : () => _onAvatarTapped(user),
                      child: Stack(
                        clipBehavior: Clip.none,
                        children: [
                          CircleAvatar(
                            radius: 30,
                            backgroundColor: AppColors.primarySoft,
                            backgroundImage: user.avatarUrl.isNotEmpty
                                ? NetworkImage(user.avatarUrl)
                                : null,
                            onBackgroundImageError:
                                user.avatarUrl.isNotEmpty ? (_, _) {} : null,
                            child: _avatarBusy
                                ? const SizedBox(
                                    width: 22,
                                    height: 22,
                                    child: CircularProgressIndicator(strokeWidth: 2),
                                  )
                                : user.avatarUrl.isEmpty
                                    ? const Icon(Icons.person, color: AppColors.primary, size: 30)
                                    : null,
                          ),
                          Positioned(
                            right: -2,
                            bottom: -2,
                            child: Container(
                              padding: const EdgeInsets.all(4),
                              decoration: BoxDecoration(
                                color: AppColors.primary,
                                shape: BoxShape.circle,
                                border: Border.all(color: Colors.white, width: 1.5),
                              ),
                              child: const Icon(
                                Icons.camera_alt,
                                size: 12,
                                color: Colors.white,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            user.displayName,
                            style: Theme.of(context)
                                .textTheme
                                .titleMedium
                                ?.copyWith(fontWeight: FontWeight.w800),
                          ),
                          const SizedBox(height: 2),
                          Text(user.phone, style: const TextStyle(color: AppColors.textSecondary)),
                          if (user.email.isNotEmpty)
                            Text(user.email, style: const TextStyle(color: AppColors.textSecondary)),
                        ],
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.edit_outlined),
                      tooltip: 'Edit Profile',
                      onPressed: () => _showEditProfileDialog(context),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),
            Card(
              child: Column(
                children: [
                  ListTile(
                    leading: const Icon(Icons.location_on_outlined, color: AppColors.primary),
                    title: const Text('Delivery Addresses', style: TextStyle(fontWeight: FontWeight.w600)),
                    subtitle: const Text('Add or manage manual & map-pinned addresses'),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/addresses'),
                  ),
                  const Divider(height: 1),
                  ListTile(
                    leading: const Icon(Icons.notifications_outlined, color: AppColors.primary),
                    title: const Text('Notifications', style: TextStyle(fontWeight: FontWeight.w600)),
                    subtitle: const Text('Order updates, offers, and read receipts'),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/notifications'),
                  ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 12),
          Card(
            child: Column(
              children: [
                ListTile(
                  leading: const Icon(Icons.support_agent_outlined, color: AppColors.primary),
                  title: const Text('Customer Support'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => _showInfoDialog(
                    context,
                    'Customer Support',
                    'Need help with your account or groceries? Email support@freshbasket.local.',
                  ),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.privacy_tip_outlined, color: AppColors.primary),
                  title: const Text('Privacy Policy'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => _showInfoDialog(
                    context,
                    'Privacy Policy',
                    'FreshBasket collects only your phone number, profile details, and delivery addresses to fulfill grocery deliveries securely.',
                  ),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.description_outlined, color: AppColors.primary),
                  title: const Text('Terms & Conditions'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => _showInfoDialog(
                    context,
                    'Terms & Conditions',
                    'Product availability and prices are verified server-side at checkout.',
                  ),
                ),
              ],
            ),
          ),
          if (authState.isAuthenticated) ...[
            const SizedBox(height: 20),
            OutlinedButton.icon(
              onPressed: authState.isBusy
                  ? null
                  : () async {
                      await ref.read(authControllerProvider.notifier).logout();
                      _showSnack('Signed out');
                    },
              icon: const Icon(Icons.logout, color: AppColors.error),
              label: const Text('Sign Out', style: TextStyle(color: AppColors.error)),
            ),
          ],
        ],
      ),
    );
  }
}
