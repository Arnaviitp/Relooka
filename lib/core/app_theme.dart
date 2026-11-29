
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import 'package:relooka/core/app_colors.dart';

class AppTheme {
  AppTheme._();

  static TextStyle heading({
    double size = 24,
    FontWeight weight = FontWeight.w700,
    Color color = AppColors.textPrimary,
    double? height,
  }) =>
      GoogleFonts.playfairDisplay(
        fontSize: size,
        fontWeight: weight,
        color: color,
        height: height,
      );

  // Existing ReLooka theme
  static ThemeData get light => _buildTheme(
        background: AppColors.background,
        surface: AppColors.surface,
        primary: AppColors.accent,
        border: AppColors.border,
        text: AppColors.textPrimary,
        focusedBorder: AppColors.dark,
      );

  // Renting theme - Green
  static ThemeData get rent => _buildTheme(
        background: AppColors.rentBackground,
        surface: AppColors.rentSurface,
        primary: AppColors.rentPrimary,
        border: AppColors.rentBorder,
        text: AppColors.textPrimary,
        focusedBorder: AppColors.rentPrimary,
      );

  // Lending theme - Beige
  static ThemeData get lend => _buildTheme(
        background: AppColors.lendBackground,
        surface: AppColors.lendSurface,
        primary: AppColors.lendPrimary,
        border: AppColors.lendBorder,
        text: AppColors.textPrimary,
        focusedBorder: AppColors.lendPrimary,
      );

  static ThemeData _buildTheme({
    required Color background,
    required Color surface,
    required Color primary,
    required Color border,
    required Color text,
    required Color focusedBorder,
  }) {
    final base = ThemeData(
      useMaterial3: true,
      colorScheme: ColorScheme.fromSeed(
        seedColor: primary,
        surface: background,
      ),
      scaffoldBackgroundColor: background,
    );

    return base.copyWith(
      colorScheme: base.colorScheme.copyWith(
        primary: primary,
        secondary: primary,
      ),
      textTheme: GoogleFonts.interTextTheme(base.textTheme).apply(
        bodyColor: text,
        displayColor: text,
      ),
      dividerColor: border,
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: surface,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 14,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(
            color: focusedBorder,
            width: 1.4,
          ),
        ),
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: primary,
      ),
    );
  }
}
