import 'dart:async';
import 'dart:io';
import 'dart:math';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';
import 'api.dart';
import 'config.dart';
import 'live.dart';
import 'models.dart';
import 'push.dart';

/// Small things kept on the phone, encrypted by the phone itself: the sign-in and unfinished replies. Chats are never saved.
abstract class Vault {
  Future<String?> read(String key);
  Future<void> write(String key, String? value);
  Future<Map<String, String>> all();
}

class PhoneVault implements Vault {
  // On an iPhone it opens after the first unlock and never leaves the phone in a backup.
  static const _s = FlutterSecureStorage(iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock_this_device));
  @override
  Future<String?> read(String key) async {
    try {
      return await _s.read(key: key);
    } catch (_) {
      return null; // The phone lost the key to it, for example after a restore. Signing in again fixes that.
    }
  }

  @override
  Future<void> write(String key, String? value) async {
    try {
      value == null ? await _s.delete(key: key) : await _s.write(key: key, value: value);
    } catch (e) {
      debugPrint('Not saved: $e');
    }
  }

  @override
  Future<Map<String, String>> all() async {
    try {
      return await _s.readAll();
    } catch (_) {
      return {};
    }
  }
}

enum Stage { loading, signedOut, signedIn }

/// Who is signed in, and everything the screens share.
class Session extends ChangeNotifier {
  Session({Vault? vault, http.Client Function()? client}) : vault = vault ?? PhoneVault(), _client = client ?? http.Client.new;
  final Vault vault;
  final http.Client Function() _client;
  Stage stage = Stage.loading;
  Api? api;
  Live? live;
  Me? me;

  /// Why the sign-in screen is showing, when it wasn't asked for.
  String? notice;
  String? lastServer;

  /// The chat on the screen, so its own alerts stay quiet.
  String? openChat;
  final _alerts = StreamController<LiveEvent>.broadcast();
  Stream<LiveEvent> get alerts => _alerts.stream;
  StreamSubscription<LiveEvent>? _heard;
  StreamSubscription<String>? _address;
  final Map<String, String> drafts = {};
  final Map<String, Timer> _saving = {};

  static String get phone => Platform.isIOS ? 'iPhone or iPad, ${Config.name}' : 'Android phone, ${Config.name}';

  Future<void> restore() async {
    lastServer = Config.server.isNotEmpty ? Config.server : await vault.read('server');
    final token = await vault.read('token');
    if (token == null || lastServer == null) return _set(Stage.signedOut);
    (await vault.all()).forEach((k, v) {
      if (k.startsWith('draft:')) drafts[k.substring(6)] = v;
    });
    await _enter(lastServer!, token);
  }

  void _set(Stage s) {
    stage = s;
    notifyListeners();
  }

  /// Email and password. Returns what the code step needs when this person uses sign-in codes.
  Future<String?> signIn(String server, String email, String password) async {
    final a = Api(server, client: _client());
    try {
      final r = await a.post('/api/app/login', {'email': email, 'password': password, 'device': phone, 'known': await vault.read('known') ?? ''});
      if (r['step'] is String) return r['step'] as String;
      await _keep(server, r);
      return null;
    } finally {
      a.close();
    }
  }

  Future<void> signInCode(String server, String step, String code) async {
    final a = Api(server, client: _client());
    try {
      await _keep(server, await a.post('/api/app/login/code', {'step': step, 'code': code, 'device': phone}));
    } finally {
      a.close();
    }
  }

  Future<void> _keep(String server, Json r) async {
    await vault.write('server', server);
    await vault.write('token', r['token'] as String);
    await vault.write('known', r['known'] as String?);
    lastServer = server;
    await _enter(server, r['token'] as String);
  }

  Future<void> _enter(String server, String token) async {
    api = Api(server, token: token, client: _client())..onSignedOut = _expired;
    notice = null;
    live = Live(api!);
    _heard = live!.events.listen((e) {
      if (e.alert != null && (e.chat == null || e.chat != openChat)) _alerts.add(e);
      _soon();
    });
    _set(Stage.signedIn);
    live!.start();
    // Opening without a connection still works. The first contact with the server fills this in.
    try {
      await refresh();
    } on ApiError {/* The inbox says that it's offline. */}
    unawaited(alertsOn());
    _address = Push.changes.listen((_) => alertsOn());
  }

