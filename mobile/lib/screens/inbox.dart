import 'dart:async';
import 'package:flutter/material.dart';
import '../api.dart';
import '../models.dart';
import '../session.dart';
import '../theme.dart';
import '../widgets/common.dart';
import 'chat.dart';

const _filters = [('open', 'Open'), ('mine', 'Mine'), ('waiting', 'Needs a person'), ('unassigned', 'Unassigned'), ('late', 'Late'), ('closing', 'Closing soon'), ('failed', 'Not delivered'), ('closed', 'Closed')];
const _empty = {'open': 'No open chats', 'mine': 'No chats are yours right now', 'waiting': 'Nobody is waiting', 'unassigned': 'Every chat has someone', 'late': 'Nobody is waiting too long', 'closing': 'No chat is about to close', 'failed': 'Everything was delivered', 'closed': 'No closed chats yet'};

class Inbox extends StatefulWidget {
  const Inbox({super.key, required this.session});
  final Session session;
  @override
  State<Inbox> createState() => _InboxState();
}

class _InboxState extends State<Inbox> with Fresh {
  @override
  Session get session => widget.session;
  String _filter = 'open';
  final _query = TextEditingController();
  bool _searching = false, _more = false, _paused = false;
  int _size = 50, _ask = 0;
  List<ChatRow>? _rows;
  String? _error;
  Timer? _typing;

  @override
  void initState() {
    super.initState();
    startFresh();
  }

  @override
  void dispose() {
    stopFresh();
    _typing?.cancel();
    _query.dispose();
    super.dispose();
  }

  @override
  Future<void> load() async {
    final api = session.api, ask = ++_ask, q = _query.text.trim();
    if (api == null) return;
    try {
      final r = await api.get('/api/app/chats', {'f': _filter, 'size': '$_size', if (q.isNotEmpty) 'q': q});
      if (!mounted || ask != _ask) return;
      setState(() {
        _rows = [for (final c in r['chats']) ChatRow(Map<String, dynamic>.from(c))];
        _more = r['more'] == true;
        _paused = r['paused'] == true;
        _error = null;
      });
    } on ApiError catch (e) {
      if (mounted && ask == _ask) setState(() => _error = e.message);
    }
  }

  void _pick(String f) {
    setState(() {
      _filter = f;
      _size = 50;
      _rows = null;
      _error = null;
    });
    load();
  }

  @override
  Widget build(BuildContext context) {
    final rows = _rows, me = session.me;
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 16,
        title: _searching
            ? TextField(
                key: const Key('search'), controller: _query, autofocus: true, textInputAction: TextInputAction.search,
                decoration: const InputDecoration(hintText: 'Name, number or words', filled: false, border: InputBorder.none, enabledBorder: InputBorder.none, focusedBorder: InputBorder.none, contentPadding: EdgeInsets.zero),
                onChanged: (_) {
                  _typing?.cancel();
                  _typing = Timer(const Duration(milliseconds: 350), load);
                })
            : Semantics(header: true, child: const Text('Chats')),
        actions: [
          IconButton(
              tooltip: _searching ? 'Stop searching' : 'Search', icon: Icon(_searching ? Icons.close : Icons.search),
              onPressed: () {
                setState(() => _searching = !_searching);
                if (!_searching && _query.text.isNotEmpty) {
                  _query.clear();
                  load();
                }
              }),
          const SizedBox(width: 4),
        ],
      ),
      body: Column(children: [
        SizedBox(
          height: 58,
          child: ListView(
            scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
            children: [for (final (id, label) in _filters) Padding(padding: const EdgeInsets.symmetric(horizontal: 4), child: ChoiceChip(label: Text(label), labelStyle: TextStyle(fontWeight: FontWeight.w600, color: _filter == id ? context.look.background : context.look.text), selected: _filter == id, onSelected: (_) => _pick(id)))],
          ),
        ),
        const Divider(),
        Expanded(
          child: RefreshIndicator(
            onRefresh: load,
            child: rows == null
                ? (_error == null ? const Loading() : EmptyList(title: "The chats couldn't be loaded", text: _error!, action: 'Try again', onAction: load))
                : rows.isEmpty
                    ? EmptyList(title: _paused ? 'Too many searches' : _query.text.trim().isNotEmpty ? 'Nothing found' : _empty[_filter]!, text: _paused ? 'Wait 15 minutes before you search for more numbers.' : '')
                    : ListView.separated(
                        key: const Key('chats'), physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 96), itemCount: rows.length + (_more ? 1 : 0), separatorBuilder: (_, _) => const Divider(indent: 72),
                        itemBuilder: (context, i) => i == rows.length
                            ? Padding(padding: const EdgeInsets.all(16), child: OutlinedButton(onPressed: () {
                                _size += 50;
                                load();
                              }, child: const Text('Show more')))
                            : _Row(rows[i], many: (me?.numbers.length ?? 1) > 1, onTap: () => openChatPage(context, session, rows[i].id, rows[i].name)),
                      ),
          ),
        ),
      ]),
    );
  }
}

class _Row extends StatelessWidget {
  const _Row(this.c, {required this.many, required this.onTap});
  final ChatRow c;
  final bool many;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final look = context.look, bold = c.unread > 0;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.all(16).copyWith(top: 12, bottom: 12),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Avatar(c.name),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Expanded(child: Text(c.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 16, fontWeight: bold ? FontWeight.w700 : FontWeight.w600, letterSpacing: -0.1))),
                const SizedBox(width: 8),
                if (c.at != null) Text(shortTime(context, c.at!), style: TextStyle(fontSize: 13, color: look.muted, fontFeatures: const [FontFeature.tabularFigures()])),
              ]),
              const SizedBox(height: 2),
              Row(children: [
                Expanded(child: Text(c.preview.isEmpty ? 'No messages yet' : c.preview, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: bold ? look.text : look.muted, fontWeight: bold ? FontWeight.w600 : null))),
                if (bold)
                  Padding(
                    padding: const EdgeInsets.only(left: 8),
                    child: Semantics(
                      label: '${c.unread} unread', excludeSemantics: true,
                      child: Container(constraints: const BoxConstraints(minWidth: 22), padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2), decoration: BoxDecoration(color: look.accent, borderRadius: BorderRadius.circular(11)), child: Text('${c.unread}', textAlign: TextAlign.center, style: TextStyle(color: onColor(look.accent), fontSize: 12.5, fontWeight: FontWeight.w700))),
                    ),
                  ),
              ]),
              const SizedBox(height: 7),
              Wrap(spacing: 6, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
                if (c.waits) Due(target: c.target!, since: c.waitingSince!, promised: c.promised, escalated: c.escalated),
                Text([if (c.mine) 'You' else if (c.assignee != null) c.assignee! else if (c.human) 'Unassigned' else 'AI is answering', if (many) 'on ${c.number}'].join(', '), style: TextStyle(fontSize: 13, color: look.muted)),
              ]),
            ]),
          ),
        ]),
      ),
    );
  }
}
