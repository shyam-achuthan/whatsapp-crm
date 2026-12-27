/// What the server sends. Unknown or missing values never stop a screen from opening, so an older app keeps working after a server upgrade.
typedef Json = Map<String, dynamic>;
DateTime? _date(dynamic v) => v is String ? DateTime.tryParse(v)?.toLocal() : null;
List<T> _list<T>(dynamic v, T Function(Json) f) => [for (final x in (v as List? ?? const [])) f(Map<String, dynamic>.from(x as Map))];
String _s(dynamic v) => v?.toString() ?? '';

String personName(String name, String? username, String? phone) => name.isNotEmpty ? name : (username ?? '').isNotEmpty ? '@$username' : (phone ?? '').isNotEmpty ? '+$phone' : 'Unknown';

class Me {
  Me(Json j)
      : id = _s(j['user']['id']), name = _s(j['user']['name']), email = _s(j['user']['email']), available = j['available'] as bool?, push = j['push'] == true,
        brand = Brand(Map<String, dynamic>.from(j['brand'])), brands = [for (final b in j['brands'] ?? []) (id: _s(b['id']), name: _s(b['name']))],
        team = _list(j['team'], Mate.new), groups = [for (final g in j['groups'] ?? []) (id: _s(g['id']), name: _s(g['name']))], numbers = {for (final n in j['numbers'] ?? []) _s(n['id']): _s(n['label'])},
        templates = _list(j['templates'], Template.new), quick = _list(j['quick'], Quick.new), waiting = (j['waiting'] as num? ?? 0).toInt();
  final String id, name, email;

  /// null when this person isn't in the brand's team, such as a company admin looking in.
  final bool? available;

  /// Whether the server can send alerts to a closed app.
  final bool push;
  final Brand brand;
  final List<({String id, String name})> brands, groups;
  final List<Mate> team;
  final Map<String, String> numbers;
  final List<Template> templates;
  final List<Quick> quick;

  /// Customers in this brand who wait for a person.
  final int waiting;
  String mate(String? id) => team.where((t) => t.id == id).firstOrNull?.name ?? '';
}

class Brand {
  Brand(Json j) : id = _s(j['id']), name = _s(j['name']), color = _s(j['color']), logo = j['logo'] as String?, ai = j['ai'] == true, reasons = [for (final r in j['reasons'] ?? []) _s(r)], currency = _s(j['currency']), hidden = [for (final h in j['hidden'] ?? []) _s(h)], stages = [for (final x in j['stages'] ?? []) (id: _s(x['id']), name: _s(x['name']), kind: _s(x['kind']))], lostReasons = [for (final r in j['lost_reasons'] ?? []) _s(r)];
  final String id, name, color, currency;
  final String? logo;
  final bool ai;
  final List<String> reasons, hidden, lostReasons;
  final List<({String id, String name, String kind})> stages;
  bool shows(String module) => !hidden.contains(module);
}

class Mate {
  Mate(Json j) : id = _s(j['id']), name = _s(j['name']), available = j['available'] == true, online = j['online'] == true;
  final String id, name;
  final bool available, online;
}

class Template {
  Template(Json j) : id = _s(j['id']), name = _s(j['name']), body = _s(j['body']), language = _s(j['language']), category = _s(j['category']), blanks = (j['variable_count'] as num? ?? 0).toInt(), header = j['header'] as String?;
  final String id, name, body, language, category;
  final int blanks;
  final String? header;
  String filled(List<String> vars) => body.replaceAllMapped(RegExp(r'\{\{(\d+)\}\}'), (m) {
        final i = int.parse(m[1]!) - 1;
        return i < vars.length && vars[i].trim().isNotEmpty ? vars[i] : '…';
      });
}

class Quick {
  Quick(Json j) : id = _s(j['id']), shortcut = _s(j['shortcut']), body = _s(j['body']), file = j['file'] as String?;
  final String id, shortcut, body;
  final String? file;
}

/// One line in the inbox.
class ChatRow {
  ChatRow(Json j)
      : id = _s(j['id']), name = personName(_s(j['name']), j['username'] as String?, j['wa_id'] as String?), preview = _s(j['said'] ?? j['preview']), status = _s(j['status']), unread = (j['unread'] as num? ?? 0).toInt(), at = _date(j['last_message_at']),
        waitingSince = _date(j['waiting_since']), target = _date(j['target_at']), promised = j['promised'] == true, escalated = j['escalated_at'] != null, human = j['human'] == true, assignee = j['assignee'] as String?, mine = j['mine'] == true, number = _s(j['number']);
  final String id, name, preview, status, number;
  final int unread;
  final DateTime? at, waitingSince, target;
  final bool promised, escalated, human, mine;
  final String? assignee;
  bool get waits => human && waitingSince != null && target != null;
}

