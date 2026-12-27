import 'package:crm_agent/main.dart';
import 'package:crm_agent/screens/chat.dart';
import 'package:crm_agent/session.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'fake.dart';

late FakeServer server;
late Session s;

/// Lets answers arrive without waiting for endless timers.
Future<void> settle(WidgetTester t) async {
  for (var i = 0; i < 12; i++) {
    await t.pump(const Duration(milliseconds: 100));
  }
}

Future<void> open(WidgetTester t, {bool signIn = true, double text = 1, Size size = const Size(390, 844)}) async {
  t.view
    ..physicalSize = size * 3
    ..devicePixelRatio = 3;
  t.platformDispatcher.textScaleFactorTestValue = text;
  addTearDown(t.view.reset);
  addTearDown(t.platformDispatcher.clearAllTestValues);
  server = FakeServer();
  s = Session(vault: MemoryVault(), client: () => server);
  await t.pumpWidget(AgentApp(session: s));
  await s.restore();
  if (signIn) await s.signIn('https://crm.test', 'priya@example.com', 'pw');
  await settle(t);
}

Future<void> close(WidgetTester t) async {
  await s.signOut();
  await settle(t);
  await t.pumpWidget(const SizedBox());
  await t.pump(const Duration(seconds: 7));
}

Future<void> openChat(WidgetTester t) async {
  await t.tap(find.text('Chats'));
  await settle(t);
  await t.tap(find.text('Aisha').last);
  await settle(t);
}

