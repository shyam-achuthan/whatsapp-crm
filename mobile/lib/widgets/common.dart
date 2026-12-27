import 'dart:async';
import 'package:flutter/material.dart';
import '../api.dart';
import '../session.dart';
import '../theme.dart';

void toast(BuildContext context, String text) {
  if (text.isEmpty || !context.mounted) return;
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(text), duration: Duration(seconds: text.length > 60 ? 6 : 3)));
}

/// Runs something that talks to the server and says how it went. Returns null when it failed.
Future<Map<String, dynamic>?> attempt(BuildContext context, Future<Map<String, dynamic>> Function() go) async {
  try {
    final r = await go();
    if (context.mounted) toast(context, '${r['ok'] ?? ''}');
    return r;
  } on ApiError catch (e) {
    if (context.mounted) toast(context, e.message);
    return null;
  }
}

String clock(BuildContext c, DateTime t) => MaterialLocalizations.of(c).formatTimeOfDay(TimeOfDay.fromDateTime(t), alwaysUse24HourFormat: MediaQuery.alwaysUse24HourFormatOf(c));
bool sameDay(DateTime a, DateTime b) => a.year == b.year && a.month == b.month && a.day == b.day;
String isoDay(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
String dayName(BuildContext c, DateTime t) {
  final now = DateTime.now();
  if (sameDay(t, now)) return 'Today';
  if (sameDay(t, DateTime(now.year, now.month, now.day - 1))) return 'Yesterday';
  if (sameDay(t, DateTime(now.year, now.month, now.day + 1))) return 'Tomorrow';
  return MaterialLocalizations.of(c).formatMediumDate(t);
}

/// "14:05" today, "Yesterday", then the date.
String shortTime(BuildContext c, DateTime t) {
  if (sameDay(t, DateTime.now())) return clock(c, t);
  final d = dayName(c, t);
  return d == 'Yesterday' ? d : MaterialLocalizations.of(c).formatShortMonthDay(t);
}

String span(Duration d) {
  final m = d.inMinutes.abs(), h = m ~/ 60, days = m ~/ 1440;
  if (m < 1) return 'under 1 min';
  if (m < 60) return '$m min';
  if (m < 1440) return m % 60 == 0 || h >= 10 ? '$h h' : '$h h ${m % 60} min';
  return '$days ${days == 1 ? 'day' : 'days'}';
}

/// 1234567 becomes "₹ 1,234,567" with the brand's currency.
String amount(num v, String currency) {
  const signs = {'INR': '₹', 'USD': r'$', 'EUR': '€', 'GBP': '£', 'AED': 'AED ', 'SGD': r'S$', 'AUD': r'A$'};
  final n = v.abs().round().toString();
  final String out;
  if (currency == 'INR' && n.length > 3) {
    out = '${n.substring(0, n.length - 3).replaceAllMapped(RegExp(r'(\d)(?=(\d\d)+$)'), (m) => '${m[1]},')},${n.substring(n.length - 3)}';
  } else {
    out = n.replaceAllMapped(RegExp(r'(\d)(?=(\d{3})+$)'), (m) => '${m[1]},');
  }
  return '${v < 0 ? '-' : ''}${signs[currency] ?? '$currency '}$out';
}

class Tag extends StatelessWidget {
  const Tag(this.text, {super.key, this.fill, this.ink});
  final String text;
  final Color? fill, ink;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
        decoration: BoxDecoration(color: fill ?? context.look.soft, borderRadius: BorderRadius.circular(6)),
        child: Text(text, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12.5, height: 1.3, fontWeight: FontWeight.w600, color: ink ?? context.look.text, fontFeatures: const [FontFeature.tabularFigures()])),
      );
}

/// How long this customer can still wait, counted down on the screen.
class Due extends StatefulWidget {
  const Due({super.key, required this.target, required this.since, this.promised = false, this.escalated = false});
  final DateTime target, since;
  final bool promised, escalated;
  @override
  State<Due> createState() => _DueState();
}

class _DueState extends State<Due> {
  Timer? _t;
  @override
  void initState() {
    super.initState();
    _t = Timer.periodic(const Duration(seconds: 10), (_) => setState(() {}));
  }

