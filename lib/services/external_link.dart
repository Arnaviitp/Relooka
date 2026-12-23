import 'external_link_stub.dart'
    if (dart.library.js_interop) 'external_link_web.dart' as impl;

void openExternalUrl(String url) => impl.openExternalUrlImpl(url);
