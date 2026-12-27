import 'dart:async';
import 'dart:io';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'config.dart';

/// Alerts while the app is closed. Everything here is off unless the brand file names a Firebase project.
class Push {
  static bool _on = false;
  static final _taps = StreamController<({String? chat, String? ws})>.broadcast();

  static bool get ready => _on;

  /// Someone tapped an alert.
  static Stream<({String? chat, String? ws})> get taps => _taps.stream;

  static Future<void> start() async {
    if (!Config.canPush || _on) return;
    try {
      final f = Config.firebase;
      await Firebase.initializeApp(options: FirebaseOptions(apiKey: f.apiKey, appId: f.appId, messagingSenderId: f.sender, projectId: f.project, iosBundleId: Config.iosBundleId));
      _on = true;
      FirebaseMessaging.onMessageOpenedApp.listen((m) => _taps.add(_target(m)));
    } catch (e) {
      debugPrint('Alerts are off: $e');
    }
  }

  static ({String? chat, String? ws}) _target(RemoteMessage m) => (chat: m.data['chat'] as String?, ws: m.data['ws'] as String?);

  /// The alert that opened the app, if one did.
  static Future<({String? chat, String? ws})?> first() async {
    if (!_on) return null;
    final m = await FirebaseMessaging.instance.getInitialMessage();
    return m == null ? null : _target(m);
  }

  /// Whether the phone lets this app show alerts. null: nobody asked yet, or alerts aren't set up.
  static Future<bool?> allowed() async {
    if (!_on) return null;
    return switch ((await FirebaseMessaging.instance.getNotificationSettings()).authorizationStatus) {
      AuthorizationStatus.authorized || AuthorizationStatus.provisional => true,
      AuthorizationStatus.denied => false,
      _ => null,
    };
  }

  /// Asks for permission, then returns this phone's address for alerts.
  static Future<String?> address({bool ask = false}) async {
    if (!_on) return null;
    try {
      final m = FirebaseMessaging.instance;
      if (ask) await m.requestPermission();
      if (await allowed() != true) return null;
      // An iPhone gets its own address from Apple first, which can take a moment.
      for (var i = 0; Platform.isIOS && i < 10 && await m.getAPNSToken() == null; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 500));
      }
      // The newer register() gives another kind of ID, which Firebase's send address takes in a different way. The server uses this one.
      // ignore: deprecated_member_use
      return await m.getToken();
    } catch (e) {
      debugPrint('No address for alerts: $e');
      return null;
    }
  }

  // ignore: deprecated_member_use
  static Stream<String> get changes => _on ? FirebaseMessaging.instance.onTokenRefresh : const Stream.empty();
}
