import 'package:flutter/material.dart';
import '../api.dart';
import '../models.dart';
import '../session.dart';
import '../widgets/common.dart';
import '../widgets/sheets.dart';
import 'chat.dart';
import 'customers.dart';

/// Everything known about the customer of one chat.
class Details extends StatefulWidget {
  const Details({super.key, required this.session, required this.id});
  final Session session;
  final String id;
  @override
  State<Details> createState() => _DetailsState();
}

class _DetailsState extends State<Details> with Fresh {
  @override
  Session get session => widget.session;
  OpenChat? _o;
  String? _error;
  @override
  bool wants(String? chat) => chat == null || chat == widget.id;
  @override
  void initState() {
    super.initState();
    startFresh();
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
      final o = OpenChat(await api.get('/api/app/chats/${widget.id}', {'keep': '20'}));
      if (mounted) setState(() => _o = o);
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _booking(String id, String title) async {
    final act = await pickSheet(context, title, const [('confirmed', 'They confirmed'), ('done', 'Done'), ('no-show', "They didn't come"), ('cancel', 'Cancel it')]);
    if (act == null || !mounted) return;
    var tell = false;
    if (act == 'cancel') {
      final how = await pickSheet(context, 'Cancel $title?', const [('tell', 'Cancel, and tell the customer'), ('quiet', 'Cancel without a message')]);
      if (how == null || !mounted) return;
      tell = how == 'tell';
    }
    await attempt(context, () => session.api!.post('/api/app/bookings/$id/$act', {'tell': tell}));
    await load();
  }

  @override
  Widget build(BuildContext context) {
    final o = _o, me = session.me, text = Theme.of(context).textTheme;
    if (o == null) return Scaffold(appBar: AppBar(), body: _error == null ? const Loading() : Empty(title: "This couldn't be opened", text: _error!, action: 'Try again', onAction: load));
    final c = o.contact;
    Widget title(String t) => Padding(padding: const EdgeInsets.fromLTRB(20, 26, 20, 4), child: Semantics(header: true, child: Text(t, style: text.titleMedium)));
    Widget row(String k, String v) => Line(contentPadding: const EdgeInsets.symmetric(horizontal: 20), title: Text(v), subtitle: Text(k));
    const states = {'waiting': 'Not confirmed', 'confirmed': 'Confirmed', 'change': 'Wants a change', 'cancelled': 'Cancelled', 'done': 'Done', 'no_show': "Didn't come"};
    return Scaffold(
      appBar: AppBar(title: const Text('Customer'), actions: [
        TextButton(key: const Key('edit'), onPressed: () async {
          if (await editCustomer(context, session, c)) await load();
        }, child: const Text('Edit')),
        const SizedBox(width: 8),
      ]),
      body: ListView(padding: const EdgeInsets.only(bottom: 32), children: [
        Padding(padding: const EdgeInsets.fromLTRB(20, 12, 20, 8), child: Row(children: [Avatar(c.name, size: 56), const SizedBox(width: 14), Expanded(child: Text(c.name, style: text.headlineSmall))])),
        if (c.tags.isNotEmpty) Padding(padding: const EdgeInsets.fromLTRB(20, 4, 20, 8), child: Wrap(spacing: 6, runSpacing: 6, children: [for (final t in c.tags) Tag(t)])),
        if (c.phone != null) row('WhatsApp', '+${c.phone}'),
        if ((c.company ?? '').isNotEmpty) row('Company', c.company!),
        if ((c.email ?? '').isNotEmpty) row('Email', c.email!),
        if (c.source.isNotEmpty) row('Came from', c.source),
        row('Offers and news', switch (c.optIn) { 'opted_in' => 'Agreed to get them', 'opted_out' => "Doesn't want them", _ => "Hasn't said" }),
        if (o.owner != null) row('Owner', me?.mate(o.owner) ?? ''),
        if (c.notes.isNotEmpty) ...[title('Notes'), Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: Text(c.notes))],
        if (me?.brand.shows('pipeline') ?? true) ...[
          title('Deals'),
          if (o.deals.isEmpty) Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: Text('No deals yet. A reminder starts one.', style: text.bodySmall)),
          for (final d in o.deals)
            Line(
              contentPadding: const EdgeInsets.fromLTRB(20, 0, 12, 0), title: Text(d.title), subtitle: Text([d.stage, if (d.value > 0) amount(d.value, me?.brand.currency ?? ''), if (d.due != null) 'follow up ${dayName(context, DateTime.parse(d.due!)).toLowerCase()}'].join(', ')),
              trailing: d.kind == 'open' ? TextButton(onPressed: () async {
                await dealSheet(context, session, d);
                await load();
              }, child: const Text('Move')) : null,
            ),
          Padding(padding: const EdgeInsets.fromLTRB(20, 6, 20, 0), child: OutlinedButton(onPressed: () => remindSheet(context, session, widget.id).then((_) => load()), child: const Text('Remind me'))),
        ],
        if (me?.brand.shows('bookings') ?? true) ...[
          title('Visits and orders'),
          for (final b in o.bookings)
            Line(
              contentPadding: const EdgeInsets.fromLTRB(20, 0, 12, 0), title: Text(b.title), subtitle: Text([if (b.at != null) '${dayName(context, b.at!)}, ${clock(context, b.at!)}', states[b.status] ?? b.status].join(', ')),
              trailing: b.kind == 'visit' && !const ['cancelled', 'done', 'no_show'].contains(b.status) ? TextButton(onPressed: () => _booking(b.id, b.title), child: const Text('Update')) : null,
            ),
          Padding(padding: const EdgeInsets.fromLTRB(20, 6, 20, 0), child: OutlinedButton(onPressed: () => visitSheet(context, session, widget.id, o.canType).then((_) => load()), child: const Text('Book a visit'))),
        ],
        if (o.later.isNotEmpty) ...[
          title('Scheduled messages'),
          for (final l in o.later)
            Line(
              contentPadding: const EdgeInsets.fromLTRB(20, 0, 12, 0), title: Text(l.body, maxLines: 2, overflow: TextOverflow.ellipsis), subtitle: Text(l.problem ?? (l.at == null ? '' : '${dayName(context, l.at!)}, ${clock(context, l.at!)}')),
              trailing: TextButton(onPressed: () async {
                if (!await sure(context, 'Remove this message?', 'It will not be sent.', 'Remove') || !context.mounted) return;
                await attempt(context, () => session.api!.post('/api/app/chats/${widget.id}/drop-later', {'later': l.id}));
                await load();
              }, child: const Text('Remove')),
            ),
        ],
        if (o.others.isNotEmpty) ...[title('Also wrote to'), for (final x in o.others) Line(contentPadding: const EdgeInsets.symmetric(horizontal: 20), title: Text(x.label), subtitle: x.waiting ? const Text('Waiting there for a reply') : null, trailing: const Icon(Icons.chevron_right), onTap: () => openChatPage(context, session, x.id, c.name))],
      ]),
    );
  }
}
