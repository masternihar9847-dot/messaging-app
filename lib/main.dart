import 'package:flutter/material.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:google_fonts/google_fonts.dart';
import 'injection_container.dart' as di;
import 'features/auth/login_screen.dart';
import 'features/auth/signup_screen.dart';
import 'features/chat/chat_list_screen.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // 1. Firebase
  await Firebase.initializeApp();

  // 2. Security + Monitoring + Notifications
  await di.initDependencies();

  runApp(const SecureMessagingApp());
}

class SecureMessagingApp extends StatelessWidget {
  const SecureMessagingApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Secure Messaging',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        brightness: Brightness.dark,
        scaffoldBackgroundColor: const Color(0xFF17212B),
        colorScheme: const ColorScheme.dark(
          primary: Color(0xFF24A1DE),
          secondary: Color(0xFF2B5278),
          surface: Color(0xFF1E2C3A),
        ),
        appBarTheme: const AppBarTheme(
          backgroundColor: Color(0xFF17212B),
          surfaceTintColor: Colors.transparent,
          foregroundColor: Colors.white,
          elevation: 0,
        ),
        iconTheme: const IconThemeData(color: Colors.white),
        textTheme: GoogleFonts.interTextTheme(ThemeData.dark().textTheme),
        useMaterial3: true,
      ),
      // ─── Named Routes ───────────────────────────────────────────────────────
      routes: {
        '/login': (_) => const LoginScreen(),
        '/signup': (_) => const SignUpScreen(),
        '/chats': (_) => const ChatListScreen(),
      },

      // ─── Auth Gate ──────────────────────────────────────────────────────────
      home: StreamBuilder<User?>(
        stream: FirebaseAuth.instance.authStateChanges(),
        builder: (context, snapshot) {
          if (snapshot.connectionState == ConnectionState.waiting) {
            return const Scaffold(
              body: Center(child: CircularProgressIndicator(color: Color(0xFF24A1DE))),
            );
          }
          if (snapshot.hasData) return const ChatListScreen();
          return const LoginScreen();
        },
      ),
    );
  }
}
