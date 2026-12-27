import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'config.dart';
import 'live.dart';
import 'push.dart';
import 'screens/chat.dart';
import 'screens/customers.dart';
import 'screens/inbox.dart';
import 'screens/settings.dart';
import 'screens/sign_in.dart';
import 'screens/today.dart';
import 'session.dart';
import 'theme.dart';
import 'widgets/common.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  unawaited(clearFiles());
  final session = Session();
  runApp(AgentApp(session: session));
  await Push.start();
  await session.restore();
}

class AgentApp extends StatefulWidget {
  const AgentApp({super.key, required this.session});
  final Session session;
  @override
  State<AgentApp> createState() => _AgentAppState();
}

class _AgentAppState extends State<AgentApp> {
  Session get _s => widget.session;
  final _nav = GlobalKey<NavigatorState>();
  final _subs = <StreamSubscription<Object?>>[];
  late final AppLifecycleListener _life;
  LiveEvent? _alert;
  Timer? _hide;
  Stage _stage = Stage.loading;

  @override
  void initState() {
    super.initState();
    // No open line while nobody looks. Alerts take over then, and everything is read again on return.
    _life = AppLifecycleListener(onHide: _s.sleep, onShow: _s.wake);
    _s.addListener(_changed);
    _subs.add(_s.alerts.listen((e) {
      HapticFeedback.mediumImpact();
      _hide?.cancel();
      _hide = Timer(const Duration(seconds: 6), () => setState(() => _alert = null));
      setState(() => _alert = e);
    }));
    _subs.add(Push.taps.listen(_tapped));
  }

  @override
  void dispose() {
    _life.dispose();
    _hide?.cancel();
    _s.removeListener(_changed);
    for (final s in _subs) {
      s.cancel();
    }
    super.dispose();
  }

  void _changed() {
    if (_stage == _s.stage) return setState(() {}); // The brand's colour may have arrived.
    setState(() {
      _stage = _s.stage;
      _alert = null;
    });
    // Whatever was open belongs to someone who isn't signed in any more.
    _nav.currentState?.popUntil((r) => r.isFirst);
    if (_stage == Stage.signedIn) Push.first().then((t) => t == null ? null : _tapped(t));
  }

  Future<void> _tapped(({String? chat, String? ws}) t) async {
    if (_s.stage != Stage.signedIn) return;
    try {
      if (_s.me == null) await _s.refresh();
      if (t.ws != null && _s.me != null && t.ws != _s.me!.brand.id) await _s.switchBrand(t.ws!);
    } catch (_) {/* The chat itself says what is wrong. */}
    if (t.chat != null && t.chat!.isNotEmpty) _open(t.chat!);
  }

  void _open(String chat) {
    setState(() => _alert = null);
    final c = _nav.currentContext;
    if (c != null && _s.openChat != chat) openChatPage(c, _s, chat, '');
  }

  @override
  Widget build(BuildContext context) {
    final color = _s.me?.brand.color ?? '', own = Config.followBrandColor && isColor(color) ? Color(0xFF000000 | int.parse(color.substring(1), radix: 16)) : null;
    return MaterialApp(
      navigatorKey: _nav, title: Config.name, debugShowCheckedModeBanner: false,
      theme: themeFor(Config.light.copyWith(accent: own), Brightness.light), darkTheme: themeFor(Config.dark.copyWith(accent: own), Brightness.dark),
      builder: (context, child) => AnnotatedRegion(
        value: barsFor(context.look, Theme.of(context).brightness),
        child: Stack(children: [child!, _Banner(alert: _alert, onOpen: _open, onClose: () => setState(() => _alert = null))]),
      ),
      home: switch (_stage) { Stage.loading => const Scaffold(), Stage.signedOut => SignIn(session: _s), Stage.signedIn => Shell(key: ValueKey(_s.api), session: _s) },
    );
  }
}

/// An alert that arrives while the app is open.
class _Banner extends StatelessWidget {
  const _Banner({required this.alert, required this.onOpen, required this.onClose});
  final LiveEvent? alert;
  final void Function(String) onOpen;
  final VoidCallback onClose;
  @override
  Widget build(BuildContext context) {
    final a = alert, look = context.look, still = MediaQuery.disableAnimationsOf(context);
    return Positioned(
      top: 0, left: 0, right: 0,
      child: AnimatedSwitcher(
        duration: Duration(milliseconds: still ? 0 : 220),
        transitionBuilder: (child, t) => SlideTransition(position: Tween(begin: const Offset(0, -1), end: Offset.zero).animate(CurvedAnimation(parent: t, curve: Curves.easeOutCubic)), child: child),
        child: a == null
            ? const SizedBox.shrink()
            : SafeArea(
                key: ValueKey(a),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
                  child: Material(
                    color: look.text, borderRadius: BorderRadius.circular(14), elevation: 6,
                    child: InkWell(
                      borderRadius: BorderRadius.circular(14), onTap: a.chat == null ? onClose : () => onOpen(a.chat!),
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(16, 6, 6, 6),
                        child: Row(children: [
                          Expanded(child: Semantics(liveRegion: true, child: Text(a.alert ?? '', maxLines: 3, overflow: TextOverflow.ellipsis, style: TextStyle(color: look.background, fontWeight: FontWeight.w600, fontSize: 15)))),
                          IconButton(key: const Key('close-alert'), onPressed: onClose, icon: Icon(Icons.close, color: look.background, semanticLabel: 'Close this alert')),
                        ]),
                      ),
                    ),
                  ),
                ),
              ),
      ),
    );
  }
}

/// The four places of the app.
class Shell extends StatefulWidget {
  const Shell({super.key, required this.session});
  final Session session;
  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  int _at = 0;
  final _opened = {0};
  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: widget.session,
        builder: (context, _) {
          final s = widget.session, brand = s.me?.brand.id ?? '', waiting = s.me?.waiting ?? 0;
          final pages = [TodayPage(key: ValueKey('t$brand'), session: s), Inbox(key: ValueKey('i$brand'), session: s), Customers(key: ValueKey('c$brand'), session: s), Settings(session: s)];
          return Scaffold(
            body: Column(children: [
              Expanded(child: IndexedStack(index: _at, children: [for (final (i, p) in pages.indexed) _opened.contains(i) ? TickerMode(enabled: i == _at, child: p) : const SizedBox.shrink()])),
              OfflineBar(connected: s.live?.connected),
            ]),
            bottomNavigationBar: NavigationBar(
              backgroundColor: context.look.surface, indicatorColor: context.look.soft, selectedIndex: _at,
              onDestinationSelected: (i) => setState(() {
                _at = i;
                _opened.add(i);
              }),
              destinations: [
                const NavigationDestination(icon: Icon(Icons.today_outlined), selectedIcon: Icon(Icons.today), label: 'Today'),
                NavigationDestination(icon: Badge(isLabelVisible: waiting > 0, label: Text(waiting > 99 ? '99+' : '$waiting'), child: const Icon(Icons.chat_bubble_outline)), selectedIcon: Badge(isLabelVisible: waiting > 0, label: Text(waiting > 99 ? '99+' : '$waiting'), child: const Icon(Icons.chat_bubble)), label: 'Chats'),
                const NavigationDestination(icon: Icon(Icons.people_outline), selectedIcon: Icon(Icons.people), label: 'Customers'),
                const NavigationDestination(icon: Icon(Icons.settings_outlined), selectedIcon: Icon(Icons.settings), label: 'Settings'),
              ],
            ),
          );
        },
      );
}
