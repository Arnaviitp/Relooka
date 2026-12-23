import 'dart:typed_data';

/// One verification photo captured live with the camera.
class CapturedPhoto {
  final String angle; // Front, Back, Left side, ...
  final Uint8List bytes;
  const CapturedPhoto({required this.angle, required this.bytes});
}

/// An outfit a user lists for rent. Starts as "Under review" until the
/// verification photos and QC checks are completed.
class OutfitListing {
  final String id;
  final String name;
  final String category;
  final String condition;
  final String size;
  final int rentPerDay;
  final int deposit;
  final String description;
  final List<CapturedPhoto> photos;
  final List<String> networkPhotos;
  final DateTime createdAt;
  final String status;
  final Map<String, dynamic>? mlInspection;

  const OutfitListing({
    required this.id,
    required this.name,
    required this.category,
    required this.condition,
    required this.size,
    required this.rentPerDay,
    required this.deposit,
    required this.description,
    required this.photos,
    this.networkPhotos = const [],
    required this.createdAt,
    this.status = 'Under review',
    this.mlInspection,
  });

  factory OutfitListing.fromBackendJson(
    Map<String, dynamic> json, {
    String Function(String url)? resolveMediaUrl,
  }) {
    final rawPhotos = (json['photos'] as List?)
            ?.map((e) => resolveMediaUrl != null ? resolveMediaUrl(e.toString()) : e.toString())
            .toList() ??
        const <String>[];

    final rawStatus = (json['status'] ?? 'pending_verification').toString();
    final displayStatus = switch (rawStatus) {
      'active' => 'Live',
      'verified_unpublished' => 'Verified (Unpublished)',
      'rented' => 'Rented',
      'rejected' => 'Rejected',
      'needs_reupload' => 'Needs Re-upload',
      'pending_verification' || 'draft' => 'Verifying',
      _ => rawStatus,
    };

    final dailyRent = (json['dailyRent'] as num?)?.round() ?? 500;
    final retail = (json['retailPrice'] as num?)?.round() ?? dailyRent * 10;
    final deposit = (json['deposit'] as num?)?.round() ??
        (retail * 0.3).round().clamp(500, 10000);

    return OutfitListing(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      name: (json['title'] ?? json['name'] ?? 'Outfit').toString(),
      category: (json['category'] ?? 'Saree').toString(),
      condition: (json['condition'] ?? 'Like New').toString(),
      size: (json['size'] ?? 'M').toString(),
      rentPerDay: dailyRent,
      deposit: deposit,
      description: (json['description'] ?? '').toString(),
      photos: const [],
      networkPhotos: rawPhotos,
      createdAt: DateTime.tryParse((json['createdAt'] ?? '').toString()) ?? DateTime.now(),
      status: displayStatus,
      mlInspection: json['mlInspection'] is Map<String, dynamic>
          ? json['mlInspection'] as Map<String, dynamic>
          : null,
    );
  }
}
