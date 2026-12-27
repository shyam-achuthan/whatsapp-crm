import 'package:flutter/material.dart';
import '../api.dart';
import '../models.dart';
import '../session.dart';
import '../theme.dart';
import 'common.dart';

/// Who takes the chat, and for how long.
Future<Map<String, String>?> handOverSheet(BuildContext context, Me me, OpenChat o) => sheet(context, 'Hand over', (_) => _HandOver(me, o));

class _HandOver extends StatefulWidget {
  const _HandOver(this.me, this.o);
  final Me me;
  final OpenChat o;
  @override
  State<_HandOver> createState() => _HandOverState();
}

class _HandOverState extends State<_HandOver> {
  String? _to;
  bool _transfer = false;
  final _note = TextEditingController();
  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final me = widget.me, people = me.team.where((t) => t.id != widget.o.assignee).toList()..sort((a, b) => (b.available ? 1 : 0) - (a.available ? 1 : 0));
    Widget dot(bool on) => Icon(Icons.circle, size: 11, color: on ? context.look.good : context.look.line);
    return ListView(shrinkWrap: true, padding: const EdgeInsets.only(bottom: 20), children: [
      RadioGroup<String>(
        groupValue: _to, onChanged: (v) => setState(() => _to = v),
        child: Column(children: [
          for (final t in people) RadioListTile(value: 'user:${t.id}', title: Text(t.id == me.id ? '${t.name} (you)' : t.name), subtitle: Text(t.available ? t.online ? 'Available, online now' : 'Available' : 'Away'), secondary: dot(t.available)),
          for (final g in me.groups) RadioListTile(value: 'team:${g.id}', title: Text(g.name), subtitle: const Text('Whoever is free in this group')),
        ]),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SegmentedButton<bool>(showSelectedIcon: false, segments: const [ButtonSegment(value: false, label: Text('Just cover')), ButtonSegment(value: true, label: Text('For good'))], selected: {_transfer}, onSelectionChanged: (v) => setState(() => _transfer = v.first)),
          Padding(padding: const EdgeInsets.only(top: 6, bottom: 16), child: Text(_transfer ? 'They become the owner of this customer.' : 'They answer for now. The customer stays with their owner.', style: Theme.of(context).textTheme.bodySmall)),
          Labeled('Note for them', TextField(controller: _note, maxLines: 3, minLines: 2, maxLength: 1000, textCapitalization: TextCapitalization.sentences, decoration: const InputDecoration(hintText: 'What the customer wants, and what you promised', counterText: '')), hint: 'Only your team sees this.'),
          FilledButton(onPressed: _to == null ? null : () => Navigator.pop(context, {'to': _to!, 'note': _note.text.trim(), 'mode': _transfer ? 'transfer' : 'cover'}), child: const Text('Hand over')),
        ]),
      ),
    ]);
  }
}

/// Chooses an approved template and fills in its blanks.
Future<({Template template, List<String> vars})?> templateSheet(BuildContext context, List<Template> all, String name) => sheet(context, 'Send a template', (_) => _Templates(all, name));

class _Templates extends StatefulWidget {
  const _Templates(this.all, this.name);
  final List<Template> all;
  final String name;
  @override
  State<_Templates> createState() => _TemplatesState();
}

