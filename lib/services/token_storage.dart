import 'token_storage_stub.dart'
    if (dart.library.js_interop) 'token_storage_web.dart' as impl;

class TokenStorage {
  static String? read(String key) => impl.readStorageItem(key);
  static void write(String key, String value) => impl.writeStorageItem(key, value);
  static void remove(String key) => impl.removeStorageItem(key);
}
