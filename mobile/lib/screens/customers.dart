import 'dart:async';
import 'package:flutter/material.dart';
import '../api.dart';
import '../models.dart';
import '../session.dart';
import '../widgets/common.dart';
import 'chat.dart';

class Customers extends StatefulWidget {
  const Customers({super.key, required this.session});
  final Session session;
  @override
  State<Customers> createState() => _CustomersState();
}

typedef _Customer = ({String id, String name, String sub, List<String> tags});

class _CustomersState extends State<Customers> {
  final _query = TextEditingController();
  List<_Customer>? _rows;
  bool _more = false, _paused = false, _opening = false;
  int _size = 50, _ask = 0;
  String? _error;
  Timer? _typing;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _typing?.cancel();
    _query.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final api = widget.session.api, ask = ++_ask, q = _query.text.trim();
    if (api == null) return;
    try {
      final r = await api.get('/api/app/contacts', {'size': '$_size', if (q.isNotEmpty) 'q': q});
      if (!mounted || ask != _ask) return;
      setState(() {
        _rows = [for (final c in r['contacts']) (id: '${c['id']}', name: '${c['name']}', sub: [if ('${c['company'] ?? ''}'.isNotEmpty) '${c['company']}', if (c['phone'] != null) '+${c['phone']}'].join(', '), tags: [for (final t in c['tags'] ?? []) '$t'])];
        _more = r['more'] == true;
        _paused = r['paused'] == true;
        _error = null;
      });
    } on ApiError catch (e) {
      if (mounted && ask == _ask) setState(() => _error = e.message);
    }
  }

  Future<void> _open(_Customer c) async {
    if (_opening) return;
    _opening = true;
    final r = await attempt(context, () => widget.session.api!.post('/api/app/contacts/${c.id}/chat'));
    _opening = false;
    if (mounted && r?['data'] is String) await openChatPage(context, widget.session, r!['data'] as String, c.name);
  }

  @override
  Widget build(BuildContext context) {
    final rows = _rows;
    return Scaffold(
      appBar: AppBar(titleSpacing: 16, title: Semantics(header: true, child: const Text('Customers'))),
      floatingActionButton: FloatingActionButton.extended(
          heroTag: 'add', icon: const Icon(Icons.add), label: const Text('Add customer', style: TextStyle(fontWeight: FontWeight.w600)),
          onPressed: () async {
            if (await editCustomer(context, widget.session, null)) await _load();
          }),
      body: Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
          child: TextField(
              key: const Key('find'), controller: _query, textInputAction: TextInputAction.search, decoration: const InputDecoration(hintText: 'Name, company, phone or email', prefixIcon: Icon(Icons.search)),
              onChanged: (_) {
                _typing?.cancel();
                _typing = Timer(const Duration(milliseconds: 350), _load);
              }),
        ),
        const Divider(),
        Expanded(
          child: RefreshIndicator(
            onRefresh: _load,
            child: rows == null
                ? (_error == null ? const Loading() : EmptyList(title: "The customers couldn't be loaded", text: _error!, action: 'Try again', onAction: _load))
                : rows.isEmpty
                    ? EmptyList(title: _paused ? 'Too many searches' : _query.text.trim().isEmpty ? 'No customers yet' : 'Nobody found', text: _paused ? 'Wait 15 minutes before you search for more numbers.' : _query.text.trim().isEmpty ? 'Everyone who writes to you appears here.' : '')
                    : ListView.separated(
                        physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 96), itemCount: rows.length + (_more ? 1 : 0), separatorBuilder: (_, _) => const Divider(indent: 72),
                        itemBuilder: (_, i) {
                          if (i == rows.length) {
                            return Padding(padding: const EdgeInsets.all(16), child: OutlinedButton(onPressed: () {
                              _size += 50;
                              _load();
                            }, child: const Text('Show more')));
                          }
                          final c = rows[i];
                          return ListTile(
                            leading: Avatar(c.name), title: Text(c.name, maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: c.sub.isEmpty && c.tags.isEmpty ? null : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [if (c.sub.isNotEmpty) Text(c.sub), if (c.tags.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Wrap(spacing: 6, runSpacing: 6, children: [for (final t in c.tags.take(3)) Tag(t)]))]),
                            onTap: () => _open(c),
                          );
                        }),
          ),
        ),
      ]),
    );
  }
}

/// Adds or changes a customer. Returns whether something was saved.
Future<bool> editCustomer(BuildContext context, Session s, Contact? c) async => await Navigator.of(context).push(MaterialPageRoute<bool>(fullscreenDialog: true, builder: (_) => _Edit(session: s, contact: c))) ?? false;

class _Edit extends StatefulWidget {
  const _Edit({required this.session, this.contact});
  final Session session;
  final Contact? contact;
  @override
  State<_Edit> createState() => _EditState();
}

class _EditState extends State<_Edit> {
  late final Map<String, String> _was = {'name': widget.contact?.given ?? '', 'email': widget.contact?.email ?? '', 'company': widget.contact?.company ?? '', 'notes': widget.contact?.notes ?? '', 'tags': widget.contact?.tags.join(', ') ?? '', 'opt_in': widget.contact?.optIn ?? 'unknown'};
  late final _f = {for (final e in _was.entries) if (e.key != 'opt_in') e.key: TextEditingController(text: e.value)};
  final _phone = TextEditingController();
  late String _opt = _was['opt_in']!;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [..._f.values, _phone]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    final now = {for (final e in _f.entries) e.key: e.value.text.trim(), 'opt_in': _opt}, id = widget.contact?.id;
    try {
      final r = await widget.session.api!.post(id == null ? '/api/app/contacts' : '/api/app/contacts/$id', id == null ? {...now, 'phone': _phone.text.trim()} : {...now, 'was': _was});
      if (!mounted) return;
      toast(context, '${r['ok']}');
      Navigator.pop(context, true);
    } on ApiError catch (e) {
      if (mounted) {
        setState(() {
          _error = e.message;
          _busy = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(widget.contact == null ? 'Add customer' : 'Edit customer')),
        body: ListView(padding: const EdgeInsets.fromLTRB(20, 8, 20, 32), children: [
          Labeled('Name', TextField(controller: _f['name'], textCapitalization: TextCapitalization.words)),
          if (widget.contact == null) Labeled('WhatsApp number', TextField(controller: _phone, keyboardType: TextInputType.phone), hint: 'With the country code, such as +91 98765 43210'),
          Labeled('Company', TextField(controller: _f['company'], textCapitalization: TextCapitalization.words)),
          Labeled('Email', TextField(controller: _f['email'], keyboardType: TextInputType.emailAddress, autocorrect: false)),
          Labeled('Tags', TextField(controller: _f['tags']), hint: 'Separate them with commas'),
          Labeled('Notes', TextField(controller: _f['notes'], maxLines: 5, minLines: 3, textCapitalization: TextCapitalization.sentences), hint: 'Only your team sees these.'),
          Labeled(
              'Offers and news',
              DropdownButtonFormField<String>(
                  initialValue: _opt, isExpanded: true, items: const [DropdownMenuItem(value: 'unknown', child: Text("They haven't said")), DropdownMenuItem(value: 'opted_in', child: Text('They agreed to get them')), DropdownMenuItem(value: 'opted_out', child: Text("They don't want them"))], onChanged: (v) => _opt = v ?? _opt)),
          if (_error != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Semantics(liveRegion: true, child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error, fontWeight: FontWeight.w600)))),
          FilledButton(onPressed: _busy ? null : _save, child: Text(_busy ? 'Saving…' : 'Save')),
        ]),
      );
}
