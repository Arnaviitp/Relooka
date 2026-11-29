import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:relooka/app.dart';

void main() {
  testWidgets('ReLookaApp mounts and renders home, AI chat, lender, rent & about routes',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1440, 900);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    await tester.pumpWidget(const ReLookaApp());
    await tester.pumpAndSettle();
    expect(find.byType(ReLookaApp), findsOneWidget);
    expect(find.text('Rent Your Next Look'), findsOneWidget);

    // Navigate to AI Assistant screen via FloatingActionButton
    await tester.tap(find.text('AI Assistant'));
    await tester.pumpAndSettle();
    expect(find.text('ReLooka AI'), findsOneWidget);
    expect(find.text('Style starts here.'), findsOneWidget);

    // Navigate to Lender screen via navbar
    await tester.tap(find.text('Lender'));
    await tester.pumpAndSettle();
    expect(find.text('Lend Out Your Wardrobe'), findsOneWidget);

    // Navigate to Rent screen via navbar
    await tester.tap(find.text('Rent'));
    await tester.pumpAndSettle();
    expect(find.text('Explore Rental Collections'), findsOneWidget);

    // Navigate to About screen via navbar
    await tester.tap(find.text('About'));
    await tester.pumpAndSettle();
    expect(find.text('How ReLooka Works'), findsOneWidget);
  });
}
