import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'api.dart';

/// Something changed. chat: which one, or null for "anything". alert: words meant for this person.
class LiveEvent {
  const LiveEvent({this.chat, this.alert});
  final String? chat, alert;
}

/// The open line to the server while the app is on the screen. It reconnects by itself, and says so after every reconnect, because things may have happened in between.
class Live {
  Live(this.api, {this.quiet = const Duration(seconds: 60), this.pause = const Duration(seconds: 1)});
  final Api api;

  /// The server sends a beat every 25 seconds. Nothing for this long means the line is dead, even if nobody told us.
  final Duration quiet, pause;
  final _events = StreamController<LiveEvent>.broadcast();
  Stream<LiveEvent> get events => _events.stream;
  final ValueNotifier<bool> connected = ValueNotifier(false);
  StreamSubscription<String>? _line;
  Timer? _watch, _again;
  int _tries = 0, _run = 0;
  bool _wanted = false;

  void start() {
    if (_wanted) return;
    _wanted = true;
    _tries = 0;
    unawaited(_open());
  }

  void stop() {
    _wanted = false;
    _drop();
  }

  void _drop() {
    _run++;
    _watch?.cancel();
    _again?.cancel();
    unawaited(_line?.cancel());
    _line = null;
    connected.value = false;
  }

  void _retry() {
    if (!_wanted) return;
    _drop();
    // 1, 2, 4 seconds and so on up to 30, with some chance in it so a restarted server isn't hit by everyone at once.
    final wait = pause * min(30, pow(2, _tries++)).toInt() * (0.75 + Random().nextDouble() / 2);
    _again = Timer(wait, _open);
  }

  void _alive() {
    _watch?.cancel();
    _watch = Timer(quiet, _retry);
  }

  Future<void> _open() async {
    final run = ++_run;
    _alive();
    final http.StreamedResponse r;
    try {
      r = await api.stream('/api/events');
    } catch (_) {
      if (run == _run) _retry();
      return;
    }
    if (run != _run) {
      unawaited(r.stream.listen((_) {}).cancel());
      return;
    }
    if (r.statusCode != 200) {
      unawaited(r.stream.listen((_) {}).cancel());
      if (r.statusCode == 401) {
        stop();
        api.onSignedOut?.call();
      } else {
        _retry();
      }
      return;
    }
    var kind = '';
    _line = r.stream.transform(utf8.decoder).transform(const LineSplitter()).listen((l) {
      if (run != _run) return;
      _alive();
      if (l.isEmpty) {
        kind = '';
      } else if (l.startsWith('event: ')) {
        kind = l.substring(7);
      } else if (l.startsWith('data: ')) {
        if (!connected.value) {
          connected.value = true;
          _tries = 0;
          _events.add(const LiveEvent());
        }
        if (kind == 'beat') return;
        try {
          final j = jsonDecode(l.substring(6)) as Map;
          _events.add(LiveEvent(chat: j['conversation'] as String?, alert: j['alert'] as String?));
        } catch (_) {/* A newer server may send something this app doesn't know. */}
      }
    }, onError: (_) => run == _run ? _retry() : null, onDone: () => run == _run ? _retry() : null, cancelOnError: true);
  }

  void dispose() {
    stop();
    unawaited(_events.close());
    connected.dispose();
  }
}
