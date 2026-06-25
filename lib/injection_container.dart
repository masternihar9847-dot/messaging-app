import 'package:get_it/get_it.dart';
import 'core/encryption_service.dart';
import 'core/session_manager.dart';
import 'core/security_hardening_service.dart';
import 'core/monitoring_service.dart';
import 'services/auth_service.dart';
import 'services/local_database_service.dart';
import 'services/optimized_messaging_repository.dart';
import 'services/onboarding_search_service.dart';
import 'services/push_notification_service.dart';

final sl = GetIt.instance;

Future<void> initDependencies() async {
  // ── Core ──────────────────────────────────────────────────────────────────
  sl.registerLazySingleton<EncryptionService>(() => EncryptionService());
  sl.registerLazySingleton<DoubleRatchetManager>(() => DoubleRatchetManager());
  sl.registerLazySingleton<SecurityHardeningService>(() => SecurityHardeningService());
  sl.registerLazySingleton<MonitoringService>(() => MonitoringService());

  // ── Infrastructure ────────────────────────────────────────────────────────
  sl.registerLazySingleton<LocalDatabaseService>(() => LocalDatabaseService());

  // ── Services ──────────────────────────────────────────────────────────────
  sl.registerLazySingleton<AuthService>(() => AuthService());
  sl.registerLazySingleton<OnboardingService>(() => OnboardingService());
  sl.registerLazySingleton<SearchService>(() => SearchService());
  sl.registerLazySingleton<PushNotificationService>(() => PushNotificationService());
  sl.registerLazySingleton<OptimizedMessagingRepository>(() =>
      OptimizedMessagingRepository(sl<EncryptionService>(), sl<LocalDatabaseService>()));

  // ── Boot Sequence ─────────────────────────────────────────────────────────
  await sl<SecurityHardeningService>().initialize();   // Must be first
  await sl<MonitoringService>().initialize();           // Setup crash handler
  await sl<PushNotificationService>().initialize();     // Register FCM token
}
