import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../api.dart';
import '../config.dart';
import '../session.dart';
import '../theme.dart';
import '../widgets/common.dart';

class SignIn extends StatefulWidget {
  const SignIn({super.key, required this.session});
  final Session session;
  @override
  State<SignIn> createState() => _SignInState();
}

class _SignInState extends State<SignIn> {
  late final _server = TextEditingController(text: widget.session.lastServer ?? '');
  final _email = TextEditingController(), _password = TextEditingController(), _code = TextEditingController();
  bool _busy = false, _show = false;
  String? _error, _step, _at;

  @override
  void dispose() {
    for (final c in [_server, _email, _password, _code]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _go() async {
    if (_busy) return;
    final at = Config.server.isNotEmpty ? Config.server : cleanServer(_server.text);
    String? wrong;
    if (at == null) wrong = 'Enter the address of your CRM, such as crm.yourcompany.com.';
    if (at != null && _step == null && (_email.text.trim().isEmpty || _password.text.isEmpty)) wrong = 'Enter your email and password.';
    if (at != null && _step != null && _code.text.trim().isEmpty) wrong = 'Enter the code from your authenticator app.';
    setState(() {
      _error = wrong;
      _busy = wrong == null;
    });
    if (wrong != null) return;
    try {
      if (_step == null) {
        final step = await widget.session.signIn(at!, _email.text.trim(), _password.text);
        TextInput.finishAutofillContext();
        if (step != null && mounted) {
          setState(() {
            _step = step;
            _at = at;
          });
        }
      } else {
        await widget.session.signInCode(_at!, _step!, _code.text.trim());
      }
    } on ApiError catch (e) {
      if (mounted) {
        setState(() {
          _error = e.message;
          if (e.status == 401) _step = null;
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme, look = context.look, notice = widget.session.notice;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: AutofillGroup(
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Text(Config.name, style: TextStyle(color: look.muted, fontWeight: FontWeight.w600, fontSize: 15)),
                  const SizedBox(height: 4),
                  Semantics(header: true, child: Text(_step == null ? 'Sign in' : 'Enter your code', style: t.headlineSmall)),
                  const SizedBox(height: 22),
                  if (notice != null && _error == null && _step == null) _Note(notice),
                  if (_step == null) ...[
                    if (Config.server.isEmpty) Labeled('CRM address', TextField(key: const Key('server'), controller: _server, keyboardType: TextInputType.url, autocorrect: false, textInputAction: TextInputAction.next, decoration: const InputDecoration(hintText: 'crm.yourcompany.com'))),
                    Labeled('Email', TextField(key: const Key('email'), controller: _email, keyboardType: TextInputType.emailAddress, autocorrect: false, autofillHints: const [AutofillHints.username], textInputAction: TextInputAction.next)),
                    Labeled('Password', TextField(key: const Key('password'), controller: _password, obscureText: !_show, autocorrect: false, enableSuggestions: false, autofillHints: const [AutofillHints.password], textInputAction: TextInputAction.go, onSubmitted: (_) => _go(), decoration: InputDecoration(suffixIcon: IconButton(tooltip: _show ? 'Hide password' : 'Show password', icon: Icon(_show ? Icons.visibility_off_outlined : Icons.visibility_outlined), onPressed: () => setState(() => _show = !_show))))),
                  ] else
                    Labeled('6-digit code, or a spare code', TextField(key: const Key('code'), controller: _code, autofocus: true, autocorrect: false, autofillHints: const [AutofillHints.oneTimeCode], textInputAction: TextInputAction.go, onSubmitted: (_) => _go())),
                  if (_error != null) Semantics(liveRegion: true, child: _Note(_error!, bad: true)),
                  FilledButton(key: const Key('sign-in'), onPressed: _busy ? null : _go, child: Text(_busy ? 'Signing in…' : _step == null ? 'Sign in' : 'Continue')),
                  if (_step != null)
                    TextButton(onPressed: () => setState(() => _step = _error = null), child: const Text('Back'))
                  else
                    Padding(padding: const EdgeInsets.only(top: 18), child: Text('Forgot your password? Ask your admin for a link to choose a new one.', style: t.bodySmall)),
                ]),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Note extends StatelessWidget {
  const _Note(this.text, {this.bad = false});
  final String text;
  final bool bad;
  @override
  Widget build(BuildContext context) {
    final look = context.look;
    return Container(margin: const EdgeInsets.only(bottom: 16), padding: const EdgeInsets.all(12), decoration: BoxDecoration(color: bad ? look.surface : look.note, borderRadius: BorderRadius.circular(10), border: Border.all(color: bad ? look.bad : look.line)), child: Text(text, style: TextStyle(color: bad ? look.bad : look.text, fontWeight: bad ? FontWeight.w600 : null)));
  }
}
