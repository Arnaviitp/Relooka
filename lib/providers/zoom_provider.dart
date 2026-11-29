
import 'package:flutter/material.dart';

class ZoomProvider extends ChangeNotifier {
  double _zoom = 1.0;

  double get zoom => _zoom;

  int get percentage => (_zoom * 100).round();

  void increase() {
    setZoom(_zoom + 0.05);
  }

  void decrease() {
    setZoom(_zoom - 0.05);
  }

  void reset() {
    setZoom(1.0);
  }

  void setZoom(double value) {
    final newZoom = value.clamp(0.8, 1.25).toDouble();

    if (_zoom == newZoom) return;

    _zoom = newZoom;
    notifyListeners();
  }
}