class _TemplatesState extends State<_Templates> {
  Template? _t;
  List<TextEditingController> _v = [];
  @override
  void dispose() {
    for (final c in _v) {
      c.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = _t;
    if (widget.all.isEmpty) return const Empty(title: 'No templates yet', text: 'Your admin can add one under Broadcasts on the website.');
    if (t == null) {
      return ListView(shrinkWrap: true, children: [
        for (final x in widget.all)
          ListTile(title: Text(x.name.replaceAll('_', ' ')), subtitle: Text(x.body, maxLines: 2, overflow: TextOverflow.ellipsis), onTap: () => setState(() {
            _t = x;
            // The first blank is nearly always the name.
            _v = [for (var i = 0; i < x.blanks; i++) TextEditingController(text: i == 0 ? widget.name : '')];
          })),
      ]);
    }
    final vars = [for (final c in _v) c.text];
    return ListView(shrinkWrap: true, padding: const EdgeInsets.fromLTRB(20, 4, 20, 20), children: [
      Container(padding: const EdgeInsets.all(14), decoration: BoxDecoration(color: context.look.soft, borderRadius: BorderRadius.circular(12)), child: Text(t.filled(vars))),
      const SizedBox(height: 16),
      for (final (i, c) in _v.indexed) Labeled('Blank ${i + 1}', TextField(controller: c, onChanged: (_) => setState(() {}))),
      FilledButton(onPressed: vars.any((v) => v.trim().isEmpty) ? null : () => Navigator.pop(context, (template: t, vars: [for (final v in vars) v.trim()])), child: const Text('Send')),
      TextButton(onPressed: () => setState(() => _t = null), child: const Text('Choose another')),
    ]);
  }
}

Future<Quick?> quickSheet(BuildContext context, List<Quick> all) => sheet(context, 'Saved replies', (c) => all.isEmpty ? const Empty(title: 'No saved replies yet', text: 'Your team can add them on the website.') : ListView(shrinkWrap: true, children: [for (final q in all) ListTile(title: Text('/${q.shortcut}'), subtitle: Text(q.body, maxLines: 2, overflow: TextOverflow.ellipsis), trailing: q.file == null ? null : const Icon(Icons.attach_file), onTap: () => Navigator.pop(c, q))]));

Future<T?> pickSheet<T>(BuildContext context, String title, List<(T, String)> all) => sheet(context, title, (c) => ListView(shrinkWrap: true, children: [for (final (v, l) in all) ListTile(title: Text(l), onTap: () => Navigator.pop(c, v))]));

/// A day and a time, from now on.
Future<DateTime?> pickMoment(BuildContext context, {int days = 365}) async {
  final now = DateTime.now(), day = await showDatePicker(context: context, firstDate: now, lastDate: now.add(Duration(days: days)), initialDate: now);
  if (day == null || !context.mounted) return null;
  final t = await showTimePicker(context: context, initialTime: TimeOfDay.fromDateTime(now.add(const Duration(hours: 1))));
  return t == null ? null : DateTime(day.year, day.month, day.day, t.hour, t.minute);
}

/// Puts this customer on someone's list for a day.
Future<void> remindSheet(BuildContext context, Session s, String chat) => sheet(context, 'Remind me', (_) => _Remind(s, chat));

class _Remind extends StatefulWidget {
  const _Remind(this.s, this.chat);
  final Session s;
  final String chat;
  @override
  State<_Remind> createState() => _RemindState();
}

class _RemindState extends State<_Remind> {
  final _note = TextEditingController();
  DateTime _day = DateTime.now().add(const Duration(days: 1));
  bool _busy = false;
  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _save([bool replace = false]) async {
    setState(() => _busy = true);
    final r = await attempt(context, () => widget.s.api!.post('/api/app/chats/${widget.chat}/remind', {'on': isoDay(_day), 'note': _note.text.trim(), 'replace': replace}));
    if (!mounted) return;
    setState(() => _busy = false);
    if (r == null) return;
    final d = r['data'];
    if (d is Map && d['has'] is Map) {
      final h = d['has'] as Map, on = DateTime.tryParse('${h['on']}'), who = h['who'];
      if (await sure(context, 'There is already a reminder', '${on == null ? '' : dayName(context, on)}${'${h['note'] ?? ''}'.isEmpty ? '' : ': ${h['note']}'}${who == null ? '' : ', for $who'}. Replace it?', 'Replace')) return _save(true);
      return;
    }
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now(), days = [(1, 'Tomorrow'), (3, 'In 3 days'), (7, 'In a week')];
    return ListView(shrinkWrap: true, padding: const EdgeInsets.fromLTRB(20, 4, 20, 20), children: [
      Wrap(spacing: 8, runSpacing: 4, children: [
        for (final (n, l) in days) ChoiceChip(label: Text(l), labelStyle: TextStyle(fontWeight: FontWeight.w600, color: sameDay(_day, now.add(Duration(days: n))) ? context.look.background : context.look.text), selected: sameDay(_day, now.add(Duration(days: n))), onSelected: (_) => setState(() => _day = now.add(Duration(days: n)))),
        ActionChip(label: const Text('Another day'), onPressed: () async {
          final d = await showDatePicker(context: context, firstDate: now, lastDate: now.add(const Duration(days: 730)), initialDate: _day);
          if (d != null) setState(() => _day = d);
        }),
      ]),
      Padding(padding: const EdgeInsets.only(top: 10, bottom: 16), child: Text('${dayName(context, _day)}, on your Today page', style: Theme.of(context).textTheme.bodySmall)),
      Labeled('What to do', TextField(controller: _note, maxLength: 300, textCapitalization: TextCapitalization.sentences, decoration: const InputDecoration(hintText: 'Ask if the offer is fine', counterText: ''))),
      FilledButton(onPressed: _busy ? null : _save, child: const Text('Set the reminder')),
    ]);
  }
}

Future<void> visitSheet(BuildContext context, Session s, String chat, bool canTell) => sheet(context, 'Book a visit', (_) => _Visit(s, chat, canTell));

class _Visit extends StatefulWidget {
  const _Visit(this.s, this.chat, this.canTell);
  final Session s;
  final String chat;
  final bool canTell;
  @override
  State<_Visit> createState() => _VisitState();
}

class _VisitState extends State<_Visit> {
  final _title = TextEditingController(), _detail = TextEditingController(), _key = newKey();
  late String _who = widget.s.me?.id ?? '';
  late bool _tell = widget.canTell;
  DateTime? _at;
  bool _busy = false;
  String? _error;
  @override
  void dispose() {
    _title.dispose();
    _detail.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_title.text.trim().isEmpty || _at == null) return setState(() => _error = 'Say what it is, and choose a day and time.');
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final r = await widget.s.api!.post('/api/app/chats/${widget.chat}/visit', {'title': _title.text.trim(), 'detail': _detail.text.trim(), 'at': _at!.toUtc().toIso8601String(), 'user': _who, 'tell': _tell, 'key': _key});
      if (!mounted) return;
      toast(context, '${r['ok']}');
      Navigator.pop(context);
    } on ApiError catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = e.message;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final team = widget.s.me?.team ?? const <Mate>[], at = _at;
    return ListView(shrinkWrap: true, padding: const EdgeInsets.fromLTRB(20, 4, 20, 20), children: [
      Labeled('What is it?', TextField(controller: _title, maxLength: 120, textCapitalization: TextCapitalization.sentences, decoration: const InputDecoration(hintText: 'Site visit, demo, appointment', counterText: ''))),
      Labeled('When', OutlinedButton.icon(style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)), icon: const Icon(Icons.event_outlined), label: Text(at == null ? 'Choose a day and time' : '${dayName(context, at)}, ${clock(context, at)}'), onPressed: () async {
        final t = await pickMoment(context);
        if (t != null && mounted) setState(() => _at = t);
      })),
      Labeled('Who goes', DropdownButtonFormField<String>(isExpanded: true, initialValue: team.any((t) => t.id == _who) ? _who : '', items: [const DropdownMenuItem(value: '', child: Text('Decide later')), for (final t in team) DropdownMenuItem(value: t.id, child: Text(t.name))], onChanged: (v) => _who = v ?? '')),
      Labeled('Place or details', TextField(controller: _detail, maxLength: 200, decoration: const InputDecoration(counterText: ''))),
      if (widget.canTell) CheckboxListTile(contentPadding: EdgeInsets.zero, controlAffinity: ListTileControlAffinity.leading, value: _tell, onChanged: (v) => setState(() => _tell = v ?? false), title: const Text('Tell the customer now')),
      if (_error != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Semantics(liveRegion: true, child: Text(_error!, style: TextStyle(color: context.look.bad, fontWeight: FontWeight.w600)))),
      FilledButton(onPressed: _busy ? null : _save, child: const Text('Book')),
    ]);
  }
}

