import 'package:crm_agent/api.dart';
import 'package:crm_agent/config.dart';
import 'package:crm_agent/live.dart';
import 'package:crm_agent/models.dart';
import 'package:crm_agent/session.dart';
import 'package:crm_agent/theme.dart';
import 'package:crm_agent/widgets/common.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'fake.dart';

const _wait = Duration(milliseconds: 40);
Session session(FakeServer s, MemoryVault v) => Session(vault: v, client: () => s);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('the address of a server, as people type it', () {
    expect(cleanServer(' crm.acme.com/ '), 'https://crm.acme.com');
    expect(cleanServer('http://192.168.1.5:3200/login'), 'http://192.168.1.5:3200');
    expect(cleanServer('localhost:3200'), 'http://localhost:3200');
    for (final bad in ['', 'acme', 'ftp://acme.com', 'javascript:alert(1)', 'https://']) {
      expect(cleanServer(bad), isNull, reason: bad);
    }
  });

  test('signing in keeps the token safe, and signing out leaves nothing behind', () async {
    final server = FakeServer(), vault = MemoryVault(), s = session(server, vault);
    expect(await s.signIn('https://crm.test', 'priya@example.com', 'pw'), isNull);
    expect(s.stage, Stage.signedIn);
    expect(s.me!.name, 'Priya Nair');
    expect(vault.m['token'], 'secret-token');
    expect(server.to('/api/app/me').first.token, 'Bearer secret-token');
    expect(server.calls.every((c) => !c.query.values.contains('secret-token')), isTrue, reason: 'never in an address');
    s.draft('c1', 'Half a rep');
    await Future<void>.delayed(const Duration(milliseconds: 600));
    expect(vault.m['draft:c1'], 'Half a rep');
    await s.signOut();
    expect(server.to('/api/app/logout'), hasLength(1));
    expect(vault.m.keys.where((k) => k == 'token' || k.startsWith('draft:')), isEmpty);
    expect(s.api, isNull);
  });

  test('a sign-in that ended keeps drafts for the same person, and never shows them to another', () async {
    final server = FakeServer(), vault = MemoryVault(), s = session(server, vault);
    await s.signIn('https://crm.test', 'a', 'b');
    s.draft('c1', 'Mine');
    await Future<void>.delayed(const Duration(milliseconds: 600));
    server.on = (c) => c.path == '/api/app/me' ? FakeServer.error('Sign in again.', 401) : null;
    await expectLater(s.refresh(), throwsA(isA<ApiError>()));
    await Future<void>.delayed(_wait);
    expect(s.stage, Stage.signedOut);
    expect(s.notice, isNotNull);
    expect(vault.m['draft:c1'], 'Mine');
    server
      ..on = null
      ..user = 'u2';
    await s.signIn('https://crm.test', 'c', 'd');
    expect(s.drafts, isEmpty);
    expect(vault.m['draft:c1'], isNull);
    await s.signOut();
  });

  test('live updates arrive, come back after a cut, and end with the sign-in', () async {
    final server = FakeServer(), api = Api('https://crm.test', token: 't', client: server), live = Live(api, pause: const Duration(milliseconds: 5), quiet: const Duration(milliseconds: 200)), got = <LiveEvent>[];
    live.events.listen(got.add);
    live.start();
    await Future<void>.delayed(_wait);
    expect(live.connected.value, isTrue);
    server.say({'conversation': 'c1', 'alert': 'Aisha wrote'});
    await Future<void>.delayed(_wait);
    expect((got.last.chat, got.last.alert), ('c1', 'Aisha wrote'));
    final before = got.length;
    await server.lines.last.close();
    await Future<void>.delayed(const Duration(milliseconds: 100));
    expect(server.lines.length, 2);
    expect(got.length, greaterThan(before), reason: 'things may have been missed, so every screen looks again');
    await Future<void>.delayed(const Duration(milliseconds: 300));
    expect(server.lines.length, greaterThan(2), reason: 'a line without beats is dead');
    live.stop();
    final n = server.lines.length;
    await Future<void>.delayed(const Duration(milliseconds: 300));
    expect(server.lines.length, n, reason: 'no line while nobody looks');
    live.dispose();
  });

  test('an alert for the open chat stays quiet', () async {
    final server = FakeServer(), s = session(server, MemoryVault()), alerts = <String?>[];
    await s.signIn('https://crm.test', 'a', 'b');
    s.alerts.listen((e) => alerts.add(e.alert));
    s.openChat = 'c1';
    await Future<void>.delayed(_wait);
    server.say({'conversation': 'c1', 'alert': 'Here'});
    server.say({'conversation': 'c2', 'alert': 'There'});
    await Future<void>.delayed(_wait);
    expect(alerts, ['There']);
    await s.signOut();
  });

  test('errors are words for a person', () async {
    final server = FakeServer()..offline = true, api = Api('https://crm.test', client: server);
    await expectLater(api.get('/x'), throwsA(isA<ApiError>().having((e) => e.offline, 'offline', isTrue)));
    server
      ..offline = false
      ..on = (_) => FakeServer.error('Choose a day.');
    await expectLater(api.post('/x'), throwsA(isA<ApiError>().having((e) => e.message, 'message', 'Choose a day.')));
  });

  test('an older or newer server never stops a screen from opening', () {
    final o = OpenChat({'chat': <String, dynamic>{}, 'contact': <String, dynamic>{}});
    expect(o.contact.name, 'Unknown');
    expect(Today({}).waiting, isEmpty);
    expect(Event({'kind': 'something_new'}).text, 'something new');
    expect(Template({'body': 'Hi {{1}}, see {{2}}'}).filled(['Aisha']), 'Hi Aisha, see …');
  });

  test('money and waiting times', () {
    expect(amount(1234567, 'INR'), '₹12,34,567');
    expect(amount(1234567, 'USD'), r'$1,234,567');
    expect(amount(-500, 'EUR'), '-€500');
    expect([for (final m in [0, 5, 60, 95, 700, 1500, 3000]) span(Duration(minutes: m))], ['under 1 min', '5 min', '1 h', '1 h 35 min', '11 h', '1 day', '2 days']);
  });

  test('text on any brand colour can be read', () {
    for (final c in [0xD9480F, 0x0F766E, 0xFFD400, 0x1E3A8A, 0x777777, 0xFF0000, 0x22C55E, 0xFFFFFF, 0x000000]) {
      final fill = fillColor(Color(0xFF000000 | c));
      expect(contrast(fill, onColor(fill)), greaterThanOrEqualTo(4.5), reason: c.toRadixString(16));
    }
    for (final l in [Config.light, Config.dark]) {
      for (final (ink, on) in [(l.text, l.background), (l.muted, l.background), (l.muted, l.surface), (l.text, l.note), (l.muted, l.note), (l.bad, l.surface)]) {
        expect(contrast(ink, on), greaterThanOrEqualTo(4.5));
      }
    }
  });
}
