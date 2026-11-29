import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import 'package:relooka/core/app_colors.dart';
import 'package:relooka/core/app_routes.dart';
import 'package:relooka/core/app_theme.dart';
import 'package:relooka/models/product_model.dart';
import 'package:relooka/providers/cart_provider.dart';
import 'package:relooka/services/api_client.dart';
import 'package:relooka/widgets/custom_button.dart';

class VirtualTryOnScreen extends StatefulWidget {
  final Product product;

  const VirtualTryOnScreen({
    super.key,
    required this.product,
  });

  @override
  State<VirtualTryOnScreen> createState() => _VirtualTryOnScreenState();
}

class _VirtualTryOnScreenState extends State<VirtualTryOnScreen> {
  final ImagePicker _picker = ImagePicker();

  Uint8List? _personPhoto;
  bool _loading = false;
  bool _generating = false;
  Map<String, dynamic>? _tryOnResult;

  Future<void> _pickPhoto(ImageSource source) async {
    try {
      setState(() => _loading = true);

      final XFile? image = await _picker.pickImage(
        source: source,
        imageQuality: 85,
        maxWidth: 1600,
      );

      if (image == null) return;

      final bytes = await image.readAsBytes();

      if (!mounted) return;

      setState(() {
        _personPhoto = bytes;
        _tryOnResult = null;
      });
    } catch (e) {
      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not select photo: $e')),
      );
    } finally {
      if (mounted) {
        setState(() => _loading = false);
      }
    }
  }

  void _showPhotoOptions() {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: AppColors.background,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(20),
        ),
      ),
      builder: (sheetContext) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                'Choose Your Photo',
                style: AppTheme.heading(size: 20),
              ),
              const SizedBox(height: 20),
              ListTile(
                leading: const Icon(
                  Icons.camera_alt_outlined,
                  color: AppColors.brown,
                ),
                title: const Text('Take a Photo'),
                subtitle: const Text('Use your device camera'),
                onTap: () {
                  Navigator.pop(sheetContext);
                  _pickPhoto(ImageSource.camera);
                },
              ),
              ListTile(
                leading: const Icon(
                  Icons.photo_library_outlined,
                  color: AppColors.brown,
                ),
                title: const Text('Choose from Gallery'),
                subtitle: const Text('Upload an existing photograph'),
                onTap: () {
                  Navigator.pop(sheetContext);
                  _pickPhoto(ImageSource.gallery);
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _generatePreview() async {
    if (_personPhoto == null || _generating) return;
    final api = context.read<ApiClient>();

    setState(() => _generating = true);
    try {
      final res = await api.post('/ai/virtual-try-on', {
        'personImageBase64': base64Encode(_personPhoto!),
        if (widget.product.isBackendListing) 'listingId': widget.product.id,
        'garmentName': widget.product.name,
        'category': widget.product.category,
        'fabric': widget.product.fabric,
        'userSize': widget.product.sizes.first,
      });

      if (!mounted) return;
      setState(() {
        _tryOnResult = res['data'] as Map<String, dynamic>?;
        _generating = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _generating = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not generate try-on preview: $e')),
      );
    }
  }

  Widget _garmentImage() {
    final url = widget.product.imageUrl;

    if (url == null || url.isEmpty) {
      return ColoredBox(
        color: widget.product.color,
        child: const Center(
          child: Icon(
            Icons.checkroom_outlined,
            size: 52,
            color: Colors.white70,
          ),
        ),
      );
    }

    final isNetwork = url.startsWith('http://') || url.startsWith('https://');

    return isNetwork
        ? Image.network(
            url,
            fit: BoxFit.cover,
            errorBuilder: (_, __, ___) => const Icon(
              Icons.checkroom_outlined,
              size: 65,
              color: AppColors.textSecondary,
            ),
          )
        : Image.asset(
            url,
            fit: BoxFit.cover,
            errorBuilder: (_, __, ___) => const Icon(
              Icons.checkroom_outlined,
              size: 65,
              color: AppColors.textSecondary,
            ),
          );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.background,
        foregroundColor: AppColors.dark,
        elevation: 0,
        title: Text(
          'Virtual Try-On',
          style: AppTheme.heading(size: 21),
        ),
      ),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 820),
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'See how it looks on you',
                    style: AppTheme.heading(size: 27),
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'Upload a full-body photograph or take a new one '
                    'to preview your selected outfit.',
                    style: TextStyle(
                      color: AppColors.textSecondary,
                      height: 1.5,
                    ),
                  ),
                  const SizedBox(height: 24),
                  Text(
                    'SELECTED OUTFIT',
                    style: AppTheme.heading(
                      size: 14,
                      weight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: AppColors.card,
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: Row(
                      children: [
                        ClipRRect(
                          borderRadius: BorderRadius.circular(12),
                          child: SizedBox(
                            width: 90,
                            height: 110,
                            child: _garmentImage(),
                          ),
                        ),
                        const SizedBox(width: 16),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                widget.product.name,
                                style: AppTheme.heading(size: 17),
                              ),
                              const SizedBox(height: 5),
                              Text(
                                widget.product.category,
                                style: const TextStyle(
                                  color: AppColors.textSecondary,
                                ),
                              ),
                              const SizedBox(height: 5),
                              Text(
                                '${widget.product.fabric} · ${rupees(widget.product.rentPerDay)}/day',
                                style: const TextStyle(fontSize: 13),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 28),
                  Text(
                    'YOUR PHOTO',
                    style: AppTheme.heading(
                      size: 14,
                      weight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 12),
                  GestureDetector(
                    onTap: (_loading || _generating) ? null : _showPhotoOptions,
                    child: Container(
                      width: double.infinity,
                      height: 340,
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(18),
                        border: Border.all(
                          color: AppColors.border,
                        ),
                      ),
                      clipBehavior: Clip.antiAlias,
                      child: _loading
                          ? const Center(
                              child: CircularProgressIndicator(),
                            )
                          : _personPhoto != null
                              ? Stack(
                                  fit: StackFit.expand,
                                  children: [
                                    Image.memory(
                                      _personPhoto!,
                                      fit: BoxFit.contain,
                                    ),
                                    Positioned(
                                      right: 12,
                                      top: 12,
                                      child: IconButton.filled(
                                        onPressed: _showPhotoOptions,
                                        icon: const Icon(Icons.edit),
                                      ),
                                    ),
                                  ],
                                )
                              : Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    const Icon(
                                      Icons.add_a_photo_outlined,
                                      size: 55,
                                      color: AppColors.brown,
                                    ),
                                    const SizedBox(height: 16),
                                    Text(
                                      'Add Your Photograph',
                                      style: AppTheme.heading(size: 18),
                                    ),
                                    const SizedBox(height: 8),
                                    const Text(
                                      'Tap here to open camera or gallery',
                                      style: TextStyle(
                                        color: AppColors.textSecondary,
                                      ),
                                    ),
                                  ],
                                ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    'Tip: Use a clear, full-body photograph with '
                    'good lighting and a simple background.',
                    style: TextStyle(
                      color: AppColors.textSecondary,
                      fontSize: 13,
                      height: 1.5,
                    ),
                  ),
                  const SizedBox(height: 24),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton.icon(
                      onPressed: (_personPhoto == null || _loading || _generating)
                          ? null
                          : _generatePreview,
                      icon: _generating
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: AppColors.dark,
                              ),
                            )
                          : const Icon(Icons.auto_awesome),
                      label: Text(_generating
                          ? 'Generating AI Try-On...'
                          : 'Generate Try-On Preview'),
                      style: FilledButton.styleFrom(
                        backgroundColor: AppColors.accent,
                        foregroundColor: AppColors.dark,
                        padding: const EdgeInsets.symmetric(
                          vertical: 17,
                        ),
                      ),
                    ),
                  ),
                  if (_tryOnResult != null) ...[
                    const SizedBox(height: 28),
                    _buildResultCard(_tryOnResult!),
                  ],
                  const SizedBox(height: 12),
                  if (_personPhoto != null)
                    Center(
                      child: TextButton.icon(
                        onPressed: () {
                          setState(() {
                            _personPhoto = null;
                            _tryOnResult = null;
                          });
                        },
                        icon: const Icon(Icons.delete_outline),
                        label: const Text('Remove Photograph'),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildResultCard(Map<String, dynamic> data) {
    final fitScore = data['fitScore'] ?? 94;
    final colorHarmony = data['colorHarmonyScore'] ?? 92;
    final recSize = (data['recommendedSize'] ?? 'M').toString();
    final drapeNotes = (data['drapeNotes'] ?? '').toString();
    final tips = (data['stylingTips'] as List?)
            ?.map((e) => e.toString())
            .toList() ??
        const <String>[];
    final previewB64 = data['previewImageBase64']?.toString();

    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.accent.withOpacity(0.5)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.check_circle, color: AppColors.success),
              const SizedBox(width: 8),
              Text('AI Virtual Try-On Report',
                  style: AppTheme.heading(size: 20)),
            ],
          ),
          const SizedBox(height: 16),
          if (previewB64 != null && previewB64.isNotEmpty) ...[
            ClipRRect(
              borderRadius: BorderRadius.circular(14),
              child: Image.memory(base64Decode(previewB64),
                  height: 280, width: double.infinity, fit: BoxFit.contain),
            ),
            const SizedBox(height: 16),
          ] else if (_personPhoto != null) ...[
            // Side-by-side look preview combining user photo and garment
            Row(
              children: [
                Expanded(
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(12),
                    child: SizedBox(
                      height: 190,
                      child: Image.memory(_personPhoto!, fit: BoxFit.cover),
                    ),
                  ),
                ),
                const Padding(
                  padding: EdgeInsets.symmetric(horizontal: 10),
                  child: Icon(Icons.add_circle_outline,
                      color: AppColors.brown, size: 28),
                ),
                Expanded(
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(12),
                    child: SizedBox(
                      height: 190,
                      child: _garmentImage(),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
          ],
          Wrap(
            spacing: 12,
            runSpacing: 12,
            children: [
              _metricChip('Fit Match', '$fitScore%'),
              _metricChip('Color Harmony', '$colorHarmony%'),
              _metricChip('Recommended Size', recSize),
            ],
          ),
          if (drapeNotes.isNotEmpty) ...[
            const SizedBox(height: 14),
            Text(drapeNotes,
                style: const TextStyle(fontSize: 14, height: 1.5)),
          ],
          if (tips.isNotEmpty) ...[
            const SizedBox(height: 14),
            const Text('Stylist Notes',
                style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
            const SizedBox(height: 6),
            for (final t in tips)
              Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('• ',
                        style: TextStyle(fontWeight: FontWeight.bold)),
                    Expanded(
                        child: Text(t,
                            style: const TextStyle(
                                fontSize: 13, color: AppColors.textSecondary))),
                  ],
                ),
              ),
          ],
          const SizedBox(height: 18),
          CustomButton(
            label: 'Add Recommended Size ($recSize) to Cart',
            leadingIcon: Icons.shopping_cart_outlined,
            expanded: true,
            onPressed: () {
              context.read<CartProvider>().add(
                    CartItem(product: widget.product, days: 3, size: recSize),
                  );
              Navigator.of(context).pushNamed(AppRoutes.cart);
            },
          ),
        ],
      ),
    );
  }

  Widget _metricChip(String label, String value) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: AppColors.background,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label,
              style: const TextStyle(
                  fontSize: 11, color: AppColors.textSecondary)),
          const SizedBox(height: 2),
          Text(value,
              style:
                  const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
        ],
      ),
    );
  }
}
