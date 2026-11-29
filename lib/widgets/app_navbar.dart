import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'package:relooka/core/app_colors.dart';
import 'package:relooka/core/app_routes.dart';
import 'package:relooka/core/app_theme.dart';
import 'package:relooka/providers/cart_provider.dart';
import 'package:relooka/providers/zoom_provider.dart';
import 'package:relooka/services/auth_service.dart';
import 'package:relooka/widgets/brand_logo.dart';

class AppNavbar extends StatelessWidget implements PreferredSizeWidget {
  final String? current;

  const AppNavbar({super.key, this.current});

  static const wideBreakpoint = 1100.0;

  static const _items = <(String, String)>[
    ('Home', AppRoutes.home),
    ('Explore', AppRoutes.explore),
    ('Rent', AppRoutes.rent),
    ('Lender', AppRoutes.lender),
    ('About', AppRoutes.about),
  ];

  @override
  Size get preferredSize => const Size.fromHeight(116);

  void _go(BuildContext context, String route) {
    if (route == current) return;
    Navigator.of(context).pushReplacementNamed(route);
  }

  @override
  Widget build(BuildContext context) {
    final wide = MediaQuery.of(context).size.width >= wideBreakpoint;

    return Material(
      color: AppColors.background,
      elevation: 0,
      child: Container(
        height: wide ? 76 : 116,
        decoration: const BoxDecoration(
          border: Border(
            bottom: BorderSide(color: AppColors.border),
          ),
        ),
        padding: EdgeInsets.symmetric(horizontal: wide ? 40 : 16),
        child: SafeArea(
          bottom: false,
          child: wide
              ? _buildDesktopNavbar(context)
              : _buildMobileNavbar(context),
        ),
      ),
    );
  }

  // DESKTOP NAVBAR
  Widget _buildDesktopNavbar(BuildContext context) {
    return Row(
      children: [
        InkWell(
          onTap: () => _go(context, AppRoutes.home),
          child: const BrandLogo(
            width: 125,
            height: 68,
          ),
        ),
        const SizedBox(width: 24),
        for (final item in _items)
          _NavLink(
            label: item.$1,
            selected: item.$2 == current,
            onTap: () => _go(context, item.$2),
          ),
        const SizedBox(width: 12),
        Expanded(
          child: Align(
            alignment: Alignment.centerRight,
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 300),
              child: const _SearchBox(closeOnSubmit: false),
            ),
          ),
        ),
        const SizedBox(width: 8),
        _AiChatButton(current: current),
        const SizedBox(width: 4),
        const _ZoomControls(),
        const _CartButton(),
        const _AccountButton(),
      ],
    );
  }

  // MOBILE NAVBAR
  Widget _buildMobileNavbar(BuildContext context) {
    return Column(
      children: [
        SizedBox(
          height: 64,
          child: Row(
            children: [
              InkWell(
                onTap: () => _go(context, AppRoutes.home),
                child: const BrandLogo(
                  width: 112,
                  height: 58,
                ),
              ),
              const Spacer(),
              IconButton(
                tooltip: 'Search',
                visualDensity: VisualDensity.compact,
                onPressed: () => _openSearch(context),
                icon: const Icon(Icons.search),
              ),
              _AiChatButton(current: current),
              const _CartButton(),
              const _AccountButton(),
            ],
          ),
        ),
        SizedBox(
          height: 48,
          child: Row(
            children: [
              Expanded(
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      for (final item in _items)
                        _NavLink(
                          label: item.$1,
                          selected: item.$2 == current,
                          onTap: () => _go(context, item.$2),
                          compact: true,
                        ),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 4),
              const _ZoomControls(),
            ],
          ),
        ),
      ],
    );
  }

  // MOBILE SEARCH
  void _openSearch(BuildContext context) {
    showModalBottomSheet(
      context: context,
      backgroundColor: AppColors.background,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(20),
        ),
      ),
      builder: (sheet) => SafeArea(
        child: Padding(
          padding: EdgeInsets.fromLTRB(
            16,
            20,
            16,
            20 + MediaQuery.of(sheet).viewInsets.bottom,
          ),
          child: const _SearchBox(closeOnSubmit: true),
        ),
      ),
    );
  }
}

// AI CHAT BUTTON
class _AiChatButton extends StatelessWidget {
  final String? current;

  const _AiChatButton({this.current});

  @override
  Widget build(BuildContext context) {
    final selected = current == AppRoutes.aiChat;

    return IconButton(
      tooltip: 'ReLooka AI Assistant',
      visualDensity: VisualDensity.compact,
      onPressed: () {
        if (!selected) {
          Navigator.of(context).pushReplacementNamed(
            AppRoutes.aiChat,
          );
        }
      },
      style: IconButton.styleFrom(
        backgroundColor: selected ? AppColors.dark : Colors.transparent,
        foregroundColor: selected ? Colors.white : AppColors.textPrimary,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
        ),
      ),
      icon: const Icon(
        Icons.auto_awesome,
        size: 21,
      ),
    );
  }
}

