import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:just_audio/just_audio.dart';
import 'package:open_filex/open_filex.dart';
import 'package:url_launcher/url_launcher.dart';
import '../api.dart';
import '../models.dart';
import '../session.dart';
import '../theme.dart';
import 'common.dart';

/// Saves a file from a chat for a moment, so the phone can show it. The name came from a stranger, so only its harmless parts are used.
Future<File> fetchFile(Api api, Msg m) async {
  final bytes = await api.bytes('/api/media/${m.id}');
  final name = (m.fileName ?? '${m.kind}.${m.mime.split(';').first.split('/').last}').replaceAll(RegExp(r'[^\p{L}\p{N}._ -]', unicode: true), '_').replaceAll(RegExp(r'^\.+'), '');
  final f = File('${(await filesFolder()).path}/${m.id}/${name.length > 80 ? name.substring(name.length - 80) : name.isEmpty ? 'file' : name}');
  await f.parent.create(recursive: true);
  return f.writeAsBytes(bytes);
}

Future<void> openFile(BuildContext context, Api api, Msg m) async {
  toast(context, 'Opening…');
  try {
    final f = await fetchFile(api, m), r = await OpenFilex.open(f.path, type: m.mime.split(';').first.trim());
    if (context.mounted) {
      ScaffoldMessenger.of(context).hideCurrentSnackBar();
      if (r.type != ResultType.done) toast(context, 'No app on this phone can open this file.');
    }
  } on ApiError catch (e) {
    if (context.mounted) toast(context, e.message);
  }
}

class Bubble extends StatelessWidget {
  const Bubble(this.m, {super.key, required this.api, required this.me});
  final Msg m;
  final Api api;
  final String me;

  @override
  Widget build(BuildContext context) {
    final look = context.look, own = !m.incoming, link = RegExp(r'https?://\S+').firstMatch(m.body)?[0];
    final fill = m.note ? look.note : m.incoming || m.enquiry ? look.surface : look.soft;
    final parts = <Widget>[
      if (m.note) Text('Private note from ${m.by == me ? 'you' : m.by}', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: look.muted))
      else if (m.enquiry) Text('Enquiry', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: look.muted))
      else if (own) Text('${m.by == me ? 'You' : m.by}${m.behalf != null && m.behalf != m.by ? ' for ${m.behalf}' : ''}', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: look.muted)),
      if (m.file) _Media(m, api: api),
      if (m.body.isNotEmpty) Text(m.body, style: const TextStyle(fontSize: 15.5, height: 1.4)),
      if (m.transcript case final t? when t.isNotEmpty) Text('“$t”', style: TextStyle(fontSize: 14.5, height: 1.4, fontStyle: FontStyle.italic, color: look.muted)),
      if (m.body.isEmpty && !m.file && (m.transcript ?? '').isEmpty) Text('A ${m.kind.replaceAll('_', ' ')} this app cannot show', style: TextStyle(color: look.muted, fontStyle: FontStyle.italic)),
      if (m.buttons.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Wrap(spacing: 6, runSpacing: 6, children: [for (final b in m.buttons) Tag(b, fill: look.surface)])),
      if (m.failed) Padding(padding: const EdgeInsets.only(top: 4), child: Text('Not sent. ${m.error ?? ''}'.trim(), style: TextStyle(color: look.bad, fontWeight: FontWeight.w600, fontSize: 13.5))),
      Padding(
        padding: const EdgeInsets.only(top: 2),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Text(clock(context, m.at), style: TextStyle(fontSize: 12, color: look.muted, fontFeatures: const [FontFeature.tabularFigures()])),
          if (own && !m.note && !m.enquiry && !m.failed) ...[const SizedBox(width: 4), Tick(m.status)],
        ]),
      ),
    ];
    return Align(
      alignment: own ? Alignment.centerRight : Alignment.centerLeft,
      child: GestureDetector(
        onLongPress: () async {
          await HapticFeedback.selectionClick();
          if (!context.mounted) return;
          await sheet<void>(context, 'Message', (c) => ListView(shrinkWrap: true, children: [
                if (m.body.isNotEmpty || m.transcript != null)
                  ListTile(leading: const Icon(Icons.copy_outlined), title: const Text('Copy the text'), onTap: () {
                    Clipboard.setData(ClipboardData(text: m.body.isNotEmpty ? m.body : m.transcript!));
                    Navigator.pop(c);
                    toast(context, 'Copied');
                  }),
                if (link != null)
                  ListTile(leading: const Icon(Icons.open_in_new), title: const Text('Open the link'), subtitle: Text(link, maxLines: 2, overflow: TextOverflow.ellipsis), onTap: () {
                    Navigator.pop(c);
                    launchUrl(Uri.parse(link), mode: LaunchMode.externalApplication);
                  }),
                if (m.file) ListTile(leading: const Icon(Icons.open_in_new), title: const Text('Open the file in another app'), onTap: () {
                  Navigator.pop(c);
                  openFile(context, api, m);
                }),
                ListTile(leading: const Icon(Icons.schedule), title: Text('${dayName(c, m.at)}, ${clock(c, m.at)}')),
              ]));
        },
        child: Container(
          constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width.clamp(0, 640) * 0.82),
          margin: const EdgeInsets.symmetric(vertical: 3), padding: const EdgeInsets.fromLTRB(12, 8, 12, 7),
          decoration: BoxDecoration(color: fill, border: Border.all(color: m.failed ? look.bad : look.line), borderRadius: BorderRadius.only(topLeft: const Radius.circular(14), topRight: const Radius.circular(14), bottomLeft: Radius.circular(own ? 14 : 4), bottomRight: Radius.circular(own ? 4 : 14))),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [for (final (i, p) in parts.indexed) i == 0 ? p : Padding(padding: const EdgeInsets.only(top: 3), child: p)]),
        ),
      ),
    );
  }
}

