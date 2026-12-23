
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'package:relooka/core/app_colors.dart';
import 'package:relooka/core/app_theme.dart';
import 'package:relooka/core/validators.dart';
import 'package:relooka/models/order_model.dart';
import 'package:relooka/widgets/custom_button.dart';
import 'package:relooka/widgets/custom_text_field.dart';

/// Bottom sheet for adding a UPI ID or card.
/// Razorpay is displayed as a planned payment option.
/// Actual payment processing will be integrated through the backend.
Future<PaymentMethod?> showAddPaymentSheet(BuildContext context) {
  return showModalBottomSheet<PaymentMethod>(
    context: context,
    isScrollControlled: true,
    backgroundColor: AppColors.background,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(
        top: Radius.circular(20),
      ),
    ),
    builder: (_) => const _AddPaymentSheet(),
  );
}

class _AddPaymentSheet extends StatefulWidget {
  const _AddPaymentSheet();

  @override
  State<_AddPaymentSheet> createState() => _AddPaymentSheetState();
}

class _AddPaymentSheetState extends State<_AddPaymentSheet> {
  final _formKey = GlobalKey<FormState>();

  final _upi = TextEditingController();
  final _cardNumber = TextEditingController();
  final _cardName = TextEditingController();
  final _expiry = TextEditingController();
  final _cvv = TextEditingController();

  PaymentType _type = PaymentType.upi;

  @override
  void dispose() {
    _upi.dispose();
    _cardNumber.dispose();
    _cardName.dispose();
    _expiry.dispose();
    _cvv.dispose();
    super.dispose();
  }

  String _brand(String digits) {
    if (digits.startsWith('4')) return 'Visa';
    if (digits.startsWith('5')) return 'Mastercard';
    if (digits.startsWith('6')) return 'RuPay';
    return 'Card';
  }

  void _save() {
    if (!_formKey.currentState!.validate()) return;

    final id = DateTime.now().microsecondsSinceEpoch.toString();

    if (_type == PaymentType.upi) {
      Navigator.pop(
        context,
        PaymentMethod(
          id: id,
          type: PaymentType.upi,
          label: _upi.text.trim(),
        ),
      );
    } else {
      final digits = _cardNumber.text.replaceAll(' ', '');
      final last4 = digits.substring(digits.length - 4);

      Navigator.pop(
        context,
        PaymentMethod(
          id: id,
          type: PaymentType.card,
          label: '${_brand(digits)} •••• $last4',
        ),
      );
    }
  }

  Widget _razorpaySection() {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: AppColors.textSecondary.withOpacity(0.25),
        ),
      ),
      child: Row(
        children: [
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(
              color: const Color(0xFF072654),
              borderRadius: BorderRadius.circular(10),
            ),
            child: const Icon(
              Icons.account_balance_wallet_outlined,
              color: Colors.white,
              size: 24,
            ),
          ),
          const SizedBox(width: 12),
          const Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Razorpay',
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                SizedBox(height: 4),
                Text(
                  'UPI, Cards and Netbanking',
                  style: TextStyle(
                    fontSize: 12,
                    color: Colors.grey,
                  ),
                ),
              ],
            ),
          ),
          Container(
            padding: const EdgeInsets.symmetric(
              horizontal: 9,
              vertical: 6,
            ),
            decoration: BoxDecoration(
              color: Colors.orange.withOpacity(0.12),
              borderRadius: BorderRadius.circular(20),
            ),
            child: const Text(
              'Coming Soon',
              style: TextStyle(
                color: Colors.deepOrange,
                fontSize: 10,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(
          20,
          20,
          20,
          20 + MediaQuery.of(context).viewInsets.bottom,
        ),
        child: Form(
          key: _formKey,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Payment methods',
                style: AppTheme.heading(size: 22),
              ),
              const SizedBox(height: 8),
              const Text(
                'Choose a payment method or save one for later.',
                style: TextStyle(
                  fontSize: 13,
                  color: Colors.grey,
                ),
              ),
              const SizedBox(height: 18),

              // Razorpay placeholder
              _razorpaySection(),

              const SizedBox(height: 22),

              const Text(
                'Add a payment method',
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 12),

              SegmentedButton<PaymentType>(
                segments: const [
                  ButtonSegment(
                    value: PaymentType.upi,
                    label: Text('UPI'),
                    icon: Icon(
                      Icons.account_balance_wallet_outlined,
                    ),
                  ),
                  ButtonSegment(
                    value: PaymentType.card,
                    label: Text('Card'),
                    icon: Icon(Icons.credit_card),
                  ),
                ],
                selected: {_type},
                onSelectionChanged: (selection) {
                  setState(() {
                    _type = selection.first;
                  });
                },
              ),

              const SizedBox(height: 20),

              if (_type == PaymentType.upi)
                CustomTextField(
                  label: 'UPI ID',
                  hint: 'name@upi',
                  controller: _upi,
                  keyboardType: TextInputType.emailAddress,
                  prefixIcon: Icons.alternate_email,
                  validator: Validators.upi,
                )
              else ...[
                CustomTextField(
                  label: 'Card number',
                  hint: '1234 5678 9012 3456',
                  controller: _cardNumber,
                  keyboardType: TextInputType.number,
                  prefixIcon: Icons.credit_card,
                  inputFormatters: [
                    _CardNumberFormatter(),
                  ],
                  validator: Validators.cardNumber,
                ),
                const SizedBox(height: 14),
                CustomTextField(
                  label: 'Name on card',
                  controller: _cardName,
                  validator: Validators.name,
                ),
                const SizedBox(height: 14),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: CustomTextField(
                        label: 'Expiry',
                        hint: 'MM/YY',
                        controller: _expiry,
                        keyboardType: TextInputType.number,
                        inputFormatters: [
                          _ExpiryFormatter(),
                        ],
                        validator: Validators.expiry,
                      ),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: CustomTextField(
                        label: 'CVV',
                        controller: _cvv,
                        obscureText: true,
                        keyboardType: TextInputType.number,
                        inputFormatters: [
                          FilteringTextInputFormatter.digitsOnly,
                          LengthLimitingTextInputFormatter(4),
                        ],
                        validator: Validators.cvv,
                      ),
                    ),
                  ],
                ),
              ],

              const SizedBox(height: 22),

              CustomButton(
                label: 'Save payment method',
                expanded: true,
                onPressed: _save,
              ),

              const SizedBox(height: 8),
            ],
          ),
        ),
      ),
    );
  }
}

/// Formats card numbers as 1234 5678 9012 3456.
class _CardNumberFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    var digits = newValue.text.replaceAll(RegExp(r'\D'), '');

    if (digits.length > 19) {
      digits = digits.substring(0, 19);
    }

    final buffer = StringBuffer();

    for (var i = 0; i < digits.length; i++) {
      if (i > 0 && i % 4 == 0) {
        buffer.write(' ');
      }
      buffer.write(digits[i]);
    }

    final formatted = buffer.toString();

    return TextEditingValue(
      text: formatted,
      selection: TextSelection.collapsed(
        offset: formatted.length,
      ),
    );
  }
}

/// Formats expiry as MM/YY.
class _ExpiryFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    var digits = newValue.text.replaceAll(RegExp(r'\D'), '');

    if (digits.length > 4) {
      digits = digits.substring(0, 4);
    }

    final formatted = digits.length > 2
        ? '${digits.substring(0, 2)}/${digits.substring(2)}'
        : digits;

    return TextEditingValue(
      text: formatted,
      selection: TextSelection.collapsed(
        offset: formatted.length,
      ),
    );
  }
}
