// Turns one brand file into everything a build needs: names, IDs, colours, icons and Firebase settings for the app, Android and iPhone.
// Used by app.sh. Everything it writes is ignored by Git, except with --default, which refreshes the icons kept in the repo.
import 'dart:convert';
import 'dart:io';
import 'dart:math' show pow;
import 'package:image/image.dart';

Never stop(String why) {
  stderr.writeln('Brand file: $why');
  exit(1);
}

const colorNames = ['accent', 'background', 'surface', 'soft', 'line', 'text', 'muted', 'note', 'good', 'bad'];
final hex = RegExp(r'^#[0-9a-fA-F]{6}$');

/// Fills gaps from the default brand, so a brand file only has to name what is different.
Map<String, dynamic> merge(Map<String, dynamic> base, Map<String, dynamic> over) => {
      for (final k in {...base.keys, ...over.keys})
        k: base[k] is Map && over[k] is Map ? merge(Map.from(base[k]), Map.from(over[k])) : over.containsKey(k) ? over[k] : base[k],
    };

/// Checks a brand and returns the values the app is built with.
Map<String, String> settings(Map<String, dynamic> b) {
  final name = '${b['name']}'.trim();
  if (name.isEmpty || name.length > 30 || name.contains(RegExp(r'[<>&"\\\n$/]'))) stop('"name" needs 1 to 30 characters, without < > & " \\ / or \$.');
  for (final k in ['android_id', 'ios_id']) {
    final ok = k == 'android_id' ? RegExp(r'^[a-zA-Z]\w*(\.[a-zA-Z]\w*)+$') : RegExp(r'^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$');
    if (!ok.hasMatch('${b[k]}')) stop('"$k" should look like com.yourcompany.crm.');
  }
  final server = '${b['server']}'.trim().replaceAll(RegExp(r'/+$'), ''), u = Uri.tryParse(server);
  if (server.isNotEmpty && (u == null || !['http', 'https'].contains(u.scheme) || u.host.isEmpty || u.path.isNotEmpty)) stop('"server" should look like https://crm.yourcompany.com, or stay empty to let people type it.');
  final f = Map<String, dynamic>.from(b['firebase'] ?? {});
  final out = {
    'APP_NAME': name,
    'SERVER_URL': server,
    'FOLLOW_BRAND_COLOR': '${b['follow_brand_color'] == true}',
    for (final k in ['project_id', 'sender_id', 'android_app_id', 'android_api_key', 'ios_app_id', 'ios_api_key']) 'FIREBASE_${k.toUpperCase()}': '${f[k] ?? ''}'.trim(),
    'IOS_BUNDLE_ID': '${b['ios_id']}',
  };
  for (final (key, prefix) in [('colors', 'COLOR'), ('dark_colors', 'DARK')]) {
    final c = Map<String, dynamic>.from(b[key] ?? {});
    for (final n in c.keys) {
      if (!colorNames.contains(n)) stop('"$key" has no colour called "$n". Use ${colorNames.join(', ')}.');
    }
    for (final n in colorNames) {
      if (!hex.hasMatch('${c[n]}')) stop('"$n" in "$key" should look like #D9480F.');
      out['${prefix}_${n.toUpperCase()}'] = '${c[n]}'.substring(1).toUpperCase();
    }
    // Text that can't be read is a mistake, not a taste.
    for (final (a, z, min) in [('text', 'background', 7.0), ('text', 'surface', 7.0), ('text', 'note', 4.5), ('muted', 'background', 4.5), ('muted', 'surface', 4.5), ('bad', 'surface', 4.5), ('good', 'surface', 4.5)]) {
      final r = contrast('${c[a]}', '${c[z]}');
      if (r < min) stop('"$a" on "$z" in "$key" is too hard to read (${r.toStringAsFixed(1)}, needs $min).');
    }
  }
  return out;
}

double light(String h) {
  double part(int i) {
    final v = int.parse(h.substring(i, i + 2), radix: 16) / 255;
    return v <= 0.03928 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4).toDouble();
  }

  return 0.2126 * part(1) + 0.7152 * part(3) + 0.0722 * part(5);
}

double contrast(String a, String b) {
  final x = light(a), y = light(b);
  return ((x > y ? x : y) + 0.05) / ((x > y ? y : x) + 0.05);
}

ColorRgba8 rgb(String h) => ColorRgba8(int.parse(h.substring(1, 3), radix: 16), int.parse(h.substring(3, 5), radix: 16), int.parse(h.substring(5, 7), radix: 16), 255);

/// A speech bubble in white on the accent colour, for a brand without an icon of its own.
Image drawBubble(String accent, {required bool full}) {
  const s = 1024;
  final img = Image(width: s, height: s, numChannels: 4), bg = rgb(accent), white = ColorRgba8(255, 255, 255, 255);
  if (full) fill(img, color: bg);
  final k = full ? 1.0 : 0.72;
  int at(num v) => (s / 2 + (v - s / 2) * k).round();
  fillRect(img, x1: at(232), y1: at(272), x2: at(792), y2: at(672), color: white, radius: 130 * k);
  fillPolygon(img, vertices: [Point(at(330), at(640)), Point(at(330), at(800)), Point(at(500), at(660))], color: white);
  for (final x in [372, 512, 652]) {
    fillCircle(img, x: at(x), y: at(472), radius: (44 * k).round(), color: bg, antialias: true);
  }
  return img;
}

