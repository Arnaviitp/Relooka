
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'package:relooka/core/app_colors.dart';
import 'package:relooka/core/app_routes.dart';
import 'package:relooka/core/app_theme.dart';
import 'package:relooka/models/product_model.dart';
import 'package:relooka/services/external_link.dart';
import 'package:relooka/services/product_service.dart';
import 'package:relooka/widgets/page_shell.dart';
import 'package:relooka/widgets/product_card.dart';

/// Landing page with entry points to Rent and Lender.
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  late final Future<List<Product>> _future;

  @override
  void initState() {
    super.initState();
    _future = context.read<ProductService>().fetchProducts();
  }

  @override
  Widget build(BuildContext context) {
    final nav = Navigator.of(context);

    return Stack(
      children: [
        PageShell(
          route: AppRoutes.home,
          children: [
            HeroBanner(
              title: 'Rent Your Next Look',
              subtitle:
                  'Wear something special without buying it.\nDiscover outfits for every occasion.',
              buttonLabel: 'Browse Rentals',
              onPressed: () =>
                  nav.pushReplacementNamed(AppRoutes.rent),
            ),

            const SizedBox(height: 32),

            const SectionTitle('What would you like to do?'),

            LayoutBuilder(builder: (context, c) {
              final cols = c.maxWidth >= 700 ? 2 : 1;
              const gap = 16.0;
              final w = (c.maxWidth - gap * (cols - 1)) / cols;

              Widget tile(
                String title,
                String sub,
                IconData icon,
                String route,
                Color color,
              ) =>
                  SizedBox(
                    width: w,
                    child: InkWell(
                      borderRadius: BorderRadius.circular(18),
                      onTap: () => nav.pushReplacementNamed(route),
                      child: Container(
                        padding: const EdgeInsets.all(24),
                        decoration: BoxDecoration(
                          color: color,
                          borderRadius: BorderRadius.circular(18),
                        ),
                        child: Row(children: [
                          Icon(icon, size: 36, color: AppColors.brown),
                          const SizedBox(width: 16),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  title,
                                  style: AppTheme.heading(size: 22),
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  sub,
                                  style: const TextStyle(
                                    color: AppColors.textSecondary,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const Icon(Icons.arrow_forward),
                        ]),
                      ),
                    ),
                  );

              return Wrap(
                spacing: gap,
                runSpacing: gap,
                children: [
                  tile(
                    'Rent an outfit',
                    'Wear it, return it',
                    Icons.event_available_outlined,
                    AppRoutes.rent,
                    const Color(0xFFF1E1CC),
                  ),
                  tile(
                    'Become a lender',
                    'Earn by renting out your wardrobe',
                    Icons.add_a_photo_outlined,
                    AppRoutes.lender,
                    const Color(0xFFE9DCC8),
                  ),
                ],
              );
            }),

            const SizedBox(height: 36),

            const SectionTitle('Trending Now'),

            FutureBuilder<List<Product>>(
              future: _future,
              builder: (context, snap) {
                if (!snap.hasData) {
                  return const Padding(
                    padding: EdgeInsets.all(40),
                    child: Center(child: CircularProgressIndicator()),
                  );
                }

                final items = snap.data!.take(4).toList();

                return LayoutBuilder(builder: (context, c) {
                  final cols = c.maxWidth >= 860 ? 4 : 2;

                  return GridView.builder(
                    shrinkWrap: true,
                    physics: const NeverScrollableScrollPhysics(),
                    itemCount: items.length,
                    gridDelegate:
                        SliverGridDelegateWithFixedCrossAxisCount(
                      crossAxisCount: cols,
                      crossAxisSpacing: 16,
                      mainAxisSpacing: 16,
                      childAspectRatio: 0.66,
                    ),
                    itemBuilder: (_, i) => ProductCard(
                      product: items[i],
                      onTap: () => nav.pushNamed(
                        AppRoutes.product,
                        arguments: items[i],
                      ),
                    ),
                  );
                });
              },
            ),

            const SizedBox(height: 32),

            const FeatureStrip(items: [
              FeatureItem(
                Icons.event_available_outlined,
                'Flexible Rentals',
                'Choose the duration that fits you',
              ),
              FeatureItem(
                Icons.verified_user_outlined,
                'Quality Assured',
                'Clean, well-maintained outfits',
              ),
              FeatureItem(
                Icons.eco_outlined,
                'Sustainable Fashion',
                'Look good while reducing waste',
              ),
            ]),

            const SizedBox(height: 36),

            const _HomeFooter(),
          ],
        ),

        // Floating AI Assistant button.
        Positioned(
          right: 24,
          bottom: 24,
          child: SafeArea(
            child: FloatingActionButton.extended(
              heroTag: 'home_ai_assistant',
              backgroundColor: AppColors.dark,
              foregroundColor: Colors.white,
              elevation: 6,
              icon: const Icon(Icons.auto_awesome),
              label: const Text(
                'AI Assistant',
                style: TextStyle(
                  fontWeight: FontWeight.w600,
                ),
              ),
              onPressed: () {
                Navigator.of(context).pushNamed(AppRoutes.aiChat);
              },
            ),
          ),
        ),
      ],
    );
  }
}

/// Footer containing brand information, FAQs and customer support.
class _HomeFooter extends StatelessWidget {
  const _HomeFooter();

  static const _faqs = [
    (
      'How does lending work?',
      'Browse the available outfits, select the one you want and follow the rental process to place your order.'
    ),
    (
      'How can I become a lender?',
      'Create a ReLooka account and visit the Lender section to begin listing your outfits.'
    ),
    (
      'How are outfits verified?',
      'Outfit listings go through a photo review process before approval.'
    ),
    (
      'Can I cancel or return an order?',
      'Cancellation and return details will be provided in the rental policy section.'
    ),
    (
      'How do I get help with an order?',
      'Contact details for customer support will be published here soon.'
    ),
  ];