// NAVIGATION LINK
class _NavLink extends StatelessWidget {
  final String label;
  final bool selected;
  final VoidCallback onTap;
  final bool compact;

  const _NavLink({
    required this.label,
    required this.selected,
    required this.onTap,
    this.compact = false,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 2),
      child: InkWell(
        borderRadius: BorderRadius.circular(24),
        onTap: onTap,
        child: Container(
          padding: EdgeInsets.symmetric(
            horizontal: compact ? 11 : 16,
            vertical: compact ? 7 : 8,
          ),
          decoration: BoxDecoration(
            color: selected ? AppColors.dark : Colors.transparent,
            borderRadius: BorderRadius.circular(24),
          ),
          child: Text(
            label,
            style: AppTheme.heading(
              size: compact ? 13 : 16,
              weight: FontWeight.w600,
              color: selected ? Colors.white : AppColors.textPrimary,
            ),
          ),
        ),
      ),
    );
  }
}

// SEARCH FIELD
class _SearchBox extends StatelessWidget {
  final bool closeOnSubmit;
  const _SearchBox({this.closeOnSubmit = false});

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 42,
      child: TextField(
        autofocus: closeOnSubmit,
        textInputAction: TextInputAction.search,
        onSubmitted: (q) {
          final nav = Navigator.of(context);
          if (closeOnSubmit && nav.canPop()) {
            nav.pop();
          }
          nav.pushNamed(
            AppRoutes.explore,
            arguments: q,
          );
        },
        style: const TextStyle(fontSize: 14),
        decoration: InputDecoration(
          hintText: 'Search for clothes, brand or style...',
          hintStyle: const TextStyle(
            fontSize: 13,
            color: AppColors.textSecondary,
          ),
          prefixIcon: const Icon(Icons.search, size: 20),
          contentPadding: EdgeInsets.zero,
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(24),
            borderSide: const BorderSide(color: AppColors.border),
          ),
          enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(24),
            borderSide: const BorderSide(color: AppColors.border),
          ),
        ),
      ),
    );
  }
}

// COMPACT ZOOM CONTROLS
class _ZoomControls extends StatelessWidget {
  const _ZoomControls();

  @override
  Widget build(BuildContext context) {
    final zoom = context.watch<ZoomProvider>();

    return Container(
      height: 30,
      padding: const EdgeInsets.symmetric(horizontal: 2),
      decoration: BoxDecoration(
        border: Border.all(color: AppColors.border),
        borderRadius: BorderRadius.circular(18),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          InkWell(
            onTap: zoom.zoom > 0.8 ? zoom.decrease : null,
            borderRadius: BorderRadius.circular(16),
            child: SizedBox(
              width: 25,
              height: 28,
              child: Icon(
                Icons.remove,
                size: 15,
                color: zoom.zoom > 0.8
                    ? AppColors.textPrimary
                    : AppColors.textSecondary,
              ),
            ),
          ),
          InkWell(
            onTap: zoom.reset,
            borderRadius: BorderRadius.circular(8),
            child: SizedBox(
              width: 34,
              height: 28,
              child: Center(
                child: Text(
                  '${zoom.percentage}%',
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: AppColors.textPrimary,
                  ),
                ),
              ),
            ),
          ),
          InkWell(
            onTap: zoom.zoom < 1.25 ? zoom.increase : null,
            borderRadius: BorderRadius.circular(16),
            child: SizedBox(
              width: 25,
              height: 28,
              child: Icon(
                Icons.add,
                size: 15,
                color: zoom.zoom < 1.25
                    ? AppColors.textPrimary
                    : AppColors.textSecondary,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

// CART BUTTON
class _CartButton extends StatelessWidget {
  const _CartButton();

  @override
  Widget build(BuildContext context) {
    final count = context.watch<CartProvider>().count;

    return IconButton(
      tooltip: 'Cart',
      visualDensity: VisualDensity.compact,
      onPressed: () => Navigator.of(context).pushNamed(AppRoutes.cart),
      icon: Badge(
        isLabelVisible: count > 0,
        label: Text('$count'),
        child: const Icon(Icons.shopping_cart_outlined),
      ),
    );
  }
}

// ACCOUNT BUTTON
class _AccountButton extends StatelessWidget {
  const _AccountButton();

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthService>();

    return IconButton(
      tooltip: auth.isLoggedIn ? 'Profile (${auth.name})' : 'Log in',
      visualDensity: VisualDensity.compact,
      onPressed: () {
        Navigator.of(context).pushNamed(
          auth.isLoggedIn ? AppRoutes.profile : AppRoutes.login,
        );
      },
      icon: Icon(
        auth.isLoggedIn ? Icons.person : Icons.person_outline,
      ),
    );
  }
}
