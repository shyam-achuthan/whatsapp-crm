import 'dart:async';
import 'dart:io';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:record/record.dart';
import 'package:url_launcher/url_launcher.dart';
import '../api.dart';
import '../models.dart';
import '../session.dart';
import '../theme.dart';
import '../widgets/bubble.dart';
import '../widgets/common.dart';
import '../widgets/sheets.dart';
import 'details.dart';

Future<void> openChatPage(BuildContext context, Session s, String id, String name) => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ChatScreen(session: s, id: id, name: name)));

/// A reply on its way. It stays on the screen until the server has it, and can be tried again without being sent twice.
class _Outgoing {
  _Outgoing(this.fields, this.file) : key = newKey();
  final Map<String, String> fields;
  final Upload? file;
  final String key;
  String? error;
  bool get note => fields['note'] == '1';
  String get body => fields['body'] ?? '';
}

class ChatScreen extends StatefulWidget {
  const ChatScreen({super.key, required this.session, required this.id, this.name = ''});
  final Session session;
  final String id, name;
  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> with Fresh {
  @override
  Session get session => widget.session;

  /// Kept, because the page is still drawn for a moment after signing out.
  late final Api _api;
  String get _path => '/api/app/chats/${widget.id}';
  late final _text = TextEditingController(text: session.drafts[widget.id] ?? '');
  final _scroll = ScrollController(), _focus = FocusNode(), _recorder = AudioRecorder();
  final List<_Outgoing> _out = [];
  OpenChat? _o;
  String? _error, _before;
  Upload? _file;
  int _keep = 50, _ask = 0;
  bool _note = false, _busy = false, _older = false, _called = false;
  DateTime? _recording;
  Timer? _tick;
  late final AppLifecycleListener _life;

  @override
  bool wants(String? chat) => chat == null || chat == widget.id;

  @override
  void initState() {
    super.initState();
    _api = session.api!;
    _before = session.openChat;
    session.openChat = widget.id;
    _scroll.addListener(_edge);
    _life = AppLifecycleListener(onResume: _afterCall);
    startFresh();
  }

  @override
  void dispose() {
    stopFresh();
    if (session.openChat == widget.id) session.openChat = _before;
    _life.dispose();
    _tick?.cancel();
    _recorder.dispose();
    _text.dispose();
    _scroll.dispose();
    _focus.dispose();
    super.dispose();
  }

  void _edge() {
    if (_scroll.position.extentAfter < 300 && (_o?.more ?? false) && !_older && _keep < 1000) {
      _older = true;
      _keep += 50;
      load().whenComplete(() => _older = false);
    }
  }

  @override
  Future<void> load() async {
    final api = session.api, ask = ++_ask;
    if (api == null) return;
    try {
      final o = OpenChat(await api.get(_path, {'keep': '$_keep'}));
      if (!mounted || ask != _ask) return;
      setState(() {
        _o = o;
        _error = null;
      });
      if (o.unread > 0 && (WidgetsBinding.instance.lifecycleState ?? AppLifecycleState.resumed) == AppLifecycleState.resumed) unawaited(api.post('$_path/read').then((_) {}, onError: (_) {}));
    } on ApiError catch (e) {
      if (mounted && ask == _ask) {
        setState(() {
          _error = e.message;
          // No longer theirs to see, so it goes from the screen too.
          if (e.status == 404) _o = null;
        });
      }
    }
  }

  Future<Map<String, dynamic>?> _act(String act, [Map<String, dynamic> body = const {}]) async {
    if (_busy) return null;
    setState(() => _busy = true);
    final r = await attempt(context, () => _api.post('$_path/$act', body));
    if (mounted) setState(() => _busy = false);
    await load();
    return r;
  }

  // ---- Sending ----

  void _submit({Map<String, String> extra = const {}}) {
    final o = _o, body = _text.text.trim();
    if (o == null || (body.isEmpty && _file == null)) return;
    final m = _Outgoing({'body': body, 'seen': '${o.lastOut}', 'heard': '${o.lastIn}', if (_note) 'note': '1', ...extra}, _note ? null : _file);
    _text.clear();
    session.draft(widget.id, '');
    HapticFeedback.lightImpact();
    setState(() {
      _file = null;
      _note = false;
      _out.add(m);
    });
    if (_scroll.hasClients) _scroll.jumpTo(0);
    _send(m);
  }

  Future<void> _send(_Outgoing m) async {
    setState(() => m.error = null);
    try {
      final r = await _api.reply(widget.id, {...m.fields, 'key': m.key}, m.file);
      if (!mounted) return;
      if (r['data'] case {'newer': final Map<dynamic, dynamic> n}) {
        final yes = await sure(context, '${n['name'] ?? 'A colleague'} has just answered', '“${n['body']}”\n\nSend yours too?', 'Send mine too', no: "Don't send");
        if (!mounted) return;
        if (yes) {
          m.fields['seen'] = '${n['seq']}';
          return _send(m);
        }
        setState(() => _out.remove(m));
        if (_text.text.isEmpty) _text.text = m.body;
        return;
      }
      toast(context, '${r['ok'] ?? ''}');
      await load();
      if (mounted) setState(() => _out.remove(m));
    } on ApiError catch (e) {
      if (mounted) setState(() => m.error = e.message);
    }
  }

  void _attach(Upload u) {
    if (u.bytes.length > 16 * 1024 * 1024) return toast(context, 'Files can be up to 16 MB.');
    if (u.bytes.isEmpty) return toast(context, 'That file is empty.');
    setState(() {
      _file = u;
      _note = false;
    });
  }

  Future<void> _photo(ImageSource from) async {
    try {
      final x = await ImagePicker().pickImage(source: from, maxWidth: 2048, maxHeight: 2048, imageQuality: 85);
      if (x != null) _attach(Upload(await x.readAsBytes(), x.name, x.mimeType ?? mimeFor(x.name)));
    } on PlatformException {
      if (mounted) toast(context, "Allow this in your phone's settings first.");
    }
  }

  Future<void> _pickFile() async {
    final x = await FilePicker.pickFile();
    if (x?.path != null) _attach(Upload(await File(x!.path!).readAsBytes(), x.name, mimeFor(x.name)));
  }

  Future<void> _quick() async {
    final q = await quickSheet(context, session.me?.quick ?? const []);
    if (q == null || !mounted) return;
    _text.text = q.body;
    session.draft(widget.id, q.body);
    _text.selection = TextSelection.collapsed(offset: _text.text.length);
    if (q.file != null) {
      try {
        _attach(Upload(await _api.bytes('/api/saved/${q.id}'), q.file!, mimeFor(q.file!)));
      } on ApiError catch (e) {
        if (mounted) toast(context, e.message);
      }
    }
    _focus.requestFocus();
  }

  Future<void> _template() async {
    final o = _o, t = await templateSheet(context, session.me?.templates ?? const [], (o?.contact.given ?? '').split(' ').first);
    if (t != null && o != null && mounted) await _act('template', {'template': t.template.id, 'vars': t.vars, 'seen': '${o.lastOut}', 'heard': '${o.lastIn}', 'key': newKey()});
  }

  Future<void> _record() async {
    if (_recording != null) {
      final path = await _recorder.stop(), long = DateTime.now().difference(_recording!);
      _tick?.cancel();
      if (!mounted) return;
      setState(() => _recording = null);
      if (path == null || long.inMilliseconds < 700) return toast(context, 'That was too short. Speak, then press Done.');
      final f = File(path), bytes = await f.readAsBytes();
      await f.delete();
      _attach(Upload(bytes, 'voice-note.m4a', 'audio/mp4'));
      return;
    }
    if (!await _recorder.hasPermission()) {
      if (mounted) toast(context, "Allow the microphone in your phone's settings first.");
      return;
    }
    await _recorder.start(const RecordConfig(encoder: AudioEncoder.aacLc, bitRate: 64000, sampleRate: 44100, numChannels: 1), path: '${(await filesFolder()).path}/voice-${newKey()}.m4a');
    if (!mounted) return;
    setState(() => _recording = DateTime.now());
    _tick = Timer.periodic(const Duration(seconds: 1), (_) => setState(() {}));
  }

  Future<void> _more() async {
    final hasText = _text.text.trim().isNotEmpty || _file != null;
    _focus.unfocus();
    final pick = await pickSheet(context, 'Add to your reply', [('camera', 'Take a photo'), ('library', 'Choose a photo'), ('file', 'Choose a file'), ('quick', 'Use a saved reply'), ('template', 'Send a template'), if (hasText && !_note) ...const [('promise', 'Send, and promise an answer by a time'), ('later', 'Send this later')]]);
    if (!mounted) return;
    switch (pick) {
      case 'camera': await _photo(ImageSource.camera);
      case 'library': await _photo(ImageSource.gallery);
      case 'file': await _pickFile();
      case 'quick': await _quick();
      case 'template': await _template();
      case 'promise':
        final p = await pickSheet(context, 'When will you have the answer?', const [('30', 'In 30 minutes'), ('60', 'In 1 hour'), ('180', 'In 3 hours'), ('morning', 'Tomorrow morning')]);
        if (p != null) _submit(extra: {'promise': p});
      case 'later':
        final at = await pickMoment(context, days: 60);
        if (at != null) _submit(extra: {'at': at.toUtc().toIso8601String()});
    }
  }

  // ---- What to do with the chat ----

  Future<void> _finish(String act) async {
    final r = await _act(act, {'last_read': '${_o?.lastIn ?? 0}'});
    if (r == null || !mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text('${r['ok']}'.isEmpty ? 'Done' : '${r['ok']}'), action: SnackBarAction(label: 'Next customer', textColor: context.look.background, onPressed: _next)));
  }