void save(String path, Image img) {
  File(path)
    ..createSync(recursive: true)
    ..writeAsBytesSync(encodePng(img));
}

Image size(Image i, int n) => copyResize(i, width: n, height: n, interpolation: Interpolation.average);

void main(List<String> args) {
  if (args.isEmpty) stop('Usage: dart run tool/brand.dart brands/default');
  final dir = args.first.replaceAll(RegExp(r'/(brand\.json)?$'), ''), file = File('$dir/brand.json');
  if (!file.existsSync()) stop('$dir/brand.json does not exist.');
  Map<String, dynamic> read(File f) {
    try {
      return Map<String, dynamic>.from(jsonDecode(f.readAsStringSync()));
    } catch (e) {
      stop('${f.path} is not valid JSON. $e');
    }
  }

  final b = merge(read(File('brands/default/brand.json')), read(file)), s = settings(b), accent = '${b['colors']['accent']}';
  final out = Directory('.brand');
  if (out.existsSync()) out.deleteSync(recursive: true);
  out.createSync();
  File('.brand/defines.json').writeAsStringSync(const JsonEncoder.withIndent('  ').convert(s));
  // A server without https is only for trying things out on your own network.
  final plain = s['SERVER_URL']!.startsWith('http://');
  if (plain) stderr.writeln('Note: ${s['SERVER_URL']} has no https, so what is sent can be read on the way. Use it only for testing.');
  String prop(String v) => v.replaceAll('\\', '\\\\').replaceAll(RegExp(r'[^\x20-\x7e]'), '?');
  String esc(String v) => v.runes.map((r) => r > 126 ? '\\u${r.toRadixString(16).padLeft(4, '0')}' : String.fromCharCode(r)).join();
  File('.brand/android.properties').writeAsStringSync({
    'name': esc(s['APP_NAME']!),
    'id': '${b['android_id']}',
    'accent': accent,
    'cleartext': '$plain',
    'projectId': s['FIREBASE_PROJECT_ID']!,
    'senderId': s['FIREBASE_SENDER_ID']!,
    'appId': s['FIREBASE_ANDROID_APP_ID']!,
    'apiKey': s['FIREBASE_ANDROID_API_KEY']!,
  }.entries.map((e) => '${e.key}=${e.key == 'name' ? e.value : prop(e.value)}\n').join());
  final push = s['FIREBASE_IOS_APP_ID']!.isNotEmpty;
  File('ios/Flutter/Brand.xcconfig').writeAsStringSync('// Written by tool/brand.dart. Change the brand file instead.\nAPP_DISPLAY_NAME=${s['APP_NAME']}\nAPP_BUNDLE_ID=${b['ios_id']}\nAPP_ICON=BrandIcon\n${push ? 'CODE_SIGN_ENTITLEMENTS=Runner/Push.entitlements\n' : ''}');

  // Icons: a square picture of at least 512 pixels, or the drawn one.
  Image icon, front;
  final own = '${b['icon']}'.trim();
  if (own.isEmpty) {
    icon = drawBubble(accent, full: true);
    front = drawBubble(accent, full: false);
  } else {
    final raw = File('$dir/$own');
    final img = raw.existsSync() ? decodeImage(raw.readAsBytesSync()) : null;
    if (img == null) stop('The icon $dir/$own does not exist or is not a picture.');
    if (img.width != img.height || img.width < 512) stop('The icon should be square and at least 512 by 512 pixels.');
    // The App Store refuses see-through icons, so the accent colour goes behind.
    icon = compositeImage(fill(Image(width: 1024, height: 1024, numChannels: 4), color: rgb(accent)), size(img.convert(numChannels: 4), 1024));
    front = compositeImage(Image(width: 1024, height: 1024, numChannels: 4), size(img.convert(numChannels: 4), 680), dstX: 172, dstY: 172);
  }
  for (final base in ['.brand/res', if (args.contains('--default')) 'android/app/src/main/res']) {
    for (final (d, n) in [('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)]) {
      save('$base/mipmap-$d/ic_launcher.png', size(icon, n));
      save('$base/mipmap-$d/ic_front.png', size(front, n * 9 ~/ 4));
    }
  }
  final flat = icon.convert(numChannels: 3);
  for (final set in ['BrandIcon', if (args.contains('--default')) 'AppIcon']) {
    final at = 'ios/Runner/Assets.xcassets/$set.appiconset', d = Directory(at);
    if (d.existsSync()) d.deleteSync(recursive: true);
    save('$at/icon.png', flat);
    File('$at/Contents.json').writeAsStringSync('{"images":[{"filename":"icon.png","idiom":"universal","platform":"ios","size":"1024x1024"}],"info":{"author":"xcode","version":1}}\n');
  }
  stdout.writeln('Brand: ${s['APP_NAME']} (${b['android_id']}), server ${s['SERVER_URL']!.isEmpty ? 'asked at sign-in' : s['SERVER_URL']}, alerts while closed ${s['FIREBASE_PROJECT_ID']!.isEmpty ? 'off' : 'on'}');
}
