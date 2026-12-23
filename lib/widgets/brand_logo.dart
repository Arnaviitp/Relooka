import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'package:relooka/core/app_colors.dart';
import 'package:relooka/core/app_theme.dart';

/// "ReLooka" wordmark where the two o's are drawn as one infinity sign.
/// Supports both fixed [width]/[height] boxes (from the latest UI) and [size].
class BrandLogo extends StatelessWidget {
  final double? width;
  final double? height;
  final double? size;
  final Color textColor;

  const BrandLogo({
    super.key,
    this.width,
    this.height,
    this.size,
    this.textColor = AppColors.textPrimary,
  });

  @override
  Widget build(BuildContext context) {
    final fontSize = size ?? (height != null ? height! * 0.44 : 28.0);
    final resolvedWidth = width ?? (size != null ? size! * 3.4 : 110.0);
    final resolvedHeight = height ?? (size != null ? size! * 1.9 : 60.0);

    final fallbackMark = FittedBox(
      fit: BoxFit.contain,
      alignment: Alignment.center,
      child: RichText(
        text: TextSpan(
          style: AppTheme.heading(size: fontSize, color: textColor),
          children: [
            const TextSpan(text: 'Re', style: TextStyle(color: AppColors.accent)),
            const TextSpan(text: 'L'),
            WidgetSpan(
              alignment: PlaceholderAlignment.baseline,
              baseline: TextBaseline.alphabetic,
              child: Padding(
                padding: EdgeInsets.symmetric(horizontal: fontSize * 0.03),
                child: InfinityMark(size: fontSize),
              ),
            ),
            const TextSpan(text: 'ka'),
          ],
        ),
      ),
    );

    return Semantics(
      label: 'ReLooka',
      child: Image.asset(
        'assets/images/relooka_logo.png',
        width: resolvedWidth,
        height: resolvedHeight,
        fit: BoxFit.contain,
        alignment: Alignment.center,
        errorBuilder: (_, __, ___) => SizedBox(
          width: resolvedWidth,
          height: resolvedHeight,
          child: fallbackMark,
        ),
      ),
    );
  }
}

/// A hand-drawn infinity sign (lemniscate) sized to sit where "oo" would.
class InfinityMark extends StatelessWidget {
  final double size;
  final Color color;

  const InfinityMark({
    super.key,
    required this.size,
    this.color = AppColors.accent,
  });

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size * 0.98,
      height: size * 0.5,
      child: CustomPaint(painter: _InfinityPainter(color, size * 0.085)),
    );
  }
}

class _InfinityPainter extends CustomPainter {
  final Color color;
  final double stroke;

  _InfinityPainter(this.color, this.stroke);

  @override
  void paint(Canvas canvas, Size s) {
    final path = Path();
    const steps = 160;
    final rx = (s.width - stroke) / 2;
    final ry = (s.height - stroke) / 2 / 0.35355339;
    for (var i = 0; i <= steps; i++) {
      final t = 2 * math.pi * i / steps;
      final d = 1 + math.sin(t) * math.sin(t);
      final x = s.width / 2 + rx * math.cos(t) / d;
      final y = s.height / 2 + ry * math.sin(t) * math.cos(t) / d;
      if (i == 0) {
        path.moveTo(x, y);
      } else {
        path.lineTo(x, y);
      }
    }
    canvas.drawPath(
      path,
      Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeWidth = stroke
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round
        ..isAntiAlias = true,
    );
  }

  @override
  bool shouldRepaint(covariant _InfinityPainter old) =>
      old.color != color || old.stroke != stroke;
}
