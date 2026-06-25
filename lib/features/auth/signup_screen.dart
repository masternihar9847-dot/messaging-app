import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:firebase_auth/firebase_auth.dart';
import '../../../services/onboarding_search_service.dart';

class SignUpScreen extends StatefulWidget {
  const SignUpScreen({super.key});

  @override
  State<SignUpScreen> createState() => _SignUpScreenState();
}

class _SignUpScreenState extends State<SignUpScreen> {
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _usernameCtrl = TextEditingController();
  final _onboarding = OnboardingService();

  bool _loading = false;
  bool _usernameAvailable = false;
  bool _checkingUsername = false;
  String? _usernameError;

  @override
  void dispose() {
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    _usernameCtrl.dispose();
    super.dispose();
  }

  Future<void> _checkUsername(String value) async {
    final error = _onboarding.validateUsernameLocally(value);
    if (error != null) {
      setState(() { _usernameError = error; _usernameAvailable = false; });
      return;
    }
    setState(() { _checkingUsername = true; _usernameError = null; });
    final available = await _onboarding.checkAvailability(value);
    setState(() {
      _checkingUsername = false;
      _usernameAvailable = available;
      _usernameError = available ? null : 'Username is already taken';
    });
  }

  Future<void> _signUp() async {
    if (!_usernameAvailable) return;
    setState(() => _loading = true);
    try {
      await FirebaseAuth.instance.createUserWithEmailAndPassword(
        email: _emailCtrl.text.trim(),
        password: _passwordCtrl.text.trim(),
      );
      await _onboarding.claimUsername(_usernameCtrl.text.trim());
      if (mounted) Navigator.of(context).pushReplacementNamed('/chats');
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(28),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const SizedBox(height: 40),
              const Icon(Icons.lock_person_rounded, size: 56, color: Color(0xFF24A1DE)),
              const SizedBox(height: 24),
              Text('Create Account',
                  style: GoogleFonts.outfit(fontSize: 32, fontWeight: FontWeight.bold)),
              Text('Encrypted by default. Always.',
                  style: GoogleFonts.inter(color: Colors.grey[500])),
              const SizedBox(height: 40),

              // Email
              _buildLabel('Email'),
              const SizedBox(height: 8),
              _buildField(_emailCtrl, 'you@example.com', TextInputType.emailAddress),
              const SizedBox(height: 20),

              // Password
              _buildLabel('Password'),
              const SizedBox(height: 8),
              _buildField(_passwordCtrl, '••••••••', TextInputType.text, obscure: true),
              const SizedBox(height: 20),

              // Username
              _buildLabel('Username'),
              const SizedBox(height: 8),
              _buildUsernameField(),
              const SizedBox(height: 8),
              if (_usernameError != null)
                Text(_usernameError!, style: const TextStyle(color: Colors.redAccent, fontSize: 13)),
              if (_usernameAvailable && _usernameCtrl.text.isNotEmpty)
                const Text('✓  Username available', style: TextStyle(color: Colors.greenAccent, fontSize: 13)),

              const SizedBox(height: 40),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  onPressed: _loading ? null : _signUp,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF24A1DE),
                    padding: const EdgeInsets.symmetric(vertical: 16),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                  child: _loading
                      ? const SizedBox(height: 20, width: 20,
                          child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                      : Text('Create Account',
                          style: GoogleFonts.inter(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 16)),
                ),
              ),
              const SizedBox(height: 20),
              Center(
                child: TextButton(
                  onPressed: () => Navigator.of(context).pop(),
                  child: const Text('Already have an account? Login',
                      style: TextStyle(color: Color(0xFF24A1DE))),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildLabel(String text) =>
      Text(text, style: GoogleFonts.inter(fontWeight: FontWeight.w600, color: Colors.grey[400]));

  Widget _buildField(TextEditingController ctrl, String hint, TextInputType type, {bool obscure = false}) {
    return TextField(
      controller: ctrl,
      obscureText: obscure,
      keyboardType: type,
      style: GoogleFonts.inter(),
      decoration: InputDecoration(
        hintText: hint,
        hintStyle: TextStyle(color: Colors.grey[600]),
        filled: true,
        fillColor: const Color(0xFF1E2C3A),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
        contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
      ),
    );
  }

  Widget _buildUsernameField() {
    return TextField(
      controller: _usernameCtrl,
      style: GoogleFonts.inter(),
      onChanged: (v) {
        if (v.length >= 3) _checkUsername(v);
      },
      decoration: InputDecoration(
        hintText: 'choose_username',
        hintStyle: TextStyle(color: Colors.grey[600]),
        prefixText: '@  ',
        prefixStyle: const TextStyle(color: Color(0xFF24A1DE), fontWeight: FontWeight.bold),
        filled: true,
        fillColor: const Color(0xFF1E2C3A),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
        contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
        suffixIcon: _checkingUsername ? const Padding(
          padding: EdgeInsets.all(12),
          child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
        ) : null,
      ),
    );
  }
}
