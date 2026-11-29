import 'package:design_tokens/design_tokens.dart';
import 'package:flutter/material.dart';

/// Widgets read semantic colors with `Theme.of(context).extension<AppColors>()!.value`.
@immutable
final class AppColors extends ThemeExtension<AppColors> {
  const AppColors(this.value);

  final SemanticColors value;

  @override
  AppColors copyWith({SemanticColors? value}) => AppColors(value ?? this.value);

  // Themes switch at once; generated token classes are not interpolated.
  @override
  AppColors lerp(AppColors? other, double t) =>
      t < 0.5 || other == null ? this : other;
}

ThemeData buildTheme(SemanticColors colors, Brightness brightness) => ThemeData(
  brightness: brightness,
  fontFamily: CoreTokens.fontFamilySans,
  scaffoldBackgroundColor: colors.canvas,
  materialTapTargetSize: MaterialTapTargetSize.padded,
  colorScheme: ColorScheme(
    brightness: brightness,
    primary: colors.primary,
    onPrimary: colors.onPrimary,
    secondary: colors.secondary,
    onSecondary: colors.onSecondary,
    tertiary: colors.accent,
    onTertiary: colors.onAccent,
    error: colors.error,
    onError: colors.onError,
    surface: colors.surface,
    onSurface: colors.content,
    onSurfaceVariant: colors.contentMuted,
    outline: colors.outline,
  ),
  extensions: [AppColors(colors)],
);

ThemeData lightTheme() => buildTheme(DesignTokens.light, Brightness.light);
ThemeData darkTheme() => buildTheme(DesignTokens.dark, Brightness.dark);
