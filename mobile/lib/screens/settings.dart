import 'package:flutter/material.dart';
import '../api.dart';
import '../config.dart';
import '../push.dart';
import '../session.dart';
import '../widgets/common.dart';

class Settings extends StatefulWidget {
  const Settings({super.key, required this.session});
  final Session session;
  @override
  State<Settings> createState() => _SettingsState();
}

class _SettingsState extends State<Settings> with WidgetsBindingObserver {
  bool? _allowed;
  bool _busy = false;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _look();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  // They may come back from the phone's own settings.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _look();
  }

  Future<void> _look() async {
    final v = await Push.allowed();
    if (mounted) setState(() => _allowed = v);
  }

  Future<void> _run(Future<void> Function() go, [String done = '']) async {
    setState(() => _busy = true);
    try {
      await go();
      if (mounted) toast(context, done);
    } on ApiError catch (e) {
      if (mounted) toast(context, e.message);
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: widget.session,
        builder: (context, _) {
          final s = widget.session, me = s.me, ready = Config.canPush && (me?.push ?? false);
          Widget title(String t) => Padding(padding: const EdgeInsets.fromLTRB(16, 24, 16, 6), child: Semantics(header: true, child: Text(t, style: Theme.of(context).textTheme.titleMedium)));
          return Scaffold(
            appBar: AppBar(title: const Text('Settings')),
            body: ListView(children: [
              if (me != null) Line(leading: Avatar(me.name), title: Text(me.name), subtitle: Text(me.email)),
              if (me?.available != null)
                SwitchListTile(key: const Key('available-switch'), value: me!.available!, onChanged: _busy ? null : (v) => _run(() => s.setAvailable(v)), title: const Text('Available for chats'), subtitle: Text(me.available! ? 'New customers can be given to you' : 'Waiting chats go to colleagues')),
              if ((me?.brands.length ?? 0) > 1) ...[
                title('Brand'),
                RadioGroup<String>(
                  groupValue: me!.brand.id,
                  onChanged: (v) {
                    if (!_busy && v != null && v != me.brand.id) _run(() => s.switchBrand(v));
                  },
                  child: Column(children: [for (final b in me.brands) RadioListTile(value: b.id, title: Text(b.name))]),
                ),
              ],
              title('Alerts'),
              if (!ready)
                Line(title: const Text('Only while the app is open'), subtitle: Text(Config.canPush ? "Your CRM isn't set up to send alerts to phones yet. Ask your admin." : 'This app was built without alerts. Ask your admin for one that has them.'))
              else if (_allowed == true)
                Line(title: const Text('On for this phone'), subtitle: const Text('You hear about new messages, chats given to you and replies due soon'), trailing: OutlinedButton(onPressed: _busy ? null : () => _run(() async => s.api!.post('/api/app/devices/test'), 'Test sent. Close the app to see how it looks.'), child: const Text('Send a test')))
              else if (_allowed == false)
                const Line(title: Text('Blocked on this phone'), subtitle: Text("Open your phone's settings, find this app and allow notifications"))
              else
                Line(
                    title: const Text('Off'),
                    trailing: FilledButton(
                        onPressed: _busy ? null : () => _run(() async {
                          await s.alertsOn(ask: true);
                          await _look();
                        }),
                        child: const Text('Turn on'))),
              title('This phone'),
              Line(title: const Text('Connected to'), subtitle: Text(s.api?.server ?? '')),
              Padding(
                padding: const EdgeInsets.all(16),
                child: OutlinedButton(
                  key: const Key('sign-out'),
                  onPressed: _busy ? null : () async {
                    if (await sure(context, 'Sign out?', 'Alerts stop on this phone, and unfinished replies are removed from it.', 'Sign out', no: 'Stay')) await s.signOut();
                  },
                  child: const Text('Sign out'),
                ),
              ),
            ]),
          );
        },
      );
}
