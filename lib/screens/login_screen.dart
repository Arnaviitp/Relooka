import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import 'package:relooka/core/app_colors.dart';
import 'package:relooka/core/app_routes.dart';
import 'package:relooka/core/app_theme.dart';
import 'package:relooka/core/validators.dart';
import 'package:relooka/providers/listing_provider.dart';
import 'package:relooka/providers/order_provider.dart';
import 'package:relooka/services/auth_service.dart';
import 'package:relooka/widgets/brand_logo.dart';
import 'package:relooka/widgets/custom_button.dart';
import 'package:relooka/widgets/custom_text_field.dart';
import 'package:relooka/widgets/page_shell.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _contact = TextEditingController();
  final _otp = TextEditingController();

  bool _useEmail = false;
  bool _otpStage = false;
  bool _busy = false;
  String? _error;
  String? _devOtpHint;

  @override
  void dispose() {
    _contact.dispose();
    _otp.dispose();
    super.dispose();
  }

  String? _validateContact(String? value) {
    if (_useEmail) {
      final email = value?.trim() ?? '';
      if (email.isEmpty) return 'Please enter your email address';
      if (!RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(email)) {
        return 'Please enter a valid email address';
      }
      return null;
    }
    return Validators.mobile(value);
  }

  Future<void> _continue() async {
    if (!_formKey.currentState!.validate()) return;
    final auth = context.read<AuthService>();
    setState(() {
      _busy = true;
      _error = null;
      _devOtpHint = null;
    });

    final res = await auth.requestLoginOtp(_contact.text.trim());
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (res.error != null) {
        _error = res.error;
      } else {
        _otpStage = true;
        _devOtpHint = res.devOtp;
      }
    });
  }

  Future<void> _verifyOtp() async {
    final code = _otp.text.trim();
    if (code.length != 6) {
      setState(() => _error = 'Please enter the 6-digit verification code.');
      return;
    }

    final auth = context.read<AuthService>();
    final orders = context.read<OrderProvider>();
    final listings = context.read<ListingProvider>();
    final nav = Navigator.of(context);

    setState(() {
      _busy = true;
      _error = null;
    });

    final err = await auth.verifyLoginOtp(
      emailOrPhone: _contact.text.trim(),
      otp: code,
    );
    if (!mounted) return;

    if (err == null) {
      await Future.wait([
        orders.fetchOrdersAndMethods(),
        listings.fetchMyListings(),
      ]);
      if (!mounted) return;
      setState(() => _busy = false);
      if (nav.canPop()) {
        nav.pop();
      } else {
        nav.pushReplacementNamed(AppRoutes.home);
      }
    } else {
      setState(() {
        _busy = false;
        _error = err;
      });
    }
  }

  Future<void> _demoLogin() async {
    final auth = context.read<AuthService>();
    final orders = context.read<OrderProvider>();
    final listings = context.read<ListingProvider>();
    final nav = Navigator.of(context);

    setState(() {
      _busy = true;
      _error = null;
    });

    final err = await auth.loginWithPassword(
      emailOrPhone: 'ananya@relooka.in',
      password: 'Password123!',
    );
    if (!mounted) return;

    if (err == null) {
      await Future.wait([
        orders.fetchOrdersAndMethods(),
        listings.fetchMyListings(),
      ]);
      if (!mounted) return;
      setState(() => _busy = false);
      if (nav.canPop()) {
        nav.pop();
      } else {
        nav.pushReplacementNamed(AppRoutes.home);
      }
    } else {
      setState(() {
        _busy = false;
        _error = err;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthService>();

    return PageShell(
      route: null,
      children: [
        Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: Container(
              padding: const EdgeInsets.all(28),
              decoration: BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.circular(18),
              ),
              child: auth.isLoggedIn ? _alreadyIn(auth) : _form(),
            ),
          ),
        ),
      ],
    );
  }

  Widget _alreadyIn(AuthService auth) => Column(
        children: [
          Text('Hi, ${auth.name}', style: AppTheme.heading(size: 26)),
          const SizedBox(height: 20),
          CustomButton(
            label: 'Go to profile',
            expanded: true,
            onPressed: () =>
                Navigator.of(context).pushReplacementNamed(AppRoutes.profile),
          ),
        ],
      );

  Widget _form() => Form(
        key: _formKey,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Center(
              child: BrandLogo(
                width: 160,
                height: 90,
              ),
            ),
            const SizedBox(height: 18),
            Text(
              _otpStage ? 'Verify your account' : 'Welcome back',
              style: AppTheme.heading(size: 26),
            ),
            const SizedBox(height: 4),
            Text(
              _otpStage
                  ? 'Enter the verification code sent to ${_contact.text.trim()}.'
                  : 'Log in to rent, list outfits and track orders.',
              style: const TextStyle(
                color: AppColors.textSecondary,
              ),
            ),
            const SizedBox(height: 18),
            if (!_otpStage) ...[
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                decoration: BoxDecoration(
                  color: AppColors.accent.withOpacity(0.12),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(
                      color: AppColors.accent.withOpacity(0.35)),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.verified_user_outlined,
                        size: 20, color: AppColors.brown),
                    const SizedBox(width: 10),
                    const Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Demo Account (Ananya Sharma)',
                              style: TextStyle(
                                  fontWeight: FontWeight.w600,
                                  fontSize: 13,
                                  color: AppColors.dark)),
                          Text('Pre-verified renter & lender profile',
                              style: TextStyle(
                                  fontSize: 11,
                                  color: AppColors.textSecondary)),
                        ],
                      ),
                    ),
                    TextButton(
                      onPressed: _busy ? null : _demoLogin,
                      child: const Text('Instant Login',
                          style: TextStyle(
                              fontWeight: FontWeight.w700,
                              color: AppColors.brown)),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 18),
              Container(
                padding: const EdgeInsets.all(4),
                decoration: BoxDecoration(
                  color: AppColors.chip,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Row(
                  children: [
                    _methodButton(
                      'Mobile number',
                      !_useEmail,
                      () => setState(() {
                        _useEmail = false;
                        _contact.clear();
                        _error = null;
                      }),
                    ),
                    _methodButton(
                      'Email address',
                      _useEmail,
                      () => setState(() {
                        _useEmail = true;
                        _contact.clear();
                        _error = null;
                      }),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 18),
              CustomTextField(
                key: ValueKey(_useEmail),
                label: _useEmail ? 'Email address' : 'Mobile number',
                hint: _useEmail
                    ? 'Enter your email address'
                    : '10-digit mobile number',
                controller: _contact,
                keyboardType: _useEmail
                    ? TextInputType.emailAddress
                    : TextInputType.phone,
                prefixIcon: _useEmail
                    ? Icons.mail_outline
                    : Icons.phone_outlined,
                prefixText: _useEmail ? null : '+91 ',
                inputFormatters: _useEmail
                    ? null
                    : [
                        FilteringTextInputFormatter.digitsOnly,
                        LengthLimitingTextInputFormatter(10),
                      ],
                validator: _validateContact,
                onSubmitted: (_) => _continue(),
              ),
              if (_error != null) ...[
                const SizedBox(height: 12),
                Text(_error!, style: const TextStyle(color: Colors.red)),
              ],
              const SizedBox(height: 22),
              CustomButton(
                label: 'Continue',
                expanded: true,
                loading: _busy,
                onPressed: _continue,
              ),
            ] else ...[
              if (_devOtpHint != null) ...[
                Container(
                  padding: const EdgeInsets.symmetric(
                      horizontal: 12, vertical: 10),
                  decoration: BoxDecoration(
                    color: AppColors.chip,
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.info_outline,
                          size: 18, color: AppColors.brown),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          'Dev OTP: $_devOtpHint',
                          style: const TextStyle(
                              fontWeight: FontWeight.w600, fontSize: 13),
                        ),
                      ),
                      TextButton(
                        onPressed: () {
                          _otp.text = _devOtpHint!;
                        },
                        child: const Text('Fill'),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
              ],
              CustomTextField(
                label: 'One-time password',
                hint: 'Enter 6-digit verification code',
                controller: _otp,
                keyboardType: TextInputType.number,
                prefixIcon: Icons.lock_outline,
                inputFormatters: [
                  FilteringTextInputFormatter.digitsOnly,
                  LengthLimitingTextInputFormatter(6),
                ],
                onSubmitted: (_) => _verifyOtp(),
              ),
              const SizedBox(height: 12),
              if (_error != null)
                Text(
                  _error!,
                  style: const TextStyle(color: Colors.red),
                ),
              const SizedBox(height: 18),
              CustomButton(
                label: 'Verify OTP',
                expanded: true,
                loading: _busy,
                onPressed: _verifyOtp,
              ),
              Center(
                child: TextButton(
                  onPressed: _busy
                      ? null
                      : () {
                          setState(() {
                            _otpStage = false;
                            _otp.clear();
                            _error = null;
                            _devOtpHint = null;
                          });
                        },
                  child: const Text('Change mobile number / email'),
                ),
              ),
            ],
            const SizedBox(height: 8),
            Center(
              child: TextButton(
                onPressed: () => Navigator.of(context)
                    .pushReplacementNamed(AppRoutes.register),
                child: const Text(
                  'New to ReLooka? Create an account',
                ),
              ),
            ),
          ],
        ),
      );

  Widget _methodButton(
    String label,
    bool selected,
    VoidCallback onTap,
  ) {
    return Expanded(
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(8),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          padding: const EdgeInsets.symmetric(vertical: 12),
          decoration: BoxDecoration(
            color: selected ? AppColors.dark : Colors.transparent,
            borderRadius: BorderRadius.circular(8),
          ),
          child: Text(
            label,
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w600,
              color: selected ? Colors.white : AppColors.textSecondary,
            ),
          ),
        ),
      ),
    );
  }
}