  Timer? _later;
  void _soon() {
    // Names, templates and availability change rarely, so many events lead to one look.
    _later ??= Timer(const Duration(seconds: 20), () {
      _later = null;
      unawaited(refresh().catchError((_) {}));
    });
  }

  Future<void> refresh() async {
    final a = api;
    if (a == null) return;
    final m = Me(await a.get('/api/app/me'));
    if (a != api) return;
    // Another person signed in on this phone: unfinished replies of the last one aren't theirs.
    if (await vault.read('user') != m.id) {
      await _dropDrafts();
      await vault.write('user', m.id);
    }
    if (a != api) return;
    me = m;
    notifyListeners();
  }

  /// Tells the server where this phone gets its alerts. Quietly does nothing until they are allowed.
  Future<bool> alertsOn({bool ask = false}) async {
    final to = await Push.address(ask: ask), a = api;
    if (to == null || a == null) return false;
    try {
      await a.post('/api/app/devices', {'token': to, 'label': phone});
      return true;
    } on ApiError {
      return false;
    }
  }

  Future<void> switchBrand(String id) async {
    await api!.post('/api/app/brands', {'id': id});
    me = null;
    notifyListeners();
    // The open line belongs to the brand it was opened in.
    live!.stop();
    live!.start();
    await refresh();
  }

  Future<void> setAvailable(bool on) async {
    await api!.post('/api/app/available', {'on': on});
    await refresh();
  }

  void _expired() {
    if (stage != Stage.signedIn) return;
    notice = 'You were signed out. Sign in again to go on.';
    unawaited(_leave(keepDrafts: true));
  }

  Future<void> signOut() async {
    // The phone forgets the sign-in even if the server can't be told right now.
    try {
      await api?.post('/api/app/logout').timeout(const Duration(seconds: 5));
    } catch (_) {/* It runs out by itself. */}
    notice = null;
    await _leave(keepDrafts: false);
  }

  Future<void> _leave({required bool keepDrafts}) async {
    stage = Stage.signedOut;
    _later?.cancel();
    _later = null;
    unawaited(_heard?.cancel());
    unawaited(_address?.cancel());
    live?.dispose();
    api?.close();
    live = null;
    api = null;
    me = null;
    openChat = null;
    await vault.write('token', null);
    if (!keepDrafts) await _dropDrafts();
    unawaited(clearFiles());
    notifyListeners();
  }

  Future<void> _dropDrafts() async {
    for (final t in _saving.values) {
      t.cancel();
    }
    _saving.clear();
    for (final k in drafts.keys.toList()) {
      await vault.write('draft:$k', null);
    }
    drafts.clear();
  }

  /// Keeps an unfinished reply, so a call or a closed app never loses it.
  void draft(String chat, String text) {
    text.isEmpty ? drafts.remove(chat) : drafts[chat] = text;
    _saving[chat]?.cancel();
    _saving[chat] = Timer(const Duration(milliseconds: 500), () => vault.write('draft:$chat', text.isEmpty ? null : text));
  }

  void wake() {
    if (stage != Stage.signedIn) return;
    live?.start();
    unawaited(refresh().catchError((_) {}));
  }

  void sleep() => live?.stop();

  @override
  void dispose() {
    unawaited(_heard?.cancel());
    unawaited(_address?.cancel());
    _later?.cancel();
    live?.dispose();
    unawaited(_alerts.close());
    super.dispose();
  }
}

/// Files opened from a chat wait here. They go when someone signs out and each time the app starts.
Future<Directory> filesFolder() async => Directory('${(await getTemporaryDirectory()).path}/opened').create(recursive: true);
Future<void> clearFiles() async {
  try {
    await (await filesFolder()).delete(recursive: true);
  } catch (_) {/* Nothing there. */}
}

bool isColor(String s) => RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(s);

/// Marks one press of Send. The same mark on a second try tells the server not to send twice.
String newKey() {
  final r = Random.secure();
  return List.generate(16, (_) => r.nextInt(16).toRadixString(16)).join();
}
