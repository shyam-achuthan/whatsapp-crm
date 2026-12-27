import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:http/http.dart' as http;
import 'package:http_parser/http_parser.dart';
import 'models.dart';

/// Something the person can read. offline: the server wasn't reached, so trying again may help.
class ApiError implements Exception {
  ApiError(this.message, {this.status = 0});
  final String message;
  final int status;
  bool get offline => status == 0;
  @override
  String toString() => message;
}

class Upload {
  Upload(this.bytes, this.name, this.mime);
  final List<int> bytes;
  final String name, mime;
  bool get isImage => mime.startsWith('image/');
}

/// Talks to one server on behalf of one person.
class Api {
  Api(this.server, {this.token, http.Client? client}) : _http = client ?? http.Client();
  final String server;
  String? token;
  final http.Client _http;

  /// Called when the server no longer accepts the sign-in.
  void Function()? onSignedOut;

  Uri uri(String path, [Map<String, String>? q]) => Uri.parse('$server$path').replace(queryParameters: q == null || q.isEmpty ? null : q);
  Map<String, String> get headers => {if (token != null) 'authorization': 'Bearer $token'};

  Future<Json> _read(Future<http.StreamedResponse> Function() go, Duration limit) async {
    final http.Response r;
    try {
      r = await http.Response.fromStream(await go().timeout(limit)).timeout(limit);
    } on TimeoutException {
      throw ApiError('The server is taking too long. Check your connection and try again.');
    } on SocketException {
      throw ApiError("You're offline, or the server can't be reached.");
    } on http.ClientException {
      throw ApiError("You're offline, or the server can't be reached.");
    } on HandshakeException {
      throw ApiError("The server's certificate isn't valid, so nothing was sent.");
    }
    dynamic j;
    try {
      j = jsonDecode(utf8.decode(r.bodyBytes));
    } catch (_) {
      j = null;
    }
    if (r.statusCode == 200 && j is Map) return Map<String, dynamic>.from(j);
    if (r.statusCode == 401 && token != null) onSignedOut?.call();
    // A page instead of an answer means this isn't the CRM, or it is being restarted.
    throw ApiError(j is Map && j['error'] is String ? j['error'] as String : r.statusCode >= 500 ? 'The server is having trouble. Try again in a minute.' : 'This address did not answer like the CRM. Check it with your admin.', status: r.statusCode);
  }

  Future<Json> get(String path, [Map<String, String>? q]) => _read(() => _http.send(http.Request('GET', uri(path, q))..headers.addAll(headers)), const Duration(seconds: 20));
  Future<Json> post(String path, [Json body = const {}]) => _send('POST', path, body);
  Future<Json> delete(String path) => _send('DELETE', path, const {});
  Future<Json> _send(String method, String path, Json body) => _read(() => _http.send(http.Request(method, uri(path))
    ..headers.addAll({...headers, 'content-type': 'application/json'})
    ..body = jsonEncode(body)), const Duration(seconds: 30));

  /// A reply, with a file if there is one.
  Future<Json> reply(String chat, Map<String, String> fields, [Upload? file]) => _read(() {
        final r = http.MultipartRequest('POST', uri('/api/app/chats/$chat/reply'))
          ..headers.addAll(headers)
          ..fields.addAll(fields);
        if (file != null) r.files.add(http.MultipartFile.fromBytes('file', file.bytes, filename: file.name, contentType: MediaType.parse(file.mime)));
        return _http.send(r);
      }, Duration(seconds: file == null ? 30 : 180));

  Future<List<int>> bytes(String path) async {
    try {
      final r = await _http.get(uri(path), headers: headers).timeout(const Duration(seconds: 120));
      if (r.statusCode == 200) return r.bodyBytes;
      throw ApiError("That file couldn't be opened.", status: r.statusCode);
    } on ApiError {
      rethrow;
    } catch (_) {
      throw ApiError("That file couldn't be downloaded. Check your connection and try again.");
    }
  }

  Future<http.StreamedResponse> stream(String path) => _http.send(http.Request('GET', uri(path))..headers.addAll({...headers, 'accept': 'text/event-stream', 'cache-control': 'no-cache'}));
  void close() => _http.close();
}

const _types = {'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp', 'gif': 'image/gif', 'mp4': 'video/mp4', '3gp': 'video/3gpp', 'pdf': 'application/pdf', 'm4a': 'audio/mp4', 'mp3': 'audio/mpeg', 'aac': 'audio/aac', 'ogg': 'audio/ogg', 'amr': 'audio/amr', 'txt': 'text/plain', 'csv': 'text/csv', 'doc': 'application/msword', 'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'xls': 'application/vnd.ms-excel', 'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'ppt': 'application/vnd.ms-powerpoint', 'pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'zip': 'application/zip'};
String mimeFor(String name) => _types[name.split('.').last.toLowerCase()] ?? 'application/octet-stream';

/// The address of a server as people type it: "crm.acme.com" becomes https://crm.acme.com. Null when it can't be one.
String? cleanServer(String raw) {
  var s = raw.trim().replaceAll(RegExp(r'/+$'), '');
  if (s.isEmpty) return null;
  final local = RegExp(r'^(localhost|10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)').hasMatch(s);
  if (!s.contains('://')) s = '${local ? 'http' : 'https'}://$s';
  final u = Uri.tryParse(s);
  if (u == null || !['http', 'https'].contains(u.scheme) || u.host.isEmpty || !(u.host.contains('.') || u.host == 'localhost')) return null;
  return '${u.scheme}://${u.host}${u.hasPort ? ':${u.port}' : ''}';
}
