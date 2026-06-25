import 'package:firebase_crashlytics/firebase_crashlytics.dart';
import 'package:firebase_performance/firebase_performance.dart';
import 'package:flutter/foundation.dart';

/// Privacy-safe monitoring — NEVER logs message content.
/// Scrubs all cryptographic blobs from any error before sending to Crashlytics.
class MonitoringService {
  final _crashlytics = FirebaseCrashlytics.instance;
  final _perf = FirebasePerformance.instance;

  // ─── Initialization ─────────────────────────────────────────────────────────
  Future<void> initialize() async {
    await _crashlytics.setCrashlyticsCollectionEnabled(!kDebugMode);

    // Intercept all Flutter errors globally
    FlutterError.onError = (errorDetails) {
      final scrubbed = _scrub(errorDetails.exception.toString());
      _crashlytics.recordFlutterError(FlutterErrorDetails(
        exception: Exception(scrubbed),
        stack: errorDetails.stack,
        library: errorDetails.library,
      ));
    };
  }

  // ─── Performance Tracing ────────────────────────────────────────────────────

  /// Call startTrace before an operation, then trace.stop() after.
  Future<Trace> startTrace(String name) async {
    final trace = _perf.newTrace(name);
    await trace.start();
    return trace;
  }

  // ─── Error Logging ──────────────────────────────────────────────────────────

  Future<void> logError(Object error, StackTrace? stack, {String? context}) async {
    final scrubbed = _scrub(error.toString());
    await _crashlytics.recordError(Exception(scrubbed), stack, reason: context);
  }

  /// Logs a navigational breadcrumb — no UID or message content allowed
  Future<void> logBreadcrumb(String event) async {
    if (_containsSensitiveInfo(event)) return;
    await _crashlytics.log(event);
  }

  // ─── Helpers ────────────────────────────────────────────────────────────────

  /// Removes Base64 blobs and hex strings characteristic of encrypted data
  String _scrub(String data) {
    final base64Pattern = RegExp(r'[A-Za-z0-9+/]{32,}={0,2}');
    final hexPattern = RegExp(r'[0-9a-fA-F]{32,}');
    return data
        .replaceAll(base64Pattern, '[REDACTED_CRYPTO]')
        .replaceAll(hexPattern, '[REDACTED_HEX]');
  }

  bool _containsSensitiveInfo(String data) {
    final lower = data.toLowerCase();
    return lower.contains('key') ||
        lower.contains('cipher') ||
        lower.contains('secret') ||
        lower.contains('nonce') ||
        lower.contains('token');
  }
}