class Msg {
  Msg(Json j)
      : id = _s(j['id']), seq = int.tryParse(_s(j['seq'])) ?? 0, direction = _s(j['direction']), sender = _s(j['sender']), author = j['author'] as String?, behalf = j['behalf'] as String?, kind = _s(j['kind']), body = _s(j['body']),
        buttons = [for (final b in j['buttons'] ?? []) _s(b)], file = j['file'] == true, mime = _s(j['mime']), fileName = j['file_name'] as String?, transcript = j['transcript'] as String?, status = _s(j['status']), error = j['error'] as String?, at = _date(j['at']) ?? DateTime.now();
  final String id, direction, sender, kind, body, mime, status;
  final int seq;
  final String? author, behalf, fileName, transcript, error;
  final List<String> buttons;
  final bool file;
  final DateTime at;
  bool get incoming => direction == 'in';
  bool get enquiry => direction == 'note' && sender == 'api';
  bool get note => direction == 'note' && sender != 'api';
  bool get failed => status == 'failed' || status == 'canceled';
  static const _who = {'ai': 'AI', 'bot': 'Automation', 'broadcast': 'Broadcast', 'api': 'API'};
  String get by => author ?? _who[sender] ?? 'Team';
}

/// Something that happened in a chat, such as a hand-over.
class Event {
  Event(Json j) : id = _s(j['id']), kind = _s(j['kind']), note = _s(j['note']), from = j['from'] as String?, to = j['to'] as String?, by = j['by'] as String?, at = _date(j['at']) ?? DateTime.now();
  final String id, kind, note;
  final String? from, to, by;
  final DateTime at;
  bool get hasNote => (kind == 'handover' || kind == 'transfer') && note.isNotEmpty;

  /// The same words as the website.
  String get text {
    final t = to ?? 'a former colleague', f = from ?? 'The previous person', b = by ?? 'Someone';
    return switch (kind) {
      'assigned' => 'Assigned to $t',
      'returned' => 'Back with $t',
      'cover' => '$t is covering. $note',
      'missed' => "$f didn't reply in time. Moved to $t",
      'handover' => '$b asked $t to cover',
      'transfer' => '$b transferred this customer to $t',
      'escalated' => 'Nobody in $note replied in time. Admins were alerted',
      'left' => '$f left the team${to == null ? '' : '. $to took over'}',
      'promised' => '$b promised an answer',
      'switched' => '$b continued this chat from $note',
      'lookup' => '${by ?? 'AI'} used $note',
      'lookup_failed' => '${by ?? 'AI'} tried $note, but it failed',
      'lead' => 'New enquiry from $note',
      'called_answer' => '$b marked the short reply below as the answer',
      'call_talked' => '$b called and spoke to them',
      'call_none' => '$b called, no answer',
      'call_wrong' => '$b called, wrong number',
      'no_reply' => '$b decided this needs no reply',
      'closed_waiting' => '$b closed this chat while the customer was waiting',
      'booking_made' => '${by ?? 'Automatic'} booked $note',
      'booking_moved' => '$b moved $note',
      'joined' => '$b joined this with another record of the same customer: $note',
      'booking_given' => '$b changed who goes: $note',
      'booking_confirmed' => '${by == null ? 'Customer confirmed' : '$by marked as confirmed'}: $note',
      'booking_change' => 'Customer wants to change: $note',
      'booking_cancelled' => '${by == null ? 'Cancelled' : '$by cancelled'}: $note',
      'booking_done' => 'Completed: $note',
      'booking_no_show' => "Didn't come: $note",
      _ => kind.replaceAll('_', ' '),
    };
  }
}

/// A chat that is open on the screen.
class OpenChat {
  OpenChat(Json j) : this._(Map<String, dynamic>.from(j['chat']), Map<String, dynamic>.from(j['contact']), j);
  OpenChat._(Json v, Json c, Json j)
      : id = _s(v['id']), status = _s(v['status']), assignee = v['assignee_id'] as String?, owner = v['owner_id'] as String?, team = _s(v['team_id']), number = _s(v['number_id']), aiOn = v['ai_on'] == true, needsHuman = v['needs_human'] == true, handoffReason = v['handoff_reason'] as String?,
        unread = (v['unread'] as num? ?? 0).toInt(), waitingSince = _date(v['waiting_since']), target = _date(v['target_at']), escalated = v['escalated_at'] != null, promised = v['promised'] == true, canType = v['can_type'] == true, reason = v['reason'] as String?,
        contact = Contact(c), messages = _list(j['messages'], Msg.new), events = _list(j['events'], Event.new), more = j['more'] == true,
        deals = [for (final d in j['deals'] ?? []) (id: _s(d['id']), title: _s(d['title']), value: num.tryParse(_s(d['value'])) ?? 0, stage: _s(d['stage']), kind: _s(d['kind']), due: d['due'] as String?)],
        bookings = [for (final b in j['bookings'] ?? []) (id: _s(b['id']), title: _s(b['title']), kind: _s(b['kind']), status: _s(b['status']), at: _date(b['at']))],
        others = [for (final o in j['others'] ?? []) (id: _s(o['id']), label: _s(o['label']), waiting: o['waiting'] == true)],
        later = [for (final l in j['later'] ?? []) (id: _s(l['id']), body: _s(l['template'] ?? l['body']), at: _date(l['send_at']), problem: l['problem'] as String?)];
  final String id, status, team, number;
  final String? assignee, owner, handoffReason, reason;
  final bool aiOn, needsHuman, escalated, promised, canType, more;
  final int unread;
  final DateTime? waitingSince, target;
  final Contact contact;
  final List<Msg> messages;
  final List<Event> events;
  final List<({String id, String title, num value, String stage, String kind, String? due})> deals;
  final List<({String id, String title, String kind, String status, DateTime? at})> bookings;
  final List<({String id, String label, bool waiting})> others;
  final List<({String id, String body, DateTime? at, String? problem})> later;
  bool get open => status == 'open';