  Future<void> _next() async {
    final r = await attempt(context, () => _api.get('/api/app/next', {'from': widget.id}));
    if (r?['data'] case final String id when mounted && id != widget.id) await Navigator.of(context).pushReplacement(MaterialPageRoute<void>(builder: (_) => ChatScreen(session: session, id: id)));
  }

  Future<void> _handOver() async {
    final me = session.me, o = _o;
    if (me == null || o == null) return;
    final to = await handOverSheet(context, me, o);
    if (to != null && mounted) await _act('handover', to);
  }

  Future<void> _catchUp() async {
    toast(context, 'Reading the chat…');
    final r = await _act('catch-up'), d = r?['data'];
    if (d is! Map || !mounted) return;
    final draft = '${d['draft'] ?? ''}';
    final use = await sheet<bool>(context, 'Summary', (c) => ListView(shrinkWrap: true, padding: const EdgeInsets.fromLTRB(20, 0, 20, 20), children: [
          Text('${d['summary'] ?? ''}'),
          if (draft.isNotEmpty) ...[
            const SizedBox(height: 18),
            Text('Suggested reply', style: Theme.of(c).textTheme.titleMedium),
            const SizedBox(height: 6),
            Container(padding: const EdgeInsets.all(14), decoration: BoxDecoration(color: c.look.soft, borderRadius: BorderRadius.circular(12)), child: Text(draft)),
            const SizedBox(height: 14),
            FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Use this reply')),
            Padding(padding: const EdgeInsets.only(top: 8), child: Text('Nothing is sent until you press Send. Check it first.', style: Theme.of(c).textTheme.bodySmall)),
          ],
        ]));
    if (use == true && mounted) {
      _text.text = draft;
      session.draft(widget.id, draft);
      _focus.requestFocus();
    }
  }

