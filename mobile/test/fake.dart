import 'dart:async';
import 'dart:convert';
import 'package:crm_agent/session.dart';
import 'package:http/http.dart' as http;

class MemoryVault implements Vault {
  final Map<String, String> m = {};
  @override
  Future<String?> read(String key) async => m[key];
  @override
  Future<void> write(String key, String? value) async => value == null ? m.remove(key) : m[key] = value;
  @override
  Future<Map<String, String>> all() async => {...m};
}

typedef Call = ({String method, String path, Map<String, String> query, Map<String, dynamic> body, String? token});

/// A server that lives in the test. Answers can be changed while it runs.
class FakeServer extends http.BaseClient {
  final calls = <Call>[];
  final lines = <StreamController<List<int>>>[];
  bool offline = false, codes = false;
  Object? Function(Call c)? on;
  String user = 'u1';
  Map<String, dynamic> chat = sampleChat();

  void say(Map<String, dynamic> event) => lines.last.add(utf8.encode('data: ${jsonEncode(event)}\n\n'));
  Iterable<Call> to(String path) => calls.where((c) => c.path == path);

  @override
  Future<http.StreamedResponse> send(http.BaseRequest r) async {
    if (offline) throw http.ClientException('offline');
    var body = <String, dynamic>{};
    if (r is http.Request && r.body.isNotEmpty) body = Map<String, dynamic>.from(jsonDecode(r.body) as Map);
    if (r is http.MultipartRequest) body = {...r.fields, if (r.files.isNotEmpty) 'file': r.files.first.filename};
    final c = (method: r.method, path: r.url.path, query: r.url.queryParameters, body: body, token: r.headers['authorization']);
    calls.add(c);
    if (c.path == '/api/events') {
      final line = StreamController<List<int>>();
      lines.add(line);
      line.add(utf8.encode('data: {"conversation":null}\n\n'));
      return http.StreamedResponse(line.stream, 200);
    }
    final own = on?.call(c);
    if (own is http.StreamedResponse) return own;
    final a = own ?? answer(c);
    return a is int ? json({'error': 'No such thing'}, a) : json(a);
  }

  static http.StreamedResponse json(Object o, [int status = 200]) => http.StreamedResponse(Stream.value(utf8.encode(jsonEncode(o))), status, headers: {'content-type': 'application/json'});
  static http.StreamedResponse error(String text, [int status = 422]) => json({'error': text}, status);

  Object answer(Call c) => switch (c.path) {
        '/api/app/login' => codes ? {'step': 'half'} : {'token': 'secret-token', 'known': 'known-mark'},
        '/api/app/login/code' => {'token': 'secret-token', 'known': 'known-mark'},
        '/api/app/me' => me(),
        '/api/app/today' => today(),
        '/api/app/chats' => {'chats': [row()], 'more': false, 'paused': false},
        '/api/app/contacts' => {'contacts': [{'id': 'p1', 'name': 'Luca', 'phone': '15550100002', 'company': 'Verde', 'tags': ['wholesale']}], 'more': false, 'paused': false},
        '/api/app/chats/c1' => chat,
        _ => {'ok': '', 'data': null},
      };

