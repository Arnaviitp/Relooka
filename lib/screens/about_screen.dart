
import 'package:flutter/material.dart';

import 'package:relooka/core/app_colors.dart';
import 'package:relooka/core/app_routes.dart';
import 'package:relooka/core/app_theme.dart';
import 'package:relooka/widgets/brand_logo.dart';
import 'package:relooka/widgets/custom_button.dart';
import 'package:relooka/widgets/page_shell.dart';

class AboutScreen extends StatelessWidget {
  const AboutScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return PageShell(
      route: AppRoutes.about,
      children: [
        // ABOUT HEADER
        Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Text('About', style: AppTheme.heading(size: 40)),
            const SizedBox(width: 14),
            const Padding(
              padding: EdgeInsets.only(bottom: 2),
              child: BrandLogo(width: 130, height: 72),
            ),
          ],
        ),

        const SizedBox(height: 16),

        const Text(
          'ReLooka is a rental platform for ethnic wear. Rent an outfit for '
          'a special occasion, or list the pieces sitting in your wardrobe '
          'so they can be worn and loved again.\n\n'
          'Every listing is verified with live camera photos, and every '
          'outfit is cleaned and quality-checked, so you can look good while '
          'keeping fashion circular.',
          style: TextStyle(
            fontSize: 17,
            height: 1.6,
            color: AppColors.textSecondary,
          ),
        ),

        const SizedBox(height: 24),

        Wrap(
          spacing: 12,
          runSpacing: 12,
          children: [
            CustomButton(
              label: 'Start Renting',
              onPressed: () => Navigator.of(context)
                  .pushReplacementNamed(AppRoutes.rent),
            ),
            CustomButton(
              label: 'Become a Lender',
              style: CustomButtonStyle.outline,
              onPressed: () => Navigator.of(context)
                  .pushReplacementNamed(AppRoutes.lender),
            ),
          ],
        ),

        const SizedBox(height: 40),

        // FEATURES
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

        const SizedBox(height: 64),

        // HOW RELOOKA WORKS
        const _SectionHeading(
          title: 'How ReLooka Works',
          subtitle: 'A simpler way to experience fashion.',
        ),

        const SizedBox(height: 24),

        LayoutBuilder(
          builder: (context, constraints) {
            final columns = constraints.maxWidth >= 800 ? 3 : 1;

            return GridView.count(
              crossAxisCount: columns,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              crossAxisSpacing: 18,
              mainAxisSpacing: 18,
              childAspectRatio: columns == 3 ? 1.2 : 2.2,
              children: const [
                _StepCard(
                  number: '01',
                  icon: Icons.search_rounded,
                  title: 'Discover',
                  description:
                      'Explore outfits and find something suitable for your occasion.',
                ),
                _StepCard(
                  number: '02',
                  icon: Icons.shopping_bag_outlined,
                  title: 'Rent',
                  description:
                      'Choose your outfit and complete the rental process.',
                ),
                _StepCard(
                  number: '03',
                  icon: Icons.replay_rounded,
                  title: 'Return',
                  description:
                      'Return the outfit after your rental period.',
                ),
              ],
            );
          },
        ),

        const SizedBox(height: 64),

        // TWO SIDES OF RELOOKA
        const _SectionHeading(
          title: 'One Platform. Two Possibilities.',
          subtitle:
              'Whether you want to rent or share, ReLooka brings both together.',
        ),

        const SizedBox(height: 24),

