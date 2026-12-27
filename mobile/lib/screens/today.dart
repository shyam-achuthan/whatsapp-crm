import 'package:flutter/material.dart';
import '../api.dart';
import '../models.dart';
import '../push.dart';
import '../session.dart';
import '../theme.dart';
import '../widgets/common.dart';
import 'chat.dart';

/// What one person needs when they pick up the phone: who waits for them, what is due and how they're doing.
class TodayPage extends StatefulWidget {
  const TodayPage({super.key, required this.session});
  final Session session;
  @override
  State<TodayPage> createState() => _TodayPageState();
}

class _TodayPageState extends State<TodayPage> with Fresh {
  @override
  Session get session => widget.session;
  Today? _t;
  String? _error;
  bool _busy = false;
  bool? _allowed = true;

  @override
  void initState() {
    super.initState();
    startFresh();
    Push.allowed().then((v) {
      if (mounted) setState(() => _allowed = v);
    });
  }

  @override
  void dispose() {
    stopFresh();
    super.dispose();
  }

  @override
  Future<void> load() async {
    final api = session.api;
    if (api == null) return;
    try {
      final t = Today(await api.get('/api/app/today'));
      if (mounted) {
        setState(() {
          _t = t;
          _error = null;
        });
      }
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _do(String path, [Map<String, dynamic> body = const {}]) async {
    if (_busy) return;
    setState(() => _busy = true);
    await attempt(context, () => session.api!.post(path, body));
    if (mounted) setState(() => _busy = false);
    await load();
  }

  Future<void> _next() async {
    setState(() => _busy = true);
    final r = await attempt(context, () => session.api!.get('/api/app/next'));
    if (!mounted) return;
    setState(() => _busy = false);
    if (r?['data'] case final String id) await openChatPage(context, session, id, '');
  }

  Future<void> _customer(String contact, String name) async {
    final r = await attempt(context, () => session.api!.post('/api/app/contacts/$contact/chat'));
    if (mounted && r?['data'] is String) await openChatPage(context, session, r!['data'] as String, name);
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: session,
        builder: (context, _) {
          final t = _t, me = session.me, look = context.look, text = Theme.of(context).textTheme, first = me?.name.split(' ').first ?? '';
          final h = DateTime.now().hour, hello = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
          Widget section(String title, List<Widget> rows) => Padding(
                padding: const EdgeInsets.only(top: 28),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: Semantics(header: true, child: Text(title, style: text.titleMedium))),
                  const SizedBox(height: 4),
                  for (final (i, r) in rows.indexed) ...[if (i > 0) const Divider(indent: 20, endIndent: 20), r],
                ]),
              );
          Widget stat(String label, String value, String hint) => Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(label, style: text.bodySmall), Text(value, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700, letterSpacing: -0.6, fontFeatures: [FontFeature.tabularFigures()])), Text(hint, style: text.bodySmall)]));
          return Scaffold(
            appBar: AppBar(
              titleSpacing: 20,
              title: Semantics(header: true, child: Text(me?.brand.name ?? '', overflow: TextOverflow.ellipsis)),
              actions: [if (me?.available != null) Availability(session: session), const SizedBox(width: 8)],
            ),
            body: RefreshIndicator(
              onRefresh: load,
              child: t == null
                  ? (_error == null ? const Loading() : EmptyList(title: "This page couldn't be loaded", text: _error!, action: 'Try again', onAction: load))
                  : ListView(key: const Key('today'), padding: const EdgeInsets.only(bottom: 32), children: [
                      Padding(padding: const EdgeInsets.fromLTRB(20, 12, 20, 0), child: Text('$hello${first.isEmpty ? '' : ', $first'}', style: text.headlineSmall)),
                      Padding(
                        padding: const EdgeInsets.fromLTRB(20, 4, 20, 18),
                        child: Text(!t.member ? "You're looking in from the company, so nothing is assigned to you here." : t.onLeave ? "You're on leave, so new chats go to colleagues." : t.waiting.isNotEmpty ? '${t.waiting.length} ${t.waiting.length == 1 ? 'customer is' : 'customers are'} waiting for you.' : me?.available == false ? "You're Away, so new chats go to colleagues." : "You're all caught up.", style: TextStyle(color: look.muted, fontSize: 16)),
                      ),
                      Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: FilledButton.icon(key: const Key('next'), onPressed: _busy ? null : _next, icon: const Icon(Icons.arrow_forward, size: 20), label: const Text('Next customer'))),
                      if (_allowed == null && Push.ready && (me?.push ?? false))
                        Container(
                          margin: const EdgeInsets.fromLTRB(20, 16, 20, 0), padding: const EdgeInsets.fromLTRB(14, 6, 6, 6), decoration: BoxDecoration(color: look.soft, borderRadius: BorderRadius.circular(10)),
                          child: Row(children: [
                            const Expanded(child: Text('Hear about new customers when the app is closed.')),
                            TextButton(
                                onPressed: () async {
                                  final on = await session.alertsOn(ask: true), now = await Push.allowed();
                                  if (!context.mounted) return;
                                  setState(() => _allowed = now);
                                  if (on) toast(context, 'Alerts are on for this phone');
                                },
                                child: const Text('Turn on')),
                          ]),
                        ),
                      for (final n in t.notes)
                        Container(
                          margin: const EdgeInsets.fromLTRB(20, 16, 20, 0), padding: const EdgeInsets.all(14), decoration: BoxDecoration(color: look.note, borderRadius: BorderRadius.circular(10)),
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text('A note from ${n.author.isEmpty ? 'your lead' : n.author.split(' ').first}', style: text.titleMedium),
                            Text(n.body),
                            const SizedBox(height: 8),
                            Wrap(spacing: 8, children: [
                              OutlinedButton(onPressed: _busy ? null : () => _do('/api/app/notes/${n.id}'), child: const Text('Got it')),
                              if (n.chat != null) TextButton(onPressed: () => openChatPage(context, session, n.chat!, ''), child: const Text('Open the chat')),
                            ]),
                          ]),
                        ),
                      if (t.waiting.isNotEmpty)
                        section('Waiting for you', [
                          for (final v in t.waiting)
                            Line(
                              contentPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 4), title: Text(v.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                              subtitle: Text(v.owner == null ? v.preview : '${v.preview}\nYou cover for ${v.owner}', maxLines: 2, overflow: TextOverflow.ellipsis),
                              trailing: v.target == null || v.since == null ? null : Due(target: v.target!, since: v.since!, promised: v.promised, escalated: v.escalated), onTap: () => openChatPage(context, session, v.id, v.name),
                            ),
                        ]),
                      if (t.visits.isNotEmpty)
                        section('Your visits today', [
                          for (final b in t.visits)
                            Line(
                              contentPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 4),
                              leading: SizedBox(width: 62, child: FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(b.at == null ? '' : clock(context, b.at!), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15, fontFeatures: [FontFeature.tabularFigures()])))),
                              title: Text(b.name, maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: Text([b.title, if (b.status == 'change') 'Wants a change' else if (b.status != 'confirmed') 'Not confirmed'].join('\n')),
                              trailing: b.leaving ? OutlinedButton(onPressed: _busy ? null : () => _do('/api/app/bookings/${b.id}/on-way'), child: const Text('On the way')) : TextButton(onPressed: _busy ? null : () => _visit(b.id, b.name), child: const Text('Update')),
                              onTap: b.chat == null ? null : () => openChatPage(context, session, b.chat!, b.name),
                            ),
                        ]),
                      if (t.follow.isNotEmpty)
                        section('Follow up today', [
                          for (final f in t.follow)
                            Line(
                              contentPadding: const EdgeInsets.fromLTRB(20, 4, 12, 4), title: Text(f.title, maxLines: 1, overflow: TextOverflow.ellipsis),
                              subtitle: Text([if (f.note.isNotEmpty) f.note, if (f.owed != null) '${amount(f.owed!, me?.brand.currency ?? '')} to collect', if (f.late) 'Late', if (f.whose != null) 'For ${f.whose}'].join(', ')),
                              trailing: f.call ? TextButton(onPressed: _busy ? null : () => _do('/api/app/deals/${f.id}/followed-up'), child: const Text('Done')) : null, onTap: () => _customer(f.contact, f.title),
                            ),
                        ]),
                      if (t.held.isNotEmpty) section("Scheduled messages that weren't sent", [for (final l in t.held) Line(contentPadding: const EdgeInsets.symmetric(horizontal: 20), title: Text(l.name), subtitle: Text(l.problem), onTap: () => openChatPage(context, session, l.chat, l.name))]),
                      if (t.covered.isNotEmpty) section('Colleagues cover these for you', [for (final v in t.covered) Line(contentPadding: const EdgeInsets.symmetric(horizontal: 20), title: Text(v.name), subtitle: Text('With ${v.by}'), onTap: () => openChatPage(context, session, v.id, v.name))]),
                      if (t.week case final w?)
                        section('Your last 7 days', [
                          Padding(
                            padding: const EdgeInsets.fromLTRB(20, 8, 20, 8),
                            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              stat('Answered', '${w.answered}', w.helped > 0 ? '${w.helped} for colleagues' : 'customers'),
                              stat('In time', w.own == 0 ? '–' : '${(w.met / w.own * 100).round()}%', w.own == 0 ? 'No data yet' : '${w.met} of ${w.own}'),
                              stat('Usual reply', w.median == null ? '–' : span(Duration(seconds: w.median!.round())).replaceFirst('under 1 min', '<1 min'), w.missed == 0 ? 'None missed' : '${w.missed} missed'),
                            ]),
                          ),
                        ]),
                      if (t.target case final g? when g.goal > 0)
                        section('Your target this month', [
                          Padding(
                            padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
                            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Text.rich(TextSpan(children: [TextSpan(text: amount(g.won, me?.brand.currency ?? ''), style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700, letterSpacing: -0.6)), TextSpan(text: '  of ${amount(g.goal, me?.brand.currency ?? '')}', style: TextStyle(color: look.muted))])),
                              const SizedBox(height: 10),
                              ClipRRect(borderRadius: BorderRadius.circular(4), child: LinearProgressIndicator(value: (g.won / g.goal).clamp(0, 1).toDouble(), minHeight: 8, color: look.accent, backgroundColor: look.soft, semanticsLabel: 'Your target')),
                            ]),
                          ),
                        ]),
                      if (t.month case final m?)
                        section('Your month', [
                          Padding(
                            padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
                            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Text.rich(TextSpan(children: [TextSpan(text: '${m.points}', style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700, letterSpacing: -0.6)), TextSpan(text: ' points', style: TextStyle(color: look.muted))])),
                              Text(m.points == 0 ? 'Win a deal or cover a colleague to get started' : m.behind ?? (m.rank == 1 ? "You're in first place" : '${m.wins} won, ${m.helped} helped'), style: TextStyle(color: look.muted)),
                              if (m.awards.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Wrap(spacing: 6, runSpacing: 6, children: [for (final a in m.awards) Tag(a)])),
                            ]),
                          ),
                        ]),
                    ]),
            ),
          );
        },
      );

  Future<void> _visit(String id, String name) async {
    final act = await sheet<String>(context, 'Visit with $name', (c) => ListView(shrinkWrap: true, children: [for (final (a, l) in const [('confirmed', 'They confirmed'), ('done', 'Visit done'), ('no-show', "They didn't come")]) Line(title: Text(l), onTap: () => Navigator.pop(c, a))]));
    if (act != null) await _do('/api/app/bookings/$id/$act');
  }
}

class Availability extends StatefulWidget {
  const Availability({super.key, required this.session});
  final Session session;
  @override
  State<Availability> createState() => _AvailabilityState();
}

class _AvailabilityState extends State<Availability> {
  bool _busy = false;
  @override
  Widget build(BuildContext context) {
    final on = widget.session.me?.available ?? false, look = context.look;
    return Semantics(
      button: true, toggled: on, label: on ? 'Available for chats' : 'Away', excludeSemantics: true,
      child: TextButton.icon(
        key: const Key('available'),
        onPressed: _busy ? null : () async {
          setState(() => _busy = true);
          try {
            await widget.session.setAvailable(!on);
            if (context.mounted) toast(context, on ? "You're Away. Waiting chats go to colleagues." : "You're Available for chats");
          } on ApiError catch (e) {
            if (context.mounted) toast(context, e.message);
          }
          if (mounted) setState(() => _busy = false);
        },
        icon: Container(width: 10, height: 10, decoration: BoxDecoration(shape: BoxShape.circle, color: on ? look.good : Colors.transparent, border: Border.all(color: on ? look.good : look.muted, width: 2))),
        label: Text(on ? 'Available' : 'Away'),
      ),
    );
  }
}
