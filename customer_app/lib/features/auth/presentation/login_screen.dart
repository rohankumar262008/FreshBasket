import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/app_theme.dart';
import 'auth_controller.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _phoneController = TextEditingController();
  final _nameController = TextEditingController();
  final _otpController = TextEditingController();
  final _formKey = GlobalKey<FormState>();

  bool _otpSent = false;
  int _cooldownSeconds = 0;
  Timer? _timer;
  String? _localError;

  @override
  void dispose() {
    _timer?.cancel();
    _phoneController.dispose();
    _nameController.dispose();
    _otpController.dispose();
    super.dispose();
  }

  void _startCooldown(int seconds) {
    _timer?.cancel();
    setState(() => _cooldownSeconds = seconds);
    _timer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      if (_cooldownSeconds <= 1) {
        timer.cancel();
        setState(() => _cooldownSeconds = 0);
      } else {
        setState(() => _cooldownSeconds -= 1);
      }
    });
  }

  Future<void> _handleRequestOtp() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() => _localError = null);

    try {
      final res = await ref.read(authControllerProvider.notifier).requestOtp(_phoneController.text);
      if (!mounted) return;
      setState(() => _otpSent = true);
      _startCooldown(res.resendAfterSeconds);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('OTP sent. Check your backend console in local dev mode.')),
      );
    } catch (e) {
      if (!mounted) return;
      setState(() => _localError = e.toString());
    }
  }

  Future<void> _handleVerifyOtp() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() => _localError = null);

    try {
      await ref.read(authControllerProvider.notifier).verifyOtp(
            phone: _phoneController.text,
            otp: _otpController.text,
            name: _nameController.text,
          );
      if (!mounted) return;
      context.go('/');
    } catch (e) {
      if (!mounted) return;
      setState(() => _localError = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Sign In')),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Container(
                      padding: const EdgeInsets.all(20),
                      decoration: BoxDecoration(
                        color: AppColors.primarySoft,
                        borderRadius: BorderRadius.circular(18),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Icon(Icons.shopping_bag_rounded, color: AppColors.primary, size: 36),
                          const SizedBox(height: 12),
                          Text(
                            'Welcome to FreshBasket',
                            style: Theme.of(context)
                                .textTheme
                                .headlineSmall
                                ?.copyWith(fontWeight: FontWeight.w800, color: AppColors.primaryDark),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Sign in or register with your mobile number to manage addresses and shop faster.',
                            style: Theme.of(context)
                                .textTheme
                                .bodyMedium
                                ?.copyWith(color: AppColors.textSecondary),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 24),
                    TextFormField(
                      controller: _phoneController,
                      enabled: !_otpSent && !authState.isBusy,
                      keyboardType: TextInputType.phone,
                      decoration: const InputDecoration(
                        labelText: 'Mobile Number',
                        hintText: '10-digit number or +919876543210',
                        prefixIcon: Icon(Icons.phone_android),
                      ),
                      validator: (v) {
                        final val = (v ?? '').trim();
                        if (val.length < 10) return 'Enter a valid mobile number';
                        return null;
                      },
                    ),
                    if (_otpSent) ...[
                      const SizedBox(height: 16),
                      TextFormField(
                        controller: _nameController,
                        enabled: !authState.isBusy,
                        decoration: const InputDecoration(
                          labelText: 'Your Name (optional for new users)',
                          prefixIcon: Icon(Icons.person_outline),
                        ),
                      ),
                      const SizedBox(height: 16),
                      TextFormField(
                        controller: _otpController,
                        enabled: !authState.isBusy,
                        keyboardType: TextInputType.number,
                        maxLength: 6,
                        decoration: const InputDecoration(
                          labelText: '6-Digit OTP',
                          prefixIcon: Icon(Icons.lock_outline),
                        ),
                        validator: (v) {
                          final val = (v ?? '').trim();
                          if (!RegExp(r'^\d{6}$').hasMatch(val)) {
                            return 'Enter the 6-digit OTP';
                          }
                          return null;
                        },
                      ),
                    ],
                    if (_localError != null) ...[
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFEE2E2),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Text(
                          _localError!,
                          style: const TextStyle(color: AppColors.error, fontWeight: FontWeight.w500),
                        ),
                      ),
                    ],
                    const SizedBox(height: 20),
                    if (!_otpSent)
                      FilledButton(
                        onPressed: authState.isBusy ? null : _handleRequestOtp,
                        child: authState.isBusy
                            ? const SizedBox(
                                height: 20,
                                width: 20,
                                child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                              )
                            : const Text('Send OTP'),
                      )
                    else ...[
                      FilledButton(
                        onPressed: authState.isBusy ? null : _handleVerifyOtp,
                        child: authState.isBusy
                            ? const SizedBox(
                                height: 20,
                                width: 20,
                                child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                              )
                            : const Text('Verify & Continue'),
                      ),
                      const SizedBox(height: 12),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          TextButton(
                            onPressed: authState.isBusy
                                ? null
                                : () => setState(() {
                                      _otpSent = false;
                                      _otpController.clear();
                                      _localError = null;
                                    }),
                            child: const Text('Change Number'),
                          ),
                          TextButton(
                            onPressed: (_cooldownSeconds > 0 || authState.isBusy) ? null : _handleRequestOtp,
                            child: Text(
                              _cooldownSeconds > 0 ? 'Resend in ${_cooldownSeconds}s' : 'Resend OTP',
                            ),
                          ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