void main() {
  testWidgets('signing in, with a code from an app', (t) async {
    await open(t, signIn: false);
    server.codes = true;
    await t.tap(find.byKey(const Key('sign-in')));
    await settle(t);
    expect(find.textContaining('Enter the address'), findsOneWidget);
    await t.enterText(find.byKey(const Key('server')), 'crm.acme.com');
    await t.enterText(find.byKey(const Key('email')), 'priya@example.com');
    await t.enterText(find.byKey(const Key('password')), 'pw');
    await t.tap(find.byKey(const Key('sign-in')));
    await settle(t);
    await t.enterText(find.byKey(const Key('code')), '123456');
    await t.tap(find.byKey(const Key('sign-in')));
    await settle(t);
    expect(server.to('/api/app/login/code').single.body['step'], 'half');
    expect(find.byKey(const Key('today')), findsOneWidget);
    await close(t);
  });

  testWidgets('today shows who waits, visits, follow-ups and notes', (t) async {
    await open(t);
    for (final x in ['1 customer is waiting for you.', 'Aisha', 'Site visit', 'Great week']) {
      expect(find.textContaining(x), findsWidgets, reason: x);
    }
    await t.tap(find.text('Got it'));
    await settle(t);
    expect(server.to('/api/app/notes/x1'), hasLength(1));
    await t.scrollUntilVisible(find.text('On the way'), 200, scrollable: find.byType(Scrollable).first);
    await t.tap(find.text('On the way'));
    await settle(t);
    expect(server.to('/api/app/bookings/v1/on-way'), hasLength(1));
    await t.scrollUntilVisible(find.text('Your month'), 300, scrollable: find.byType(Scrollable).first);
    expect(find.text("You're in first place"), findsOneWidget);
    await close(t);
  });

  testWidgets('a reply that failed is tried again with the same mark, so it is never sent twice', (t) async {
    await open(t);
    await openChat(t);
    expect(find.text('Asked for a discount', findRichText: true), findsNothing);
    expect(find.textContaining('Asked for a discount'), findsOneWidget);
    expect(server.to('/api/app/chats/c1/read'), isNotEmpty);
    server.on = (c) => c.path.endsWith('/reply') ? FakeServer.error('The server is busy.', 500) : null;
    await t.enterText(find.byKey(const Key('reply')), 'The second one it is');
    await t.pump();
    await t.tap(find.byKey(const Key('send')));
    await settle(t);
    expect(find.text('Try again'), findsOneWidget);
    server.on = null;
    await t.tap(find.text('Try again'));
    await settle(t);
    final sent = server.to('/api/app/chats/c1/reply').toList();
    expect(sent, hasLength(2));
    expect(sent[0].body['key'], sent[1].body['key']);
    expect((sent[1].body['seen'], sent[1].body['heard']), ('2', '3'));
    expect(find.text('Try again'), findsNothing);
    await close(t);
  });

  testWidgets('a colleague answered first, so the app asks before sending', (t) async {
    await open(t);
    await openChat(t);
    server.on = (c) => c.path.endsWith('/reply') && c.body['seen'] == '2' ? {'ok': '', 'data': {'newer': {'name': 'Rahul', 'body': 'Done already', 'seq': '9'}}} : null;
    await t.enterText(find.byKey(const Key('reply')), 'On it');
    await t.pump();
    await t.tap(find.byKey(const Key('send')));
    await settle(t);
    expect(find.textContaining('Done already'), findsOneWidget);
    await t.tap(find.text("Don't send"));
    await settle(t);
    expect(server.to('/api/app/chats/c1/reply'), hasLength(1));
    expect(find.text('On it'), findsOneWidget, reason: 'the words are back in the box');
    await t.tap(find.byKey(const Key('send')));
    await settle(t);
    await t.tap(find.text('Send mine too'));
    await settle(t);
    expect(server.to('/api/app/chats/c1/reply').last.body['seen'], '9');
    await close(t);
  });

  testWidgets('a new message appears by itself', (t) async {
    await open(t);
    await openChat(t);
    (server.chat['messages'] as List).add(message(4, 'Are you there?'));
    server.say({'conversation': 'c1'});
    await settle(t);
    expect(find.text('Are you there?'), findsOneWidget);
    server.say({'conversation': 'c2', 'alert': 'Luca is waiting'});
    await settle(t);
    expect(find.text('Luca is waiting'), findsOneWidget);
    await close(t);
  });

  testWidgets('after 24 hours only a template can be sent, but notes still work', (t) async {
    await open(t);
    server.chat = sampleChat(canType: false);
    await openChat(t);
    expect(find.byKey(const Key('reply')), findsNothing);
    await t.tap(find.text('Choose a template'));
    await settle(t);
    await t.tap(find.text('order update'));
    await settle(t);
    expect(find.text('Hi Aisha, your order has been updated.'), findsOneWidget);
    await t.tap(find.text('Send'));
    await settle(t);
    final sent = server.to('/api/app/chats/c1/template').single.body;
    expect(sent['template'], 't1');
    expect(sent['vars'], ['Aisha']);
    await t.tap(find.text('Private note'));
    await settle(t);
    await t.enterText(find.byKey(const Key('reply')), 'Call them');
    await t.pump();
    await t.tap(find.byKey(const Key('send')));
    await settle(t);
    expect(server.to('/api/app/chats/c1/reply').single.body['note'], '1');
    await close(t);
  });

  testWidgets('handing a chat over', (t) async {
    await open(t);
    await openChat(t);
    await t.tap(find.text('Hand over'));
    await settle(t);
    await t.tap(find.text('Rahul Verma'));
    await t.pump();
    await t.ensureVisible(find.widgetWithText(FilledButton, 'Hand over'));
    await t.tap(find.widgetWithText(FilledButton, 'Hand over'));
    await settle(t);
    final b = server.to('/api/app/chats/c1/handover').single.body;
    expect((b['to'], b['mode']), ('user:u2', 'cover'));
    await close(t);
  });

  testWidgets('a chat someone may no longer see leaves the screen', (t) async {
    await open(t);
    await openChat(t);
    server.on = (c) => c.path == '/api/app/chats/c1' ? FakeServer.error("This chat isn't available to you.", 404) : null;
    server.say({'conversation': 'c1'});
    await settle(t);
    expect(find.text('Hi Aisha'), findsNothing);
    expect(find.textContaining("isn't available"), findsOneWidget);
    await close(t);
  });

  testWidgets('signing out closes every page', (t) async {
    await open(t);
    await openChat(t);
    await s.signOut();
    await settle(t);
    expect(find.byType(ChatScreen), findsNothing);
    expect(find.byKey(const Key('sign-in')), findsOneWidget);
    await close(t);
  });

  for (final (size, text) in [(const Size(320, 568), 1.0), (const Size(390, 844), 2.0), (const Size(1024, 768), 1.0)]) {
    testWidgets('every page fits at ${size.width.toInt()} wide with text at ${text}x', (t) async {
      await open(t, text: text, size: size);
      for (final page in ['Chats', 'Customers', 'Settings', 'Today']) {
        await t.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text(page)));
        await settle(t);
      }
      await openChat(t);
      await t.tap(find.byKey(const Key('menu')));
      await settle(t);
      await t.tap(find.text('Customer details'));
      await settle(t);
      expect(find.text('Agreed to get them'), findsOneWidget);
      await t.tap(find.byKey(const Key('edit')));
      await settle(t);
      await close(t);
    });
  }

  testWidgets('buttons are big enough, named and readable', (t) async {
    final handle = t.ensureSemantics();
    await open(t);
    for (final page in ['Chats', 'Customers', 'Settings', 'Today']) {
      await t.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text(page)));
      await settle(t);
      await expectLater(t, meetsGuideline(androidTapTargetGuideline));
      await expectLater(t, meetsGuideline(labeledTapTargetGuideline));
      await expectLater(t, meetsGuideline(textContrastGuideline));
    }
    await openChat(t);
    await expectLater(t, meetsGuideline(labeledTapTargetGuideline));
    await expectLater(t, meetsGuideline(textContrastGuideline));
    await close(t);
    handle.dispose();
  });
}
