import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import 'package:relooka/services/token_storage.dart';

class ApiException implements Exception {
  final String message;
  final int statusCode;
  final String? code;

  const ApiException(this.message, {this.statusCode = 500, this.code});

  @override
  String toString() => message;
}

/// HTTP client talking to the ReLooka Express backend (/api/v1).
class ApiClient {
  static const _accessKey = 'relooka_access_token';
  static const _refreshKey = 'relooka_refresh_token';

  String? _accessToken;
  String? _refreshToken;
  final http.Client _http = http.Client();

  ApiClient() {
    _accessToken = TokenStorage.read(_accessKey);
    _refreshToken = TokenStorage.read(_refreshKey);
  }

  String? get accessToken => _accessToken;
  bool get hasTokens => _accessToken != null && _accessToken!.isNotEmpty;

  /// Resolves the backend origin automatically for Flutter Web (both Express
  /// unified server and `flutter run -d web-server` on port 5173) and native.
  static String get baseOrigin {
    const configured = String.fromEnvironment('API_BASE_URL');
    if (configured.isNotEmpty) {
      return configured.replaceAll(RegExp(r'/+$'), '');
    }
    if (kIsWeb) {
      final uri = Uri.base;
      if (uri.scheme == 'http' || uri.scheme == 'https') {
        // When running Flutter dev server on 5173, target Express backend on 5000
        if (uri.port == 5173 || uri.port == 5174 || uri.port == 3000) {
          return '${uri.scheme}://${uri.host}:5000';
        }
        return uri.origin;
      }
    }
    return 'http://127.0.0.1:5000';
  }

  String get apiBase => '$baseOrigin/api/v1';

  /// Converts a relative `/uploads/...` path from backend into a full URL.
  String resolveMediaUrl(String url) {
    if (url.startsWith('http://') ||
        url.startsWith('https://') ||
        url.startsWith('data:')) {
      return url;
    }
    if (url.startsWith('/')) {
      return '$baseOrigin$url';
    }
    return url;
  }

  void setTokens({required String accessToken, String? refreshToken}) {
    _accessToken = accessToken;
    TokenStorage.write(_accessKey, accessToken);
    if (refreshToken != null) {
      _refreshToken = refreshToken;
      TokenStorage.write(_refreshKey, refreshToken);
    }
  }

  void clearTokens() {
    _accessToken = null;
    _refreshToken = null;
    TokenStorage.remove(_accessKey);
    TokenStorage.remove(_refreshKey);
  }

  Map<String, String> _headers({bool json = true}) {
    final h = <String, String>{'Accept': 'application/json'};
    if (json) h['Content-Type'] = 'application/json';
    if (_accessToken != null && _accessToken!.isNotEmpty) {
      h['Authorization'] = 'Bearer $_accessToken';
    }
    return h;
  }

  Future<Map<String, dynamic>> get(String path) =>
      _request('GET', path);

  Future<Map<String, dynamic>> post(String path, [Map<String, dynamic>? body]) =>
      _request('POST', path, body: body);

  Future<Map<String, dynamic>> put(String path, [Map<String, dynamic>? body]) =>
      _request('PUT', path, body: body);

  Future<Map<String, dynamic>> patch(String path, [Map<String, dynamic>? body]) =>
      _request('PATCH', path, body: body);

  Future<Map<String, dynamic>> delete(String path) =>
      _request('DELETE', path);

  Future<Map<String, dynamic>> _request(
    String method,
    String path, {
    Map<String, dynamic>? body,
    bool retried = false,
  }) async {
    final uri = Uri.parse('$apiBase$path');
    final headers = _headers();
    final encoded = body != null ? jsonEncode(body) : null;

    http.Response res;
    switch (method) {
      case 'GET':
        res = await _http.get(uri, headers: headers);
        break;
      case 'POST':
        res = await _http.post(uri, headers: headers, body: encoded);
        break;
      case 'PUT':
        res = await _http.put(uri, headers: headers, body: encoded);
        break;
      case 'PATCH':
        res = await _http.patch(uri, headers: headers, body: encoded);
        break;
      case 'DELETE':
        res = await _http.delete(uri, headers: headers);
        break;
      default:
        throw ApiException('Unsupported HTTP method $method');
    }

    if (res.statusCode == 401 && !retried && _refreshToken != null) {
      final refreshed = await _tryRefresh();
      if (refreshed) {
        return _request(method, path, body: body, retried: true);
      }
    }

    Map<String, dynamic> decoded = {};
    try {
      final parsed = jsonDecode(res.body);
      if (parsed is Map<String, dynamic>) decoded = parsed;
    } catch (_) {}

    if (res.statusCode < 200 || res.statusCode >= 300) {
      final errObj = decoded['error'];
      final msg = (errObj is Map ? errObj['message'] : null) ??
          decoded['message'] ??
          'Request failed (${res.statusCode})';
      final code = errObj is Map ? errObj['code']?.toString() : null;
      throw ApiException(msg.toString(), statusCode: res.statusCode, code: code);
    }

    return decoded;
  }

  Future<Map<String, dynamic>> uploadMultipart(
    String path, {
    required List<http.MultipartFile> files,
    Map<String, String> fields = const {},
  }) async {
    final uri = Uri.parse('$apiBase$path');
    final req = http.MultipartRequest('POST', uri);
    if (_accessToken != null && _accessToken!.isNotEmpty) {
      req.headers['Authorization'] = 'Bearer $_accessToken';
    }
    req.fields.addAll(fields);
    req.files.addAll(files);

    final streamed = await req.send();
    final res = await http.Response.fromStream(streamed);
    Map<String, dynamic> decoded = {};
    try {
      final parsed = jsonDecode(res.body);
      if (parsed is Map<String, dynamic>) decoded = parsed;
    } catch (_) {}

    if (res.statusCode < 200 || res.statusCode >= 300) {
      final errObj = decoded['error'];
      final msg = (errObj is Map ? errObj['message'] : null) ??
          decoded['message'] ??
          'Upload failed (${res.statusCode})';
      throw ApiException(msg.toString(), statusCode: res.statusCode);
    }
    return decoded;
  }

  Future<bool> _tryRefresh() async {
    if (_refreshToken == null) return false;
    try {
      final res = await _http.post(
        Uri.parse('$apiBase/auth/refresh-token'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'refreshToken': _refreshToken}),
      );
      if (res.statusCode == 200) {
        final json = jsonDecode(res.body) as Map<String, dynamic>;
        final data = json['data'] as Map<String, dynamic>?;
        if (data != null && data['accessToken'] != null) {
          setTokens(
            accessToken: data['accessToken'].toString(),
            refreshToken: data['refreshToken']?.toString(),
          );
          return true;
        }
      }
    } catch (_) {}
    clearTokens();
    return false;
  }
}