  @override
  void dispose() {
    _t?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final look = context.look, left = widget.target.difference(DateTime.now()), all = widget.target.difference(widget.since);
    if (left.isNegative) return Tag('${span(left)} late${widget.escalated ? ', nobody free' : ''}', fill: look.bad, ink: onColor(look.bad));
    final soon = left.inSeconds < all.inSeconds * 0.4;
    return Tag('${widget.promised ? 'Promised in' : 'Reply in'} ${span(left)}', fill: soon ? look.note : null);
  }
}

class Avatar extends StatelessWidget {
  const Avatar(this.name, {super.key, this.size = 44});
  final String name;
  final double size;
  @override
  Widget build(BuildContext context) {
    final words = name.replaceAll(RegExp(r'^[@+]'), '').trim().split(RegExp(r'\s+')), text = words.take(2).map((w) => w.isEmpty ? '' : w.characters.first).join().toUpperCase();
    return ExcludeSemantics(
      child: Container(
        width: size, height: size, alignment: Alignment.center,
        decoration: BoxDecoration(color: context.look.soft, borderRadius: BorderRadius.circular(size * 0.3)),
        child: Text(text, textScaler: TextScaler.noScaling, style: TextStyle(fontWeight: FontWeight.w700, fontSize: size * 0.34, color: context.look.muted)),
      ),
    );
  }
}

/// Shown while there is no line to the server. It waits a moment, so a short gap while reconnecting doesn't flash.
class OfflineBar extends StatefulWidget {
  const OfflineBar({super.key, required this.connected});
  final ValueNotifier<bool>? connected;
  @override
  State<OfflineBar> createState() => _OfflineBarState();
}

class _OfflineBarState extends State<OfflineBar> {
  Timer? _t;
  bool _on = false;
  void _look() {
    _t?.cancel();
    if (widget.connected?.value ?? true) {
      if (_on) setState(() => _on = false);
    } else {
      _t = Timer(const Duration(seconds: 3), () => setState(() => _on = true));
    }
  }

  @override
  void initState() {
    super.initState();
    widget.connected?.addListener(_look);
    _look();
  }

  @override
  void didUpdateWidget(OfflineBar old) {
    super.didUpdateWidget(old);
    if (old.connected != widget.connected) {
      widget.connected?.addListener(_look);
      _t?.cancel();
      _on = false;
    }
  }

  @override
  void dispose() {
    // The line itself may already be gone after signing out.
    try {
      widget.connected?.removeListener(_look);
    } catch (_) {}
    _t?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => !_on
      ? const SizedBox(width: double.infinity)
      : Semantics(liveRegion: true, child: Container(width: double.infinity, color: context.look.note, padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8), child: Text('Not connected. New messages will appear when the connection is back.', style: TextStyle(color: context.look.text, fontSize: 13.5))));
}

class Empty extends StatelessWidget {
  const Empty({super.key, required this.title, this.text = '', this.action, this.onAction});
  final String title, text;
  final String? action;
  final VoidCallback? onAction;
  @override
  Widget build(BuildContext context) => Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Text(title, textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleMedium),
            if (text.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(text, textAlign: TextAlign.center, style: TextStyle(color: context.look.muted))),
            if (action != null) Padding(padding: const EdgeInsets.only(top: 18), child: OutlinedButton(onPressed: onAction, child: Text(action!))),
          ]),
        ),
      );
}

/// Something to say in the middle of a list that can still be pulled down to refresh.
class EmptyList extends StatelessWidget {
  const EmptyList({super.key, required this.title, this.text = '', this.action, this.onAction});
  final String title, text;
  final String? action;
  final VoidCallback? onAction;
  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (_, box) => ListView(physics: const AlwaysScrollableScrollPhysics(), children: [ConstrainedBox(constraints: BoxConstraints(minHeight: box.maxHeight * 0.8), child: Empty(title: title, text: text, action: action, onAction: onAction))]));
}

