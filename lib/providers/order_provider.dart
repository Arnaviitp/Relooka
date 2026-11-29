import 'package:flutter/foundation.dart';

import 'package:relooka/models/order_model.dart';
import 'package:relooka/providers/cart_provider.dart';
import 'package:relooka/services/api_client.dart';

/// Order history and saved payment methods (UPI / card), synced with backend.
class OrderProvider extends ChangeNotifier {
  final ApiClient api;
  final List<Order> _orders = [];
  final List<PaymentMethod> _methods = [];

  OrderProvider({ApiClient? api}) : api = api ?? ApiClient();

  /// Newest first.
  List<Order> get orders => List.unmodifiable(_orders.reversed);
  List<PaymentMethod> get methods => List.unmodifiable(_methods);

  Future<void> fetchOrdersAndMethods() async {
    if (!api.hasTokens) return;
    try {
      final results = await Future.wait([
        api.get('/orders/me?limit=50'),
        api.get('/users/me/payment-methods'),
      ]);

      final rawOrders = results[0]['data'];
      if (rawOrders is List) {
        _orders
          ..clear()
          ..addAll(
            rawOrders
                .whereType<Map<String, dynamic>>()
                .map(Order.fromBackendJson)
                .toList()
                .reversed,
          );
      }

      final rawMethods = results[1]['data'];
      if (rawMethods is List) {
        _methods
          ..clear()
          ..addAll(
            rawMethods
                .whereType<Map<String, dynamic>>()
                .map(PaymentMethod.fromJson),
          );
      }
      notifyListeners();
    } catch (_) {}
  }

  Future<void> addPayment(PaymentMethod method) async {
    if (api.hasTokens) {
      try {
        final res = await api.post('/users/me/payment-methods', {
          'type': method.type == PaymentType.upi ? 'upi' : 'card',
          'label': method.label,
        });
        final data = res['data'];
        if (data is Map<String, dynamic>) {
          _methods.add(PaymentMethod.fromJson(data));
          notifyListeners();
          return;
        }
      } catch (_) {}
    }
    _methods.add(method);
    notifyListeners();
  }

  Future<void> removePayment(PaymentMethod method) async {
    _methods.removeWhere((m) => m.id == method.id);
    notifyListeners();
    if (api.hasTokens) {
      try {
        await api.delete('/users/me/payment-methods/${method.id}');
      } catch (_) {}
    }
  }

  /// Creates orders on the backend (when items are backend listings) and
  /// stores the confirmed order in local state.
  Future<Order> placeOrderAsync(
    CartProvider cart,
    PaymentMethod method, {
    String? pincode,
  }) async {
    final createdLines = <OrderLine>[];
    String? latestOrderNumber;

    if (api.hasTokens) {
      for (final item in cart.items) {
        if (item.product.isBackendListing) {
          try {
            final createRes = await api.post('/orders', {
              'listingId': item.product.id,
              'rentalDays': item.days,
              'deliveryAddress': {
                'street': 'Registered Address',
                'city': 'Mumbai',
                'pincode': (pincode != null && pincode.length >= 6)
                    ? pincode
                    : '400050',
              },
            });
            final orderJson = createRes['data']?['order'] as Map<String, dynamic>?;
            final orderId = orderJson?['_id']?.toString();
            latestOrderNumber = orderJson?['orderNumber']?.toString() ?? latestOrderNumber;

            if (orderId != null) {
              await api.post('/orders/$orderId/confirm-payment', {
                'paymentId': '${method.typeName}_${DateTime.now().millisecondsSinceEpoch}',
                'gatewayOrderId': orderJson?['payment']?['gatewayOrderId'] ?? 'gw_local',
              });
            }
          } catch (_) {
            // Continue smoothly if item is already rented or own listing
          }
        }
        createdLines.add(OrderLine(
          name: item.product.name,
          detail: item.label,
          price: item.price,
          deposit: item.deposit,
        ));
      }
    }

    final order = Order(
      id: latestOrderNumber ?? 'RLK-ORD-${1001 + _orders.length}',
      date: DateTime.now(),
      lines: createdLines.isNotEmpty
          ? createdLines
          : [
              for (final i in cart.items)
                OrderLine(
                  name: i.product.name,
                  detail: i.label,
                  price: i.price,
                  deposit: i.deposit,
                ),
            ],
      subtotal: cart.subtotal,
      deposits: cart.deposits,
      paymentLabel: '${method.typeName} · ${method.label}',
    );
    _orders.add(order);
    cart.clear();
    notifyListeners();
    return order;
  }

  /// Synchronous fallback preserved for callers/tests.
  Order placeOrder(CartProvider cart, PaymentMethod method) {
    final order = Order(
      id: 'RLK-ORD-${1001 + _orders.length}',
      date: DateTime.now(),
      lines: [
        for (final i in cart.items)
          OrderLine(
            name: i.product.name,
            detail: i.label,
            price: i.price,
            deposit: i.deposit,
          ),
      ],
      subtotal: cart.subtotal,
      deposits: cart.deposits,
      paymentLabel: '${method.typeName} · ${method.label}',
    );
    _orders.add(order);
    cart.clear();
    notifyListeners();
    return order;
  }

  void clear() {
    _orders.clear();
    _methods.clear();
    notifyListeners();
  }
}