  Future<void> _call() async {
    final phone = _o?.contact.phone;
    if (phone == null) return;
    _called = await launchUrl(Uri(scheme: 'tel', path: '+$phone'));
    if (!_called && mounted) toast(context, 'This device cannot make calls.');
  }

  Future<void> _afterCall() async {
    if (!_called || !mounted) return;
    _called = false;
    final r = await pickSheet(context, 'How did the call go?', const [('talked', 'We spoke'), ('none', 'No answer'), ('wrong', 'Wrong number')]);
    if (r != null && mounted) await _act('call', {'result': r});
  }

  Future<void> _reason() async {
    final r = await pickSheet(context, 'What was this chat about?', [for (final x in session.me?.brand.reasons ?? const <String>[]) (x, x)]);
    if (r != null && mounted) await _act('reason', {'reason': r});
  }

  Future<void> _details() => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => Details(session: session, id: widget.id)));

  @override
  Widget build(BuildContext context) {
    final o = _o, me = session.me, look = context.look, name = o?.contact.name ?? widget.name, human = o != null && (o.needsHuman || !o.aiOn || !(me?.brand.ai ?? false));
    final waits = human && o.open && o.waitingSince != null && o.target != null;
    final who = o == null ? '' : !human ? 'AI is answering' : o.assignee == null ? 'Unassigned' : o.assignee == me?.id ? 'With you' : 'With ${me?.mate(o.assignee) ?? ''}';
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 0,
        title: InkWell(
          onTap: o == null ? null : _details,
          child: Semantics(
            button: true, hint: 'Customer details',
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700, letterSpacing: -0.2)),
                if (o != null) Text([who, if ((me?.numbers.length ?? 1) > 1) 'on ${me!.numbers[o.number] ?? ''}'].join(', '), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, color: look.muted, fontWeight: FontWeight.w400)),
              ]),
            ),
          ),
        ),
        actions: [
          if (o?.contact.phone case final p? when !p.contains('•')) IconButton(tooltip: 'Call', icon: const Icon(Icons.call_outlined), onPressed: _call),
          if (o != null)
            PopupMenuButton<VoidCallback>(
              key: const Key('menu'), tooltip: 'More', onSelected: (f) => f(),
              itemBuilder: (_) => [
                PopupMenuItem(value: _details, child: const Text('Customer details')),
                if (me?.brand.shows('pipeline') ?? true) PopupMenuItem(value: () => remindSheet(context, session, widget.id), child: const Text('Remind me')),
                if (me?.brand.shows('bookings') ?? true) PopupMenuItem(value: () => visitSheet(context, session, widget.id, o.canType), child: const Text('Book a visit')),
                if (me?.brand.ai ?? false) PopupMenuItem(value: () => _act('ai', {'on': !o.aiOn || o.needsHuman}), child: Text(human ? 'Let the AI answer' : 'Stop the AI here')),
                if (me?.brand.reasons.isNotEmpty ?? false) PopupMenuItem(value: _reason, child: Text(o.reason == null ? 'Say what it was about' : 'About: ${o.reason}')),
                if (o.open && human && o.waitingSince == null) PopupMenuItem(value: () => _act('needs-reply'), child: const Text('This still needs a reply')),
              ],
            ),
        ],
      ),
      body: Column(children: [
        OfflineBar(connected: session.live?.connected),
        if (o != null)
          Container(
            decoration: BoxDecoration(border: Border(bottom: BorderSide(color: look.line))),
            height: 58,
            child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4), children: [
              if (waits) Padding(padding: const EdgeInsets.only(right: 8), child: Center(child: Due(target: o.target!, since: o.waitingSince!, promised: o.promised, escalated: o.escalated))),
              for (final (label, go) in [
                if (o.open) ('Hand over', _handOver),
                if (waits) ('No reply needed', () => _finish('no-reply')),
                if (o.open) ('Close', () => _finish('close')) else ('Open again', () => _act('reopen')),
                if (me?.brand.ai ?? false) ('Summary', _catchUp),
              ]) Padding(padding: const EdgeInsets.only(right: 8), child: ActionChip(label: Text(label), onPressed: _busy ? null : go)),
            ]),
          ),
        if (o != null && o.needsHuman && (o.handoffReason ?? '').isNotEmpty) Container(width: double.infinity, color: look.note, padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8), child: Text('The AI asked for a person: ${o.handoffReason}', style: const TextStyle(fontSize: 14))),
        Expanded(child: o == null ? (_error == null ? const Center(child: CircularProgressIndicator()) : Empty(title: "This chat couldn't be opened", text: _error!, action: 'Try again', onAction: load)) : _timeline(context, o)),
        if (o != null) _composer(context, o),
      ]),
    );
  }

  Widget _timeline(BuildContext context, OpenChat o) {
    final look = context.look, me = session.me?.name ?? '';
    // Newest first, because the list grows upwards from the bottom.
    final items = <(DateTime, Object)>[for (final m in o.messages) (m.at, m), for (final e in o.events) (e.at, e)]..sort((a, b) => b.$1.compareTo(a.$1));
    Widget line(String t) => Padding(padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 12), child: Text(t, textAlign: TextAlign.center, style: TextStyle(fontSize: 13, color: look.muted)));
    return ListView.builder(
      key: const Key('messages'), controller: _scroll, reverse: true, keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag, padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
      itemCount: _out.length + items.length + 1,
      itemBuilder: (context, i) {
        if (i < _out.length) return _outgoing(context, _out[_out.length - 1 - i]);
        final n = i - _out.length;
        if (n == items.length) return o.more ? const Padding(padding: EdgeInsets.all(16), child: Center(child: SizedBox.square(dimension: 22, child: CircularProgressIndicator(strokeWidth: 2)))) : const SizedBox(height: 8);
        final (at, x) = items[n];
        final first = n == items.length - 1 || !sameDay(items[n + 1].$1, at);
        final child = switch (x) {
          Msg m => Bubble(m, api: _api, me: me),
          Event e => Column(children: [
              line('${e.text}${e.kind == 'promised' && DateTime.tryParse(e.note) != null ? ' by ${clock(context, DateTime.parse(e.note).toLocal())}' : ''}, ${clock(context, e.at)}'),
              if (e.hasNote) Container(margin: const EdgeInsets.only(bottom: 8), padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8), decoration: BoxDecoration(color: look.note, borderRadius: BorderRadius.circular(10)), child: Text(e.note)),
            ]),
          _ => const SizedBox.shrink(),
        };
        return KeyedSubtree(
          key: ValueKey(x is Msg ? x.id : 'e${(x as Event).id}'),
          child: first ? Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Padding(padding: const EdgeInsets.only(top: 14, bottom: 6), child: Center(child: Tag(dayName(context, at)))), child]) : child,
        );
      },
    );
  }

  Widget _outgoing(BuildContext context, _Outgoing m) {
    final look = context.look;
    return Align(
      alignment: Alignment.centerRight,
      child: Container(
        constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width.clamp(0, 640) * 0.82),
        margin: const EdgeInsets.symmetric(vertical: 3), padding: const EdgeInsets.fromLTRB(12, 8, 12, 7),
        decoration: BoxDecoration(color: m.note ? look.note : look.soft, border: Border.all(color: m.error == null ? look.line : look.bad), borderRadius: BorderRadius.circular(14)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (m.file != null) Text(m.file!.name, style: const TextStyle(fontWeight: FontWeight.w600)),
          if (m.body.isNotEmpty) Text(m.body, style: const TextStyle(fontSize: 15.5, height: 1.4)),
          if (m.error == null)
            Padding(padding: const EdgeInsets.only(top: 2), child: Text('Sending…', style: TextStyle(fontSize: 12, color: look.muted)))
          else ...[
            Padding(padding: const EdgeInsets.only(top: 4), child: Semantics(liveRegion: true, child: Text(m.error!, style: TextStyle(color: look.bad, fontWeight: FontWeight.w600, fontSize: 13.5)))),
            Wrap(children: [
              TextButton(onPressed: () => _send(m), child: const Text('Try again')),
              TextButton(
                  onPressed: () => setState(() {
                        _out.remove(m);
                        if (_text.text.isEmpty) _text.text = m.body;
                        _file ??= m.file;
                      }),
                  child: const Text('Edit')),
            ]),
          ],
        ]),
      ),
    );
  }

  Widget _composer(BuildContext context, OpenChat o) {
    final look = context.look, file = _file, rec = _recording, blocked = !o.canType && !_note;
    return Container(
      decoration: BoxDecoration(color: _note ? look.note : look.surface, border: Border(top: BorderSide(color: look.line))),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(8, 4, 8, 8),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            if (rec == null)
              Wrap(children: [
                for (final (label, note) in const [('Reply', false), ('Private note', true)])
                  Semantics(
                    selected: _note == note,
                    child: TextButton(onPressed: () => setState(() => _note = note), style: TextButton.styleFrom(foregroundColor: _note == note ? look.text : look.muted, minimumSize: const Size(48, 40)), child: Text(label, style: TextStyle(fontWeight: _note == note ? FontWeight.w700 : FontWeight.w500, decoration: _note == note ? TextDecoration.underline : null, decorationThickness: 2))),
                  ),
              ]),
            if (file != null)
              Container(
                margin: const EdgeInsets.fromLTRB(4, 0, 4, 6), padding: const EdgeInsets.only(left: 8), decoration: BoxDecoration(color: look.soft, borderRadius: BorderRadius.circular(10)),
                child: Row(children: [
                  file.isImage ? Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: ClipRRect(borderRadius: BorderRadius.circular(6), child: Image.memory(Uint8List.fromList(file.bytes), width: 44, height: 44, fit: BoxFit.cover, cacheWidth: 132, excludeFromSemantics: true))) : Icon(file.mime.startsWith('audio/') ? Icons.mic_none : Icons.description_outlined),
                  const SizedBox(width: 10),
                  Expanded(child: Text(file.mime.startsWith('audio/') ? 'Voice note, ready to send' : file.name, maxLines: 1, overflow: TextOverflow.ellipsis)),
                  IconButton(tooltip: 'Remove the file', icon: const Icon(Icons.close), onPressed: () => setState(() => _file = null)),
                ]),
              ),
            if (rec != null)
              Row(children: [
                const SizedBox(width: 12),
                Icon(Icons.fiber_manual_record, color: look.bad, size: 16),
                const SizedBox(width: 8),
                Expanded(child: Text('Recording  ${DateTime.now().difference(rec).inMinutes}:${(DateTime.now().difference(rec).inSeconds % 60).toString().padLeft(2, '0')}', style: const TextStyle(fontFeatures: [FontFeature.tabularFigures()]))),
                TextButton(onPressed: () async {
                  await _recorder.cancel();
                  _tick?.cancel();
                  if (mounted) setState(() => _recording = null);
                }, child: const Text('Cancel')),
                FilledButton(onPressed: _record, child: const Text('Done')),
              ])
            else if (blocked)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 8),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Text('They last wrote more than 24 hours ago, so WhatsApp only allows a template now.', style: TextStyle(color: look.muted, fontSize: 14)),
                  const SizedBox(height: 8),
                  FilledButton(onPressed: _busy ? null : _template, child: const Text('Choose a template')),
                ]),
              )
            else
              ValueListenableBuilder(
                valueListenable: _text,
                builder: (context, v, _) {
                  final ready = v.text.trim().isNotEmpty || file != null;
                  return Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                    if (!_note) IconButton(key: const Key('add'), tooltip: 'Photos, files, saved replies and more', icon: const Icon(Icons.add), onPressed: _more),
                    Expanded(
                      child: TextField(
                        key: const Key('reply'), controller: _text, focusNode: _focus, minLines: 1, maxLines: 6, maxLength: 4000, textCapitalization: TextCapitalization.sentences,
                        decoration: InputDecoration(hintText: _note ? 'Only your team sees this' : file != null ? 'Add a caption' : 'Write a reply', counterText: '', contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11)),
                        onChanged: (t) => session.draft(widget.id, t),
                      ),
                    ),
                    const SizedBox(width: 6),
                    if (ready || _note)
                      IconButton.filled(key: const Key('send'), tooltip: _note ? 'Save the note' : 'Send', style: IconButton.styleFrom(minimumSize: const Size(48, 48)), onPressed: ready ? _submit : null, icon: Icon(_note ? Icons.check : Icons.send))
                    else
                      IconButton(tooltip: 'Record a voice note', style: IconButton.styleFrom(minimumSize: const Size(48, 48)), onPressed: _record, icon: const Icon(Icons.mic_none)),
                  ]);
                },
              ),
          ]),
        ),
      ),
    );
  }
}
