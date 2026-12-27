import 'package:crm_agent/api.dart';
import 'package:crm_agent/main.dart';
import 'package:crm_agent/push.dart';
import 'package:crm_agent/session.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

/// Drives the real app against a real server with demo data. Never point it at a CRM that is in use: it sends replies.
/// Each "SHOT:name" line is a moment at which a script on the computer can take a picture.
const _server = String.fromEnvironment('TEST_SERVER'), _password = String.fromEnvironment('TEST_PASSWORD');

Future<void> until(WidgetTester t, Finder f, {int seconds = 20}) async {
  for (var i = 0; i < seconds * 10 && f.evaluate().isEmpty; i++) {
    await t.pump(const Duration(milliseconds: 100));
  }
  expect(f, findsWidgets);
}

Future<void> still(WidgetTester t, [int ms = 800]) async {
  for (var i = 0; i < ms ~/ 50; i++) {
    await t.pump(const Duration(milliseconds: 50));
  }
}

Future<void> shot(WidgetTester t, String name) async {
  await still(t);
  // ignore: avoid_print
  print('SHOT:$name');
  await still(t, 3500);
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized().framePolicy = LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;
  testWidgets('an agent works through a day', (t) async {
    final s = Session();
    await t.pumpWidget(AgentApp(session: s));
    await Push.start();
    await s.restore();
    if (s.stage == Stage.signedIn) await s.signOut();
    await until(t, find.byKey(const Key('sign-in')));
    if (find.byKey(const Key('server')).evaluate().isNotEmpty) await t.enterText(find.byKey(const Key('server')), _server);
    await t.enterText(find.byKey(const Key('email')), 'priya@example.com');
    await shot(t, 'sign-in');
    await t.enterText(find.byKey(const Key('password')), _password);
    await t.tap(find.byKey(const Key('sign-in')));
    await until(t, find.text('Waiting for you'));
    FocusManager.instance.primaryFocus?.unfocus();
    await shot(t, 'today');

    await t.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text('Chats')));
    await until(t, find.text('Daniel Costa'));
    await shot(t, 'chats');

    await t.tap(find.text('Meera Iyer').hitTestable().first);
    await until(t, find.text('I work until six on Fridays'));
    await t.enterText(find.byKey(const Key('reply')), 'Yes, Saturday at 10 is free. Shall I book it for you?');
    await still(t);
    await t.tap(find.byKey(const Key('send')));
    await until(t, find.textContaining('Saturday at 10 is free'));
    FocusManager.instance.primaryFocus?.unfocus();

    // A colleague writes a note from somewhere else. It has to appear here without touching anything.
    final other = Api(_server);
    other.token = (await other.post('/api/app/login', {'email': 'rahul@example.com', 'password': _password, 'device': 'Test'}))['token'] as String;
    final chats = (await other.get('/api/app/chats', {'q': 'Meera'}))['chats'] as List, id = (chats.first as Map)['id'] as String;
    final began = DateTime.now();
    await other.reply(id, {'note': '1', 'body': 'I can welcome her on Saturday.'});
    await until(t, find.text('I can welcome her on Saturday.'), seconds: 8);
    // ignore: avoid_print
    print('LIVE: a note from a colleague appeared after ${DateTime.now().difference(began).inMilliseconds} ms');
    await shot(t, 'chat');

    await t.tap(find.text('Hand over').first);
    await until(t, find.text('Note for them'));
    await t.tap(find.text('Rahul Verma'));
    await shot(t, 'hand-over');
    await t.tapAt(const Offset(200, 60));
    await still(t);

    await t.tap(find.byKey(const Key('menu')));
    await still(t);
    await t.tap(find.text('Remind me'));
    await until(t, find.text('Set the reminder'));
    await t.enterText(find.byType(TextField).last, 'Check that she got the time');
    await still(t);
    await t.tap(find.text('Set the reminder'));
    await still(t, 1500);
    await t.tap(find.byKey(const Key('menu')));
    await still(t);
    await t.tap(find.text('Customer details'));
    await until(t, find.textContaining('follow up tomorrow'));
    FocusManager.instance.primaryFocus?.unfocus();
    await still(t, 3500);
    await shot(t, 'customer');
    await t.pageBack();
    await still(t);
    await t.pageBack();
    await still(t);

    // Something for this person arrives while another page is open.
    await t.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text('Customers')));
    await until(t, find.text('Costa Travel, +351900000014'));
    final daniel = ((await other.get('/api/app/chats', {'q': 'Daniel'}))['chats'] as List).first as Map;
    await other.post('/api/app/chats/${daniel['id']}/handover', {'to': 'user:${s.me!.id}', 'note': 'He wants the group price', 'mode': 'cover'});
    await until(t, find.textContaining('Daniel'), seconds: 8);
    await until(t, find.byKey(const Key('close-alert')), seconds: 8);
    await shot(t, 'alert');
    await still(t, 3000);

    await t.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text('Settings')));
    await until(t, find.text('Connected to'));
    await shot(t, 'settings');
    await t.tap(find.byKey(const Key('sign-out')));
    await still(t);
    await t.tap(find.byKey(const Key('yes')));
    await until(t, find.byKey(const Key('sign-in')));
    expect(await PhoneVault().read('token'), isNull);
  }, timeout: const Timeout(Duration(minutes: 4)));
}
