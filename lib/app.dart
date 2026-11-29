import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'package:relooka/core/app_routes.dart';
import 'package:relooka/core/app_theme.dart';
import 'package:relooka/providers/cart_provider.dart';
import 'package:relooka/providers/listing_provider.dart';
import 'package:relooka/providers/order_provider.dart';
import 'package:relooka/providers/zoom_provider.dart';
import 'package:relooka/services/api_client.dart';
import 'package:relooka/services/auth_service.dart';
import 'package:relooka/services/product_service.dart';

class ReLookaApp extends StatefulWidget {
  const ReLookaApp({super.key});

  @override
  State<ReLookaApp> createState() => _ReLookaAppState();
}

class _ReLookaAppState extends State<ReLookaApp> {
  late final ApiClient _apiClient = ApiClient();
  late final AuthService _authService = AuthService(api: _apiClient);
  late final OrderProvider _orderProvider = OrderProvider(api: _apiClient);
  late final ListingProvider _listingProvider = ListingProvider(api: _apiClient);
  late final ProductService _productService = ProductService(api: _apiClient);

  @override
  void initState() {
    super.initState();
    _restoreSessionIfPresent();
  }

  Future<void> _restoreSessionIfPresent() async {
    await _authService.restoreSession();
    if (_authService.isLoggedIn) {
      await Future.wait([
        _orderProvider.fetchOrdersAndMethods(),
        _listingProvider.fetchMyListings(),
      ]);
    }
  }

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        Provider<ApiClient>.value(value: _apiClient),
        ChangeNotifierProvider(create: (_) => CartProvider()),
        ChangeNotifierProvider<AuthService>.value(value: _authService),
        ChangeNotifierProvider<OrderProvider>.value(value: _orderProvider),
        ChangeNotifierProvider<ListingProvider>.value(value: _listingProvider),
        ChangeNotifierProvider(create: (_) => ZoomProvider()),
        Provider<ProductService>.value(value: _productService),
      ],
      child: Consumer<ZoomProvider>(
        builder: (context, zoomProvider, _) {
          return MaterialApp(
            title: 'ReLooka',
            debugShowCheckedModeBanner: false,
            theme: AppTheme.light,
            initialRoute: AppRoutes.home,
            onGenerateRoute: AppRoutes.onGenerateRoute,
            builder: (context, child) {
              final media = MediaQuery.of(context);
              final scale = zoomProvider.zoom;

              final logicalSize = Size(
                media.size.width / scale,
                media.size.height / scale,
              );

              return ClipRect(
                child: OverflowBox(
                  alignment: Alignment.topLeft,
                  minWidth: logicalSize.width,
                  maxWidth: logicalSize.width,
                  minHeight: logicalSize.height,
                  maxHeight: logicalSize.height,
                  child: Transform.scale(
                    scale: scale,
                    alignment: Alignment.topLeft,
                    child: SizedBox(
                      width: logicalSize.width,
                      height: logicalSize.height,
                      child: MediaQuery(
                        data: media.copyWith(size: logicalSize),
                        child: child ?? const SizedBox.shrink(),
                      ),
                    ),
                  ),
                ),
              );
            },
          );
        },
      ),
    );
  }
}