  /// The last thing the customer wrote, so an answer or a close never skips a message nobody saw.
  int get lastIn => messages.where((m) => m.incoming).lastOrNull?.seq ?? 0;

  /// The last thing the team or the AI said.
  int get lastOut => messages.where((m) => m.direction == 'out' && (m.sender == 'agent' || m.sender == 'ai')).lastOrNull?.seq ?? 0;
}

class Contact {
  Contact(Json j) : id = _s(j['id']), name = personName(_s(j['name']), j['username'] as String?, j['phone'] as String?), given = _s(j['name']), phone = j['phone'] as String?, email = j['email'] as String?, company = j['company'] as String?, notes = _s(j['notes']), tags = [for (final t in j['tags'] ?? []) _s(t)], optIn = _s(j['opt_in']), source = _s(j['source']);
  final String id, name, given, notes, optIn, source;
  final String? phone, email, company;
  final List<String> tags;
}

/// The first page: what is waiting for this person today.
class Today {
  Today(Json j)
      : member = j['member'] == true, onLeave = j['leave'] != null,
        waiting = [for (final v in j['waiting'] ?? []) (id: _s(v['id']), name: _s(v['name']), preview: _s(v['preview']), since: _date(v['waiting_since']), target: _date(v['target_at']), promised: v['promised'] == true, escalated: v['escalated_at'] != null, owner: v['owner'] as String?)],
        covered = [for (final v in j['covered'] ?? []) (id: _s(v['id']), name: _s(v['name']), by: _s(v['by']))],
        follow = [for (final f in j['follow'] ?? []) (id: _s(f['id']), title: _s(f['title']), note: _s(f['note']), call: f['call'] == true, late: f['late'] == true, owed: f['owed'] as num?, whose: f['whose'] as String?, contact: _s(f['contact']))],
        visits = [for (final b in j['visits'] ?? []) (id: _s(b['id']), title: _s(b['title']), name: _s(b['name']), at: _date(b['at']), status: _s(b['status']), leaving: b['leaving'] == true, chat: b['chat'] as String?)],
        held = [for (final l in j['held'] ?? []) (id: _s(l['id']), chat: _s(l['chat']), name: _s(l['name']), problem: _s(l['problem']))],
        notes = [for (final n in j['notes'] ?? []) (id: _s(n['id']), body: _s(n['body']), author: _s(n['author']), chat: n['chat'] as String?)],
        week = j['week'] == null ? null : (answered: _n(j['week']['answered']), helped: _n(j['week']['helped']), met: _n(j['week']['met']), own: _n(j['week']['own']), missed: _n(j['week']['missed']), median: j['week']['median'] as num?),
        target = j['target'] == null ? null : (won: j['target']['won'] as num, goal: j['target']['target'] as num),
        month = j['month'] == null ? null : (points: _n(j['month']['points']), wins: _n(j['month']['wins']), helped: _n(j['month']['helped']), rank: (j['month']['rank'] as num?)?.toInt(), awards: [for (final a in j['month']['awards'] ?? []) _s(a)], behind: j['month']['behind'] == null ? null : '${_n(j['month']['behind']['points'])} points behind ${_s(j['month']['behind']['name']).split(' ').first}');
  static int _n(dynamic v) => (v as num? ?? 0).toInt();
  final bool member, onLeave;
  final List<({String id, String name, String preview, DateTime? since, DateTime? target, bool promised, bool escalated, String? owner})> waiting;
  final List<({String id, String name, String by})> covered;
  final List<({String id, String title, String note, bool call, bool late, num? owed, String? whose, String contact})> follow;
  final List<({String id, String title, String name, DateTime? at, String status, bool leaving, String? chat})> visits;
  final List<({String id, String chat, String name, String problem})> held;
  final List<({String id, String body, String author, String? chat})> notes;
  final ({int answered, int helped, int met, int own, int missed, num? median})? week;
  final ({num won, num goal})? target;
  final ({int points, int wins, int helped, int? rank, List<String> awards, String? behind})? month;
}
