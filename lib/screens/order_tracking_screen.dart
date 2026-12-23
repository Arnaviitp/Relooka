
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';

import 'package:relooka/core/app_colors.dart';
import 'package:relooka/models/order_model.dart';

class OrderTrackingScreen extends StatelessWidget {
  final Order order;

  const OrderTrackingScreen({
    super.key,
    required this.order,
  });

  // Demonstration coordinates only.
  static const LatLng _agentLocation = LatLng(17.7130, 83.3010);
  static const LatLng _destination = LatLng(17.7230, 83.3100);

  static const List<LatLng> _route = [
    LatLng(17.7130, 83.3010),
    LatLng(17.7150, 83.3030),
    LatLng(17.7170, 83.3050),
    LatLng(17.7190, 83.3070),
    LatLng(17.7210, 83.3090),
    LatLng(17.7230, 83.3100),
  ];

  static const List<String> _steps = [
    'Order confirmed',
    'Garment preparation',
    'Picked up by delivery agent',
    'Out for delivery',
    'Delivered',
  ];

  int get _currentStep {
    switch (order.status.toLowerCase()) {
      case 'preparing':
        return 1;
      case 'picked up':
        return 2;
      case 'out for delivery':
        return 3;
      case 'delivered':
        return 4;
      default:
        return 0;
    }
  }

  @override
  Widget build(BuildContext context) {
    final delivered = _currentStep == 4;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.background,
        foregroundColor: AppColors.dark,
        elevation: 0,
        title: const Text(
          'Track Order',
          style: TextStyle(fontWeight: FontWeight.w700),
        ),
      ),
      body: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _orderSummary(),
            const SizedBox(height: 16),
            _mapSection(delivered),
            const SizedBox(height: 22),
            _deliveryDetails(delivered),
            const SizedBox(height: 24),
            _trackingTimeline(),
            const SizedBox(height: 28),
          ],
        ),
      ),
    );
  }

  Widget _orderSummary() {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(14),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'ORDER ID',
              style: TextStyle(
                fontSize: 11,
                letterSpacing: 1,
                color: AppColors.textSecondary,
              ),
            ),
            const SizedBox(height: 5),
            Text(
              order.id,
              style: const TextStyle(
                fontSize: 17,
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              '${order.lines.length} item(s) · ${order.dateLabel}',
              style: const TextStyle(
                fontSize: 12,
                color: AppColors.textSecondary,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _mapSection(bool delivered) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                'Delivery location',
                style: TextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w700,
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 9,
                  vertical: 5,
                ),
                decoration: BoxDecoration(
                  color: Colors.orange.withOpacity(0.12),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: const Text(
                  'DEMO MAP',
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w700,
                    color: Colors.deepOrange,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          ClipRRect(
            borderRadius: BorderRadius.circular(16),
            child: SizedBox(
              height: 280,
              child: FlutterMap(
                options: const MapOptions(
                  initialCenter: LatLng(17.7180, 83.3050),
                  initialZoom: 14,
                  interactionOptions: InteractionOptions(
                    flags: InteractiveFlag.all,
                  ),
                ),
                children: [
                  TileLayer(
                    urlTemplate:
                        'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                    userAgentPackageName: 'com.relooka.app',
                  ),
                  PolylineLayer(
                    polylines: [
                      Polyline(
                        points: _route,
                        strokeWidth: 5,
                        color: AppColors.rentPrimary,
                      ),
                    ],
                  ),
                  MarkerLayer(
                    markers: [
                      Marker(
                        point: _agentLocation,
                        width: 45,
                        height: 45,
                        child: Container(
                          decoration: BoxDecoration(
                            color: AppColors.rentPrimary,
                            shape: BoxShape.circle,
                            border: Border.all(
                              color: Colors.white,
                              width: 3,
                            ),
                          ),
                          child: const Icon(
                            Icons.delivery_dining,
                            color: Colors.white,
                            size: 23,
                          ),
                        ),
                      ),
                      Marker(
                        point: _destination,
                        width: 45,
                        height: 45,
                        child: const Icon(
                          Icons.location_on,
                          color: Colors.red,
                          size: 42,
                        ),
                      ),
                    ],
                  ),
                  RichAttributionWidget(
                    attributions: [
                      TextSourceAttribution(
                        'OpenStreetMap contributors',
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 8),
          const Text(
            'Illustrative route and markers. Live GPS tracking is not connected.',
            style: TextStyle(
              fontSize: 11,
              color: AppColors.textSecondary,
            ),
          ),
        ],
      ),
    );
  }

  Widget _deliveryDetails(bool delivered) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.all(18),
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(14),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              delivered ? 'Delivery completed' : 'Estimated delivery',
              style: const TextStyle(
                fontSize: 13,
                color: AppColors.textSecondary,
              ),
            ),
            const SizedBox(height: 5),
            Text(
              delivered ? 'Order delivered' : 'ETA: 30–45 minutes',
              style: const TextStyle(
                fontSize: 21,
                fontWeight: FontWeight.w800,
                color: AppColors.rentPrimary,
              ),
            ),
            const SizedBox(height: 12),
            const Divider(),
            const Row(
              children: [
                Icon(
                  Icons.local_shipping_outlined,
                  color: AppColors.rentPrimary,
                ),
                SizedBox(width: 10),
                Expanded(
                  child: Text(
                    'Delivery agent details will appear here once assigned.',
                    style: TextStyle(
                      fontSize: 12,
                      color: AppColors.textSecondary,
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _trackingTimeline() {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            'Order progress',
            style: TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 18),
          for (int i = 0; i < _steps.length; i++)
            _timelineItem(
              title: _steps[i],
              index: i,
              isLast: i == _steps.length - 1,
            ),
        ],
      ),
    );
  }

  Widget _timelineItem({
    required String title,
    required int index,
    required bool isLast,
  }) {
    final completed = index <= _currentStep;
    final active = index == _currentStep;

    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 30,
            child: Column(
              children: [
                Container(
                  width: 24,
                  height: 24,
                  decoration: BoxDecoration(
                    color: completed
                        ? AppColors.rentPrimary
                        : AppColors.border,
                    shape: BoxShape.circle,
                  ),
                  child: Icon(
                    completed ? Icons.check : Icons.circle_outlined,
                    color: Colors.white,
                    size: 14,
                  ),
                ),
                if (!isLast)
                  Expanded(
                    child: Container(
                      width: 2,
                      color: completed
                          ? AppColors.rentPrimary
                          : AppColors.border,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.only(bottom: 24, top: 2),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyle(
                      fontWeight:
                          active ? FontWeight.w800 : FontWeight.w500,
                      color: completed
                          ? AppColors.dark
                          : AppColors.textSecondary,
                    ),
                  ),
                  if (active) ...[
                    const SizedBox(height: 4),
                    const Text(
                      'Current order status',
                      style: TextStyle(
                        fontSize: 11,
                        color: AppColors.rentPrimary,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