/// Moves a deal on, or finishes it. A win needs its value and a loss its reason.
Future<void> dealSheet(BuildContext context, Session s, ({String id, String title, num value, String stage, String kind, String? due}) d) async {
  final b = s.me?.brand;
  if (b == null) return;
  final to = await pickSheet(context, d.title, [for (final x in b.stages) if (x.name != d.stage) (x, x.kind == 'won' ? 'Won: ${x.name}' : x.kind == 'lost' ? 'Lost: ${x.name}' : 'Move to ${x.name}')]);
  if (to == null || !context.mounted) return;
  if (to.kind == 'open') {
    await attempt(context, () => s.api!.post('/api/app/deals/${d.id}/move', {'stage': to.id}));
    return;
  }
  if (to.kind == 'lost') {
    final why = await pickSheet(context, 'Why was it lost?', [for (final r in b.lostReasons) (r, r)]);
    if (why != null && context.mounted) await attempt(context, () => s.api!.post('/api/app/deals/${d.id}/close', {'stage': to.id, 'reason': why}));
    return;
  }
  final v = TextEditingController(text: d.value == 0 ? '' : '${d.value % 1 == 0 ? d.value.toInt() : d.value}');
  final ok = await showDialog<bool>(context: context, builder: (c) => AlertDialog(title: const Text('What was it worth?'), content: TextField(controller: v, autofocus: true, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: InputDecoration(prefixText: '${b.currency} ')), actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')), FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Mark as won'))]));
  final value = v.text.replaceAll(RegExp(r'[,\s]'), '');
  if (ok != true || !context.mounted) return;
  final me = s.me!, by = await pickSheet(context, 'Who converted it?', [(me.id, '${me.name} (you)'), for (final t in me.team) if (t.id != me.id) (t.id, t.name)]);
  if (by != null && context.mounted) await attempt(context, () => s.api!.post('/api/app/deals/${d.id}/close', {'stage': to.id, 'value': value, 'won_by': by}));
}