  @override
  Widget build(BuildContext context) {
    final width = MediaQuery.of(context).size.width;
    final isWide = width >= 850;

    return Container(
      width: double.infinity,
      decoration: BoxDecoration(
        color: AppColors.dark,
        borderRadius: BorderRadius.circular(18),
      ),
      padding: EdgeInsets.symmetric(
        horizontal: isWide ? 36 : 22,
        vertical: 36,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          LayoutBuilder(
            builder: (context, constraints) {
              if (isWide) {
                return Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      flex: 2,
                      child: _brandSection(),
                    ),
                    const SizedBox(width: 28),
                    Expanded(
                      flex: 3,
                      child: _faqSection(),
                    ),
                    const SizedBox(width: 28),
                    Expanded(
                      flex: 2,
                      child: _supportSection(),
                    ),
                  ],
                );
              }

              return Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _brandSection(),
                  const SizedBox(height: 32),
                  _faqSection(),
                  const SizedBox(height: 32),
                  _supportSection(),
                ],
              );
            },
          ),

          const SizedBox(height: 30),
          const Divider(color: Colors.white24),
          const SizedBox(height: 16),

          const Text(
            '© ReLooka. All rights reserved.',
            style: TextStyle(
              color: Colors.white70,
              fontSize: 12,
            ),
          ),
        ],
      ),
    );
  }

  Widget _brandSection() {
    const socials = [
      (
        label: 'Instagram',
        url: 'https://instagram.com/official_relooka',
        icon: Icons.camera_alt_outlined,
      ),
      (
        label: 'Facebook',
        url: 'https://www.facebook.com/people/ReLooka/61596414046943/',
        icon: Icons.facebook_outlined,
      ),
      (
        label: 'X',
        url: 'https://x.com/relooka_',
        icon: Icons.alternate_email,
      ),
      (
        label: 'LinkedIn',
        url: 'https://www.linkedin.com/company/relooka-fashion/',
        icon: Icons.business_center_outlined,
      ),
      (
        label: 'YouTube',
        url: 'https://www.youtube.com/@ReLookaOfficial',
        icon: Icons.play_circle_outline,
      ),
      (
        label: 'Linktree',
        url: 'https://linktr.ee/relooka',
        icon: Icons.link,
      ),
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text(
          'ReLooka',
          style: TextStyle(
            color: Colors.white,
            fontSize: 27,
            fontWeight: FontWeight.bold,
          ),
        ),
        const SizedBox(height: 12),
        const Text(
          'Wear more. Waste less.\n'
          'Discover fashion through renting and sharing.',
          style: TextStyle(
            color: Colors.white70,
            height: 1.6,
          ),
        ),
        const SizedBox(height: 20),
        const Text(
          'Follow Us',
          style: TextStyle(
            color: Colors.white,
            fontSize: 14,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 10),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final social in socials)
              Tooltip(
                message: social.url,
                child: InkWell(
                  onTap: () => openExternalUrl(social.url),
                  borderRadius: BorderRadius.circular(20),
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 6,
                    ),
                    decoration: BoxDecoration(
                      color: Colors.white.withOpacity(0.08),
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(
                        color: Colors.white24,
                      ),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          social.icon,
                          color: Colors.white,
                          size: 14,
                        ),
                        const SizedBox(width: 6),
                        Text(
                          social.label,
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 12,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }

  Widget _faqSection() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text(
          'FAQs',
          style: TextStyle(
            color: Colors.white,
            fontSize: 18,
            fontWeight: FontWeight.bold,
          ),
        ),
        const SizedBox(height: 12),

        for (final faq in _faqs)
          Theme(
            data: ThemeData.dark().copyWith(
              dividerColor: Colors.white24,
              unselectedWidgetColor: Colors.white70,
            ),
            child: ExpansionTile(
              tilePadding: EdgeInsets.zero,
              childrenPadding: const EdgeInsets.only(
                left: 4,
                right: 4,
                bottom: 12,
              ),
              iconColor: AppColors.accent,
              collapsedIconColor: Colors.white70,
              title: Text(
                faq.$1,
                style: const TextStyle(
                  color: Colors.white,
                  fontSize: 13,
                  fontWeight: FontWeight.w500,
                ),
              ),
              children: [
                Align(
                  alignment: Alignment.centerLeft,
                  child: Text(
                    faq.$2,
                    style: const TextStyle(
                      color: Colors.white70,
                      fontSize: 13,
                      height: 1.5,
                    ),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }

  Widget _supportSection() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: const [
        Text(
          'Customer Support',
          style: TextStyle(
            color: Colors.white,
            fontSize: 18,
            fontWeight: FontWeight.bold,
          ),
        ),
        SizedBox(height: 16),

        Text(
          'Customer Care',
          style: TextStyle(
            color: Colors.white,
            fontWeight: FontWeight.w600,
          ),
        ),
        SizedBox(height: 5),
        SelectableText(
          '+91 70448 19291',
          style: TextStyle(
            color: Colors.white70,
            fontSize: 13,
          ),
        ),

        SizedBox(height: 18),

        Text(
          'Email Support',
          style: TextStyle(
            color: Colors.white,
            fontWeight: FontWeight.w600,
          ),
        ),
        SizedBox(height: 5),
        SelectableText(
          'relooka.connect@gmail.com',
          style: TextStyle(
            color: Colors.white70,
            fontSize: 13,
          ),
        ),

        SizedBox(height: 18),

        Text(
          'Report an Issue',
          style: TextStyle(
            color: Colors.white70,
            fontSize: 13,
          ),
        ),
      ],
    );
  }
}
