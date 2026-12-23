import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import 'package:relooka/models/listing_model.dart';
import 'package:relooka/services/api_client.dart';

/// Outfits the signed-in user has listed for rent, synced with Express backend.
class ListingProvider extends ChangeNotifier {
  final ApiClient api;
  final List<OutfitListing> _listings = [];
  bool _loading = false;

  ListingProvider({ApiClient? api}) : api = api ?? ApiClient();

  List<OutfitListing> get listings => List.unmodifiable(_listings.reversed);
  bool get loading => _loading;

  Future<void> fetchMyListings() async {
    if (!api.hasTokens) return;
    _loading = true;
    notifyListeners();
    try {
      final res = await api.get('/listings/me/listings');
      final raw = res['data'];
      if (raw is List) {
        _listings
          ..clear()
          ..addAll(
            raw
                .whereType<Map<String, dynamic>>()
                .map(
                  (j) => OutfitListing.fromBackendJson(
                    j,
                    resolveMediaUrl: api.resolveMediaUrl,
                  ),
                )
                .toList()
                .reversed,
          );
      }
    } catch (_) {
      // Keep local list if offline or user lacks lender capability
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  /// Uploads photos, runs AI defect inspection, and creates a listing in MongoDB.
  Future<OutfitListing> createListing({
    required String name,
    required String category,
    required String condition,
    required String size,
    required int rentPerDay,
    required int deposit,
    required String description,
    required List<CapturedPhoto> photos,
    String? pincode,
  }) async {
    List<String> uploadedUrls = [];
    Map<String, dynamic>? inspection;

    if (api.hasTokens) {
      try {
        // 1. Run AI Garment Defect Inspection on primary photo
        if (photos.isNotEmpty) {
          final inspectRes = await api.post('/listings/inspect-defect', {
            'imageBase64': base64Encode(photos.first.bytes),
            'outfitName': name,
          });
          if (inspectRes['data'] is Map<String, dynamic>) {
            inspection = inspectRes['data'] as Map<String, dynamic>;
          }
        }

        // 2. Upload verification photos via multipart
        if (photos.isNotEmpty) {
          final files = <http.MultipartFile>[];
          for (var i = 0; i < photos.length && i < 6; i++) {
            files.add(http.MultipartFile.fromBytes(
              'photos',
              photos[i].bytes,
              filename: 'angle_${i + 1}.jpg',
            ));
          }
          final uploadRes = await api.uploadMultipart('/listings/upload', files: files);
          final urls = uploadRes['data']?['photos'];
          if (urls is List) {
            uploadedUrls = urls.map((e) => e.toString()).toList();
          }
        }

        // 2. Create listing record — server performs authoritative multi-image AI verification
        final idempotencyKey =
            '${DateTime.now().microsecondsSinceEpoch}_${name.hashCode.abs()}';
        final createRes = await api.post('/listings', {
          'title': name,
          'description': description.isEmpty
              ? '$category in $condition condition, camera verified.'
              : description,
          'category': category,
          'gender': category == 'Sherwani' ? 'Men' : 'Women',
          'condition': condition,
          'size': size,
          'sizes': [size],
          'dailyRent': rentPerDay,
          'deposit': deposit,
          'retailPrice': (deposit * 3).clamp(rentPerDay * 10, 200000),
          'photos': uploadedUrls,
          'idempotencyKey': idempotencyKey,
          'pickupAddress': {
            'street': 'User Registered Address',
            'city': 'Mumbai',
            'pincode': (pincode != null && pincode.length >= 6) ? pincode : '400050',
          },
        });

        final data = createRes['data'];
        if (data is Map<String, dynamic>) {
          final created = OutfitListing.fromBackendJson(
            data,
            resolveMediaUrl: api.resolveMediaUrl,
          );
          final withLocalPreview = OutfitListing(
            id: created.id,
            name: created.name,
            category: created.category,
            condition: created.condition,
            size: created.size,
            rentPerDay: created.rentPerDay,
            deposit: created.deposit,
            description: created.description,
            photos: List.unmodifiable(photos),
            networkPhotos: created.networkPhotos,
            createdAt: created.createdAt,
            status: created.status,
            mlInspection: inspection ?? created.mlInspection,
          );
          _listings.add(withLocalPreview);
          notifyListeners();
          return withLocalPreview;
        }
      } catch (_) {
        // Fallback to local listing entry if backend unavailable
      }
    }

    return add(
      name: name,
      category: category,
      condition: condition,
      size: size,
      rentPerDay: rentPerDay,
      deposit: deposit,
      description: description,
      photos: photos,
      mlInspection: inspection,
    );
  }

  OutfitListing add({
    required String name,
    required String category,
    required String condition,
    required String size,
    required int rentPerDay,
    required int deposit,
    required String description,
    required List<CapturedPhoto> photos,
    Map<String, dynamic>? mlInspection,
  }) {
    final listing = OutfitListing(
      id: 'RLK-L-${2001 + _listings.length}',
      name: name,
      category: category,
      condition: condition,
      size: size,
      rentPerDay: rentPerDay,
      deposit: deposit,
      description: description,
      photos: List.unmodifiable(photos),
      createdAt: DateTime.now(),
      mlInspection: mlInspection,
    );
    _listings.add(listing);
    notifyListeners();
    return listing;
  }

  Future<void> remove(String id) async {
    _listings.removeWhere((l) => l.id == id);
    notifyListeners();
    if (api.hasTokens && !id.startsWith('RLK-L-')) {
      try {
        await api.delete('/listings/$id');
      } catch (_) {}
    }
  }

  void clear() {
    _listings.clear();
    notifyListeners();
  }
}
