import 'package:flutter/material.dart';

/// Single outfit that can be rented.
class Product {
  final String id;
  final String name;
  final String category; // Saree, Lehenga, Anarkali, Kurta Set, Dress, Co-ord
  final String gender; // Women / Men
  final int rentPerDay;
  final int deposit;
  final String condition; // Like New / Gently Used / Well Loved
  final String fabric;
  final String setIncludes;
  final String description;
  final List<String> sizes;
  final Color color;
  final bool isBackendListing;

  /// Optional real photo (asset path or http URL). Null shows a placeholder.
  final String? imageUrl;

  const Product({
    required this.id,
    required this.name,
    required this.category,
    required this.gender,
    required this.rentPerDay,
    required this.condition,
    required this.fabric,
    required this.setIncludes,
    required this.description,
    required this.color,
    this.deposit = 2000,
    this.sizes = const ['S', 'M', 'L', 'XL'],
    this.imageUrl,
    this.isBackendListing = false,
  });

  factory Product.fromListingJson(
    Map<String, dynamic> json, {
    String Function(String url)? resolveMediaUrl,
  }) {
    final photos = (json['photos'] as List?)?.map((e) => e.toString()).toList() ?? [];
    final rawImg = photos.isNotEmpty
        ? photos.first
        : json['imageUrl']?.toString();
    final resolvedImg = (rawImg != null && rawImg.isNotEmpty && resolveMediaUrl != null)
        ? resolveMediaUrl(rawImg)
        : rawImg;

    final rawSizes = (json['sizes'] as List?)?.map((e) => e.toString()).toList();
    final fallbackSize = json['size']?.toString();
    final sizes = (rawSizes != null && rawSizes.isNotEmpty)
        ? rawSizes
        : (fallbackSize != null && fallbackSize.isNotEmpty
            ? [fallbackSize]
            : const ['S', 'M', 'L', 'XL']);

    final dailyRent = (json['dailyRent'] as num?)?.round() ?? 500;
    final retail = (json['retailPrice'] as num?)?.round() ?? dailyRent * 10;
    final rawDeposit = (json['deposit'] as num?)?.round() ??
        ((retail * 0.3).round().clamp(500, 10000));

    return Product(
      id: (json['id'] ?? json['_id'] ?? '').toString(),
      name: (json['title'] ?? json['name'] ?? 'Outfit').toString(),
      category: _normalizeCategory((json['category'] ?? 'Saree').toString()),
      gender: (json['gender'] ?? 'Women').toString(),
      rentPerDay: dailyRent,
      deposit: rawDeposit,
      condition: _normalizeCondition((json['condition'] ?? 'Like New').toString()),
      fabric: (json['fabric'] ?? 'Silk Blend').toString(),
      setIncludes: (json['setIncludes'] ?? 'Complete Outfit').toString(),
      description: (json['description'] ?? '').toString(),
      sizes: sizes,
      color: _parseColor(json['colorHex']?.toString(), (json['title'] ?? '').toString()),
      imageUrl: resolvedImg,
      isBackendListing: true,
    );
  }

  static String _normalizeCategory(String raw) {
    switch (raw.toLowerCase()) {
      case 'clothes':
        return 'Anarkali';
      case 'suits':
        return 'Sherwani';
      case 'pants':
      case 'shirts':
        return 'Kurta Set';
      case 'watches':
        return 'Co-ord';
      default:
        return raw;
    }
  }

  static String _normalizeCondition(String raw) {
    switch (raw) {
      case 'brand_new':
      case 'like_new':
        return 'Like New';
      case 'gently_used':
        return 'Gently Used';
      case 'well_loved':
        return 'Well Loved';
      default:
        return raw;
    }
  }

  static Color _parseColor(String? hex, String seed) {
    if (hex != null && hex.startsWith('#')) {
      final clean = hex.substring(1);
      if (clean.length == 6) {
        final val = int.tryParse('FF$clean', radix: 16);
        if (val != null) return Color(val);
      }
    }
    const palette = [
      Color(0xFF7A1424),
      Color(0xFF9B1B30),
      Color(0xFFF2A900),
      Color(0xFFC9B79C),
      Color(0xFF6B2A55),
      Color(0xFFD9726B),
      Color(0xFFBFD3C1),
    ];
    return palette[seed.length % palette.length];
  }

  /// Rental price for a package of [days] days (1, 3, 7 or 14).
  int rentPrice(int days) {
    switch (days) {
      case 3:
        return (rentPerDay * 2.5).round();
      case 7:
        return (rentPerDay * 5).round();
      case 14:
        return (rentPerDay * 8).round();
      default:
        return rentPerDay;
    }
  }
}

/// Formats 1499 -> "₹1,499" and 125000 -> "₹1,25,000" (Indian grouping).
String rupees(int value) {
  final s = value.toString();
  if (s.length <= 3) return '₹$s';
  final last3 = s.substring(s.length - 3);
  var rest = s.substring(0, s.length - 3);
  final parts = <String>[];
  while (rest.length > 2) {
    parts.insert(0, rest.substring(rest.length - 2));
    rest = rest.substring(0, rest.length - 2);
  }
  if (rest.isNotEmpty) parts.insert(0, rest);
  return '₹${parts.join(',')},$last3';
}