/// How far a message got.
class Tick extends StatelessWidget {
  const Tick(this.status, {super.key});
  final String status;
  @override
  Widget build(BuildContext context) {
    final look = context.look;
    final (icon, label) = switch (status) { 'read' => (Icons.done_all, 'Read'), 'delivered' => (Icons.done_all, 'Delivered'), 'sent' => (Icons.done, 'Sent'), _ => (Icons.schedule, 'Sending') };
    return Icon(icon, size: 15, semanticLabel: label, color: status == 'read' ? look.accent : look.muted);
  }
}

class _Media extends StatelessWidget {
  const _Media(this.m, {required this.api});
  final Msg m;
  final Api api;
  @override
  Widget build(BuildContext context) {
    final look = context.look;
    if (m.mime.startsWith('image/')) {
      final img = NetworkImage('${api.server}/api/media/${m.id}', headers: api.headers), label = m.body.isEmpty ? 'Photo' : 'Photo: ${m.body}';
      return Semantics(
        button: true, label: label, excludeSemantics: true,
        child: GestureDetector(
          onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(fullscreenDialog: true, builder: (_) => _Photo(img))),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(8),
            child: ConstrainedBox(constraints: const BoxConstraints(maxHeight: 280), child: Image(image: ResizeImage(img, width: 900, policy: ResizeImagePolicy.fit), fit: BoxFit.cover, errorBuilder: (_, _, _) => Padding(padding: const EdgeInsets.all(12), child: Text("The photo couldn't be loaded", style: TextStyle(color: look.muted))), loadingBuilder: (_, child, p) => p == null ? child : Container(width: 220, height: 160, color: look.soft))),
          ),
        ),
      );
    }
    if (m.mime.startsWith('audio/')) return _Voice(m, api: api);
    return InkWell(
      onTap: () => openFile(context, api, m),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(mainAxisSize: MainAxisSize.min, children: [Icon(m.mime.startsWith('video/') ? Icons.play_circle_outline : Icons.description_outlined, color: look.text), const SizedBox(width: 8), Flexible(child: Text(m.fileName ?? (m.mime.startsWith('video/') ? 'Video' : 'File'), style: const TextStyle(fontWeight: FontWeight.w600, decoration: TextDecoration.underline)))]),
      ),
    );
  }
}

class _Photo extends StatelessWidget {
  const _Photo(this.img);
  final ImageProvider img;
  @override
  Widget build(BuildContext context) => Scaffold(backgroundColor: Colors.black, appBar: AppBar(backgroundColor: Colors.black, foregroundColor: Colors.white), body: Center(child: InteractiveViewer(maxScale: 5, child: Image(image: img, semanticLabel: 'Photo'))));
}

/// A voice note. Only one plays at a time.
class _Voice extends StatefulWidget {
  const _Voice(this.m, {required this.api});
  final Msg m;
  final Api api;
  @override
  State<_Voice> createState() => _VoiceState();
}

class _VoiceState extends State<_Voice> {
  static _VoiceState? _now;
  AudioPlayer? _p;
  bool _busy = false;

  @override
  void dispose() {
    if (_now == this) _now = null;
    _p?.dispose();
    super.dispose();
  }

  Future<void> _press() async {
    if (_busy) return;
    if (_p?.playing ?? false) {
      await _p!.pause();
      if (mounted) setState(() {});
      return;
    }
    if (_now != this) await _now?._p?.pause();
    _now = this;
    setState(() => _busy = true);
    try {
      if (_p == null) {
        final f = await fetchFile(widget.api, widget.m), p = AudioPlayer();
        await p.setFilePath(f.path);
        p.playerStateStream.listen((s) {
          if (s.processingState == ProcessingState.completed) {
            p.pause();
            p.seek(Duration.zero);
          }
          if (mounted) setState(() {});
        });
        _p = p;
      }
      _p!.play().ignore();
    } on ApiError catch (e) {
      if (mounted) toast(context, e.message);
    } catch (_) {
      // Older iPhones can't play WhatsApp's own voice format.
      if (mounted) await openFile(context, widget.api, widget.m);
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final p = _p, look = context.look, on = p?.playing ?? false;
    String t(Duration d) => '${d.inMinutes}:${(d.inSeconds % 60).toString().padLeft(2, '0')}';
    return Row(mainAxisSize: MainAxisSize.min, children: [
      IconButton.filled(tooltip: on ? 'Pause' : 'Play voice note', onPressed: _press, icon: Icon(on ? Icons.pause : Icons.play_arrow)),
      const SizedBox(width: 8),
      if (p == null)
        Text(_busy ? 'Loading…' : 'Voice note', style: const TextStyle(fontWeight: FontWeight.w600))
      else
        StreamBuilder(
          stream: p.positionStream,
          builder: (_, s) {
            final at = s.data ?? Duration.zero, all = p.duration ?? Duration.zero;
            return Row(mainAxisSize: MainAxisSize.min, children: [SizedBox(width: 110, child: LinearProgressIndicator(value: all.inMilliseconds == 0 ? 0 : (at.inMilliseconds / all.inMilliseconds).clamp(0, 1).toDouble(), color: look.accent, backgroundColor: look.line)), const SizedBox(width: 8), Text('${t(at)} / ${t(all)}', style: TextStyle(fontSize: 12.5, color: look.muted, fontFeatures: const [FontFeature.tabularFigures()]))]);
          },
        ),
    ]);
  }
}