        LayoutBuilder(
          builder: (context, constraints) {
            final isWide = constraints.maxWidth >= 700;

            final renterCard = _AudienceCard(
              icon: Icons.checkroom_outlined,
              title: 'For Renters',
              description:
                  'Discover outfits for weddings, celebrations and '
                  'special occasions without purchasing every outfit.',
              buttonLabel: 'Explore Outfits',
              onPressed: () => Navigator.of(context)
                  .pushReplacementNamed(AppRoutes.rent),
              background: const Color(0xFFF0E2D0),
              iconColor: const Color(0xFF76513B),
            );

            final lenderCard = _AudienceCard(
              icon: Icons.inventory_2_outlined,
              title: 'For Lenders',
              description:
                  'Make your wardrobe available to others and earn '
                  'when your outfits are rented.',
              buttonLabel: 'List Your Outfit',
              onPressed: () => Navigator.of(context)
                  .pushReplacementNamed(AppRoutes.lender),
              background: const Color(0xFFE9DCC8),
              iconColor: const Color(0xFF76513B),
            );

            if (isWide) {
              return Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(child: renterCard),
                  const SizedBox(width: 18),
                  Expanded(child: lenderCard),
                ],
              );
            }

            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                renterCard,
                const SizedBox(height: 18),
                lenderCard,
              ],
            );
          },
        ),

        const SizedBox(height: 64),

        // CLOSING BANNER
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(
            horizontal: 28,
            vertical: 42,
          ),
          decoration: BoxDecoration(
            gradient: const LinearGradient(
              colors: [
                Color(0xFF382A24),
                Color(0xFF672B35),
              ],
              begin: Alignment.centerLeft,
              end: Alignment.centerRight,
            ),
            borderRadius: BorderRadius.circular(20),
          ),
          child: Column(
            children: [
              const Icon(
                Icons.all_inclusive_rounded,
                size: 42,
                color: Color(0xFFFFB817),
              ),
              const SizedBox(height: 16),
              Text(
                'Fashion Deserves More Than One Occasion.',
                textAlign: TextAlign.center,
                style: AppTheme.heading(
                  size: 28,
                  color: Colors.white,
                ),
              ),
              const SizedBox(height: 12),
              const Text(
                'Discover a different way to wear, share and experience fashion.',
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: Colors.white70,
                  fontSize: 15,
                  height: 1.5,
                ),
              ),
              const SizedBox(height: 24),
              CustomButton(
                label: 'Explore ReLooka',
                onPressed: () => Navigator.of(context)
                    .pushReplacementNamed(AppRoutes.explore),
              ),
            ],
          ),
        ),

        const SizedBox(height: 24),
      ],
    );
  }
}

// SECTION HEADING
class _SectionHeading extends StatelessWidget {
  final String title;
  final String subtitle;

  const _SectionHeading({
    required this.title,
    required this.subtitle,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(title, style: AppTheme.heading(size: 29)),
        const SizedBox(height: 8),
        Text(
          subtitle,
          style: const TextStyle(
            color: AppColors.textSecondary,
            fontSize: 15,
            height: 1.5,
          ),
        ),
      ],
    );
  }
}

// HOW IT WORKS CARD
class _StepCard extends StatelessWidget {
  final String number;
  final IconData icon;
  final String title;
  final String description;

  const _StepCard({
    required this.number,
    required this.icon,
    required this.title,
    required this.description,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(22),
      decoration: BoxDecoration(
        color: const Color(0xFFF0E6D9),
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Icon(
                icon,
                size: 32,
                color: const Color(0xFF9A6816),
              ),
              Text(
                number,
                style: const TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.bold,
                  color: Color(0xFFB99B78),
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Text(title, style: AppTheme.heading(size: 21)),
          const SizedBox(height: 7),
          Text(
            description,
            style: const TextStyle(
              color: AppColors.textSecondary,
              fontSize: 13,
              height: 1.5,
            ),
          ),
        ],
      ),
    );
  }
}

// RENTER AND LENDER CARDS
class _AudienceCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String description;
  final String buttonLabel;
  final VoidCallback onPressed;
  final Color background;
  final Color iconColor;

  const _AudienceCard({
    required this.icon,
    required this.title,
    required this.description,
    required this.buttonLabel,
    required this.onPressed,
    required this.background,
    required this.iconColor,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(26),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(18),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 42, color: iconColor),
          const SizedBox(height: 18),
          Text(title, style: AppTheme.heading(size: 24)),
          const SizedBox(height: 10),
          Text(
            description,
            style: const TextStyle(
              color: AppColors.textSecondary,
              fontSize: 14,
              height: 1.6,
            ),
          ),
          const SizedBox(height: 22),
          CustomButton(
            label: buttonLabel,
            onPressed: onPressed,
          ),
        ],
      ),
    );
  }
}