/// Grey shapes in the place of a list while it loads.
class Loading extends StatelessWidget {
  const Loading({super.key});
  @override
  Widget build(BuildContext context) {
    final fill = context.look.soft;
    Widget bar(double w, double h) => Container(width: w, height: h, decoration: BoxDecoration(color: fill, borderRadius: BorderRadius.circular(6)));
    return Semantics(
      label: 'Loading',
      child: ListView.builder(
        physics: const NeverScrollableScrollPhysics(), itemCount: 8,
        itemBuilder: (_, i) => Padding(padding: const EdgeInsets.all(16), child: Row(children: [Container(width: 44, height: 44, decoration: BoxDecoration(color: fill, borderRadius: BorderRadius.circular(13))), const SizedBox(width: 12), Column(crossAxisAlignment: CrossAxisAlignment.start, children: [bar(120 + (i % 3) * 30, 14), const SizedBox(height: 9), bar(190 - (i % 2) * 40, 12)])])),
      ),
    );
  }
}

/// A row in a list. With large text the button on the right moves under the words, so both still fit.
class Line extends StatelessWidget {
  const Line({super.key, this.leading, required this.title, this.subtitle, this.trailing, this.onTap, this.contentPadding});
  final Widget? leading, subtitle, trailing;
  final Widget title;
  final VoidCallback? onTap;
  final EdgeInsetsGeometry? contentPadding;
  @override
  Widget build(BuildContext context) {
    if (trailing == null || MediaQuery.textScalerOf(context).scale(10) <= 13) return ListTile(leading: leading, title: title, subtitle: subtitle, trailing: trailing, onTap: onTap, contentPadding: contentPadding);
    return ListTile(leading: leading, title: title, onTap: onTap, contentPadding: contentPadding, subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [?subtitle, const SizedBox(height: 6), trailing!]));
  }
}

/// A field with its name above it.
class Labeled extends StatelessWidget {
  const Labeled(this.label, this.field, {super.key, this.hint = ''});
  final String label, hint;
  final Widget field;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          ExcludeSemantics(child: Text(label, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14.5))),
          const SizedBox(height: 6),
          Semantics(label: label, child: field),
          if (hint.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 5), child: Text(hint, style: Theme.of(context).textTheme.bodySmall)),
        ]),
      );
}

/// A sheet from the bottom that grows with its content and stays above the keyboard.
Future<T?> sheet<T>(BuildContext context, String title, WidgetBuilder body) => showModalBottomSheet<T>(
      context: context, isScrollControlled: true, useSafeArea: true,
      builder: (c) => Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(c).bottom),
        child: SafeArea(
          top: false,
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 10), child: Semantics(header: true, child: Text(title, style: Theme.of(c).textTheme.titleLarge))),
            Flexible(child: body(c)),
          ]),
        ),
      ),
    );

Future<bool> sure(BuildContext context, String title, String text, String yes, {String no = 'Cancel'}) async =>
    await showDialog<bool>(context: context, builder: (c) => AlertDialog(title: Text(title), content: text.isEmpty ? null : Text(text), actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: Text(no)), FilledButton(key: const Key('yes'), onPressed: () => Navigator.pop(c, true), child: Text(yes))])) ?? false;

/// Loads something now, and again after every live change. A page that is covered or on another tab waits until it is seen again.
mixin Fresh<T extends StatefulWidget> on State<T> {
  Session get session;
  StreamSubscription<Object?>? _freshSub;
  Timer? _freshSoon;
  bool _seen = true, _missed = false;
  Future<void> load();
  bool wants(String? chat) => true;
  void startFresh() {
    _freshSub = session.live?.events.listen((e) {
      if (!wants(e.chat)) return;
      _freshSoon ??= Timer(const Duration(milliseconds: 300), () {
        _freshSoon = null;
        if (!mounted) return;
        _seen ? load() : _missed = true;
      });
    });
    load();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final before = _seen;
    _seen = TickerMode.of(context);
    // Something may also have changed on the page above this one, so coming back always takes a fresh look.
    if (_seen && (!before || _missed)) {
      _missed = false;
      load();
    }
  }

  void stopFresh() {
    _freshSub?.cancel();
    _freshSoon?.cancel();
  }
}
