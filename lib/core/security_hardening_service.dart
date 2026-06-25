import 'package:firebase_app_check/firebase_app_check.dart';
import 'package:flutter_jailbreak_detection/flutter_jailbreak_detection.dart';

class SecurityHardeningService {
  Future<void> initialize() async {
    bool isCompromised = await FlutterJailbreakDetection.jailbroken;
    if (isCompromised) throw Exception('Security Breach: Compromised Device');

    await FirebaseAppCheck.instance.activate(
      androidProvider: AndroidProvider.playIntegrity,
      appleProvider: AppleProvider.appAttest,
    );
  }
}
