import 'dart:io';
import 'package:flutter/material.dart';

/// What the brand file decided when this app was built. See brands/default/brand.json.
abstract final class Config {
  static const name = String.fromEnvironment('APP_NAME', defaultValue: 'CRM Agent');

  /// Empty when people type the address of their own server.
  static const server = String.fromEnvironment('SERVER_URL');
  static const followBrandColor = bool.fromEnvironment('FOLLOW_BRAND_COLOR');

  static const _project = String.fromEnvironment('FIREBASE_PROJECT_ID');
  static const _sender = String.fromEnvironment('FIREBASE_SENDER_ID');
  static const iosBundleId = String.fromEnvironment('IOS_BUNDLE_ID');
  static final ({String project, String sender, String appId, String apiKey}) firebase = (
    project: _project,
    sender: _sender,
    appId: Platform.isIOS ? const String.fromEnvironment('FIREBASE_IOS_APP_ID') : const String.fromEnvironment('FIREBASE_ANDROID_APP_ID'),
    apiKey: Platform.isIOS ? const String.fromEnvironment('FIREBASE_IOS_API_KEY') : const String.fromEnvironment('FIREBASE_ANDROID_API_KEY'),
  );

  /// Whether alerts can arrive while the app is closed.
  static bool get canPush => firebase.project.isNotEmpty && firebase.appId.isNotEmpty && firebase.apiKey.isNotEmpty;

  static Color _color(String hex) => Color(0xFF000000 | int.parse(hex, radix: 16));
  static final light = Look(
    accent: _color(const String.fromEnvironment('COLOR_ACCENT', defaultValue: 'D9480F')),
    background: _color(const String.fromEnvironment('COLOR_BACKGROUND', defaultValue: 'FBF8F2')),
    surface: _color(const String.fromEnvironment('COLOR_SURFACE', defaultValue: 'FFFEFB')),
    soft: _color(const String.fromEnvironment('COLOR_SOFT', defaultValue: 'F3EDE2')),
    line: _color(const String.fromEnvironment('COLOR_LINE', defaultValue: 'E8DFD0')),
    text: _color(const String.fromEnvironment('COLOR_TEXT', defaultValue: '221510')),
    muted: _color(const String.fromEnvironment('COLOR_MUTED', defaultValue: '6D5D50')),
    note: _color(const String.fromEnvironment('COLOR_NOTE', defaultValue: 'FFF5D6')),
    good: _color(const String.fromEnvironment('COLOR_GOOD', defaultValue: '1C6B3C')),
    bad: _color(const String.fromEnvironment('COLOR_BAD', defaultValue: 'A8231A')),
  );
  static final dark = Look(
    accent: _color(const String.fromEnvironment('DARK_ACCENT', defaultValue: 'F0763F')),
    background: _color(const String.fromEnvironment('DARK_BACKGROUND', defaultValue: '171210')),
    surface: _color(const String.fromEnvironment('DARK_SURFACE', defaultValue: '211A17')),
    soft: _color(const String.fromEnvironment('DARK_SOFT', defaultValue: '2C2420')),
    line: _color(const String.fromEnvironment('DARK_LINE', defaultValue: '3B312B')),
    text: _color(const String.fromEnvironment('DARK_TEXT', defaultValue: 'F5EEE6')),
    muted: _color(const String.fromEnvironment('DARK_MUTED', defaultValue: 'B5A698')),
    note: _color(const String.fromEnvironment('DARK_NOTE', defaultValue: '40351A')),
    good: _color(const String.fromEnvironment('DARK_GOOD', defaultValue: '7CCB9A')),
    bad: _color(const String.fromEnvironment('DARK_BAD', defaultValue: 'FF9A8F')),
  );
}

/// The colours of one brand, in one brightness.
@immutable
class Look extends ThemeExtension<Look> {
  const Look({required this.accent, required this.background, required this.surface, required this.soft, required this.line, required this.text, required this.muted, required this.note, required this.good, required this.bad});
  final Color accent, background, surface, soft, line, text, muted, note, good, bad;

  @override
  Look copyWith({Color? accent}) => Look(accent: accent ?? this.accent, background: background, surface: surface, soft: soft, line: line, text: text, muted: muted, note: note, good: good, bad: bad);
  @override
  Look lerp(Look? o, double t) {
    if (o == null) return this;
    Color m(Color a, Color b) => Color.lerp(a, b, t)!;
    return Look(accent: m(accent, o.accent), background: m(background, o.background), surface: m(surface, o.surface), soft: m(soft, o.soft), line: m(line, o.line), text: m(text, o.text), muted: m(muted, o.muted), note: m(note, o.note), good: m(good, o.good), bad: m(bad, o.bad));
  }
}
