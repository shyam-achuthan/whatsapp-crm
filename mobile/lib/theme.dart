import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'config.dart';

double _light(Color c) => c.computeLuminance();
double contrast(Color a, Color b) {
  final x = _light(a), y = _light(b);
  return ((x > y ? x : y) + 0.05) / ((x > y ? y : x) + 0.05);
}

/// Text on a brand's colour: white where that still looks right, otherwise ink. The same rule as the website.
Color onColor(Color c) => contrast(c, Colors.white) >= 4 ? Colors.white : const Color(0xFF221510);

/// A few middling colours are hard to read under white and ink alike. Those are moved a little until text on them is clear.
Color fillColor(Color c) {
  final on = onColor(c), to = on == Colors.white ? Colors.black : Colors.white;
  var out = c;
  for (var i = 1; i < 40 && contrast(out, on) < 4.5; i++) {
    out = Color.lerp(c, to, i * 0.02)!;
  }
  return out;
}

extension LookOf on BuildContext {
  Look get look => Theme.of(this).extension<Look>()!;
}

/// The phone's own bars take the app's colours, so there is no black or grey strip around it.
SystemUiOverlayStyle barsFor(Look look, Brightness b) {
  final icons = b == Brightness.light ? Brightness.dark : Brightness.light;
  return SystemUiOverlayStyle(statusBarColor: Colors.transparent, statusBarIconBrightness: icons, statusBarBrightness: b, systemNavigationBarColor: look.surface, systemNavigationBarIconBrightness: icons, systemNavigationBarDividerColor: Colors.transparent);
}

ThemeData themeFor(Look raw, Brightness b) {
  final look = raw.copyWith(accent: fillColor(raw.accent)), on = onColor(look.accent);
  final scheme = ColorScheme.fromSeed(seedColor: look.accent, brightness: b).copyWith(
    primary: look.accent, onPrimary: on, secondary: look.accent, onSecondary: on, secondaryContainer: look.soft, onSecondaryContainer: look.text, primaryContainer: look.soft, onPrimaryContainer: look.text,
    surface: look.background, onSurface: look.text, onSurfaceVariant: look.muted, surfaceContainerLowest: look.surface, surfaceContainerLow: look.surface, surfaceContainer: look.surface, surfaceContainerHigh: look.surface, surfaceContainerHighest: look.soft,
    outline: look.muted, outlineVariant: look.line, error: look.bad, onError: onColor(look.bad), surfaceTint: Colors.transparent,
  );
  final round = RoundedRectangleBorder(borderRadius: BorderRadius.circular(10));
  final base = ThemeData(colorScheme: scheme, scaffoldBackgroundColor: look.background, extensions: [look], splashFactory: InkSparkle.splashFactory);
  final t = base.textTheme;
  return base.copyWith(
    textTheme: t.copyWith(
      headlineSmall: t.headlineSmall?.copyWith(fontWeight: FontWeight.w700, letterSpacing: -0.6, height: 1.2),
      titleLarge: t.titleLarge?.copyWith(fontWeight: FontWeight.w700, letterSpacing: -0.4),
      titleMedium: t.titleMedium?.copyWith(fontWeight: FontWeight.w600, letterSpacing: -0.1),
      bodyLarge: t.bodyLarge?.copyWith(letterSpacing: 0),
      bodyMedium: t.bodyMedium?.copyWith(fontSize: 15, height: 1.45, letterSpacing: 0),
      bodySmall: t.bodySmall?.copyWith(fontSize: 13, color: look.muted, height: 1.4, letterSpacing: 0),
    ),
    appBarTheme: AppBarTheme(systemOverlayStyle: barsFor(look, b), backgroundColor: look.background, foregroundColor: look.text, elevation: 0, scrolledUnderElevation: 0, centerTitle: false),
    dividerTheme: DividerThemeData(color: look.line, space: 1, thickness: 1),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size(64, 48), shape: round, textStyle: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15))),
    outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(minimumSize: const Size(64, 44), shape: round, foregroundColor: look.text, backgroundColor: look.surface, side: BorderSide(color: look.line), textStyle: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15))),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(foregroundColor: look.text, textStyle: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15))),
    inputDecorationTheme: InputDecorationTheme(
      filled: true, fillColor: look.surface, contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide(color: look.muted)),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide(color: look.muted.withValues(alpha: 0.6))),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide(color: look.text, width: 2)),
    ),
    bottomSheetTheme: BottomSheetThemeData(backgroundColor: look.background, showDragHandle: true, dragHandleColor: look.line, shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(18)))),
    snackBarTheme: SnackBarThemeData(behavior: SnackBarBehavior.floating, backgroundColor: look.text, contentTextStyle: TextStyle(color: look.background, fontSize: 15), shape: round),
    chipTheme: ChipThemeData(backgroundColor: look.background, selectedColor: look.text, side: BorderSide(color: look.line), showCheckmark: false, labelStyle: TextStyle(color: look.text, fontWeight: FontWeight.w600), secondaryLabelStyle: TextStyle(color: look.background, fontWeight: FontWeight.w600), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(9))),
    listTileTheme: ListTileThemeData(iconColor: look.muted, titleTextStyle: TextStyle(color: look.text, fontSize: 16, fontWeight: FontWeight.w500), subtitleTextStyle: TextStyle(color: look.muted, fontSize: 13.5)),
    floatingActionButtonTheme: FloatingActionButtonThemeData(backgroundColor: look.accent, foregroundColor: on, elevation: 2, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
  );
}
