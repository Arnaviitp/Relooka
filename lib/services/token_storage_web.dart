import 'package:web/web.dart' as web;

String? readStorageItem(String key) {
  try {
    return web.window.localStorage.getItem(key);
  } catch (_) {
    return null;
  }
}

void writeStorageItem(String key, String value) {
  try {
    web.window.localStorage.setItem(key, value);
  } catch (_) {}
}

void removeStorageItem(String key) {
  try {
    web.window.localStorage.removeItem(key);
  } catch (_) {}
}
