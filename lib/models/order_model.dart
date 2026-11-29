enum PaymentType { upi, card }

/// A saved payment method. Only a display label is kept (UPI ID or masked
/// card); full card numbers and CVVs are never stored.
class PaymentMethod {
  final String id;
  final PaymentType type;
  final String label;

  const PaymentMethod({
    required this.id,
    required this.type,
    required this.label,
  });

  factory PaymentMethod.fromJson(Map<String, dynamic> json) {
    return PaymentMethod(
      id: (json['id'] ?? '').toString(),
      type: json['type'] == 'card' ? PaymentType.card : PaymentType.upi,
      label: (json['label'] ?? '').toString(),
    );
  }

  String get typeName => type == PaymentType.upi ? 'UPI' : 'Card';
}

class OrderLine {
  final String name;
  final String detail;
  final int price;
  final int deposit;

  const OrderLine({
    required this.name,
    required this.detail,
    required this.price,
    required this.deposit,
  });
}

class Order {
  final String id;
  final DateTime date;
  final List<OrderLine> lines;
  final int subtotal;
  final int deposits;
  final String paymentLabel;
  final String status;

  const Order({
    required this.id,
    required this.date,
    required this.lines,
    required this.subtotal,
    required this.deposits,
    required this.paymentLabel,
    this.status = 'Confirmed',
  });

  factory Order.fromBackendJson(Map<String, dynamic> json) {
    final pricing = json['pricing'] as Map<String, dynamic>? ?? {};
    final listing = json['listingId'];
    final listingTitle = listing is Map ? (listing['title'] ?? 'Outfit') : 'Outfit';
    final rentalDays = (json['rentalDays'] as num?)?.round() ?? 3;
    final rentAmount = (pricing['rentAmount'] as num?)?.round() ?? 0;
    final depositAmount = (pricing['securityDepositAmount'] as num?)?.round() ?? 0;
    final total = (pricing['totalAmount'] as num?)?.round() ?? (rentAmount + depositAmount);
    final subtotal = (total - depositAmount).clamp(0, total);
    final rawStatus = (json['status'] ?? 'CONFIRMED').toString();
    final cleanStatus = rawStatus == 'CONFIRMED' ? 'Confirmed' : rawStatus.replaceAll('_', ' ');

    return Order(
      id: (json['orderNumber'] ?? json['_id'] ?? '').toString(),
      date: DateTime.tryParse((json['createdAt'] ?? '').toString()) ?? DateTime.now(),
      lines: [
        OrderLine(
          name: listingTitle.toString(),
          detail: '$rentalDays days rental',
          price: subtotal,
          deposit: depositAmount,
        ),
      ],
      subtotal: subtotal,
      deposits: depositAmount,
      paymentLabel: (json['payment']?['paymentId'] ?? 'UPI / Gateway').toString(),
      status: cleanStatus,
    );
  }

  int get total => subtotal + deposits;

  String get dateLabel {
    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
    ];
    return '${date.day} ${months[date.month - 1]} ${date.year}';
  }
}