  Map<String, dynamic> me() => {
        'user': {'id': user, 'name': 'Priya Nair', 'email': 'priya@example.com'}, 'role': 'agent', 'admin': false, 'available': true, 'push': false,
        'brand': {'id': 'b1', 'name': 'Your Brand', 'color': '#0f766e', 'logo': null, 'ai': true, 'reasons': ['Delivery'], 'currency': 'INR', 'hidden': <String>[], 'stages': [{'id': 's1', 'name': 'New', 'kind': 'open'}, {'id': 's2', 'name': 'Won', 'kind': 'won'}], 'lost_reasons': ['Price']},
        'brands': [{'id': 'b1', 'name': 'Your Brand'}], 'team': [{'id': 'u1', 'name': 'Priya Nair', 'available': true, 'online': true}, {'id': 'u2', 'name': 'Rahul Verma', 'available': true, 'online': false}],
        'groups': [{'id': 'g1', 'name': 'Sales'}], 'numbers': [{'id': 'n1', 'label': 'Sales line', 'health': 'ok'}],
        'templates': [{'id': 't1', 'name': 'order_update', 'language': 'en', 'category': 'UTILITY', 'body': 'Hi {{1}}, your order has been updated.', 'variable_count': 1, 'header': null}], 'quick': [{'id': 'q1', 'shortcut': 'hours', 'body': 'We are open 9 to 6.', 'file': null}], 'unread': 1, 'waiting': 2,
      };
  Map<String, dynamic> row() => {'id': 'c1', 'name': 'Aisha', 'username': null, 'wa_id': '15550100003', 'preview': 'I like the second option', 'status': 'open', 'unread': 2, 'last_message_at': at(-3), 'waiting_since': at(-3), 'target_at': at(12), 'promised': false, 'escalated_at': null, 'human': true, 'assignee': 'Priya Nair', 'mine': true, 'number': 'Sales line'};
  Map<String, dynamic> today() => {
        'member': true, 'available': true, 'leave': null, 'waiting': [{'id': 'c1', 'name': 'Aisha', 'preview': 'I like the second option', 'waiting_since': at(-3), 'target_at': at(12), 'promised': false, 'escalated_at': null, 'owner': null}], 'covered': <Object>[],
        'follow': [{'id': 'd1', 'title': 'Goa trip', 'note': 'Ask about dates', 'call': true, 'late': true, 'owed': null, 'whose': null, 'contact': 'p1'}],
        'visits': [{'id': 'v1', 'title': 'Site visit', 'name': 'Luca', 'at': at(60), 'status': 'confirmed', 'leaving': true, 'chat': 'c1'}], 'held': <Object>[], 'notes': [{'id': 'x1', 'body': 'Great week', 'author': 'Neha Shah', 'chat': null}],
        'week': {'answered': 42, 'helped': 3, 'met': 38, 'own': 40, 'missed': 1, 'median': 96}, 'target': {'won': 120000, 'target': 200000}, 'month': {'points': 85, 'wins': 4, 'helped': 3, 'awards': ['Top closer'], 'rank': 1, 'behind': null},
      };
}

String at(int minutes) => DateTime.now().toUtc().add(Duration(minutes: minutes)).toIso8601String();
Map<String, dynamic> message(int seq, String body, {String direction = 'in', String status = 'received', String? author}) => {'id': 'm$seq', 'seq': '$seq', 'direction': direction, 'sender': direction == 'in' ? 'contact' : 'agent', 'author': author, 'behalf': null, 'kind': 'text', 'body': body, 'buttons': <String>[], 'file': false, 'mime': null, 'file_name': null, 'transcript': null, 'status': status, 'error': null, 'at': at(-60 + seq)};
Map<String, dynamic> sampleChat({bool canType = true}) => {
      'chat': {'id': 'c1', 'status': 'open', 'assignee_id': 'u1', 'owner_id': 'u1', 'team_id': 'g1', 'number_id': 'n1', 'ai_on': true, 'needs_human': true, 'handoff_reason': 'Asked for a discount', 'unread': 2, 'waiting_since': at(-3), 'target_at': at(12), 'escalated_at': null, 'promised': false, 'can_type': canType, 'reason': null},
      'contact': {'id': 'p1', 'name': 'Aisha Khan', 'username': null, 'phone': '15550100003', 'email': null, 'company': null, 'notes': '', 'tags': ['retail'], 'opt_in': 'opted_in', 'source': 'Instagram'},
      'messages': [message(1, 'Hello'), message(2, 'Hi Aisha', direction: 'out', status: 'read', author: 'Priya Nair'), message(3, 'I like the second option')], 'more': false,
      'events': [{'id': 'e1', 'kind': 'handover', 'note': 'Speaks Hindi', 'from': null, 'to': 'Priya Nair', 'by': 'Rahul Verma', 'at': at(-30)}], 'others': <Object>[], 'kin': <Object>[],
      'deals': [{'id': 'd1', 'title': 'Aisha', 'value': '1200', 'stage': 'New', 'kind': 'open', 'due': null, 'whose': null}], 'bookings': <Object>[], 'later': <Object>[],
    };
