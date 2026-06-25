import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../../../services/onboarding_search_service.dart';

class SearchScreen extends StatefulWidget {
  const SearchScreen({super.key});

  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  final _searchCtrl = TextEditingController();
  final _service = SearchService();
  List<UserSearchResult> _results = [];
  bool _loading = false;

  @override
  void dispose() {
    _searchCtrl.dispose();
    _service.dispose();
    super.dispose();
  }

  void _onChanged(String value) {
    if (value.length < 3) {
      setState(() => _results = []);
      return;
    }
    setState(() => _loading = true);
    _service.onSearchChanged(value, (results) {
      if (mounted) setState(() { _results = results; _loading = false; });
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF17212B),
      appBar: AppBar(
        backgroundColor: const Color(0xFF17212B),
        elevation: 0,
        title: TextField(
          controller: _searchCtrl,
          onChanged: _onChanged,
          autofocus: true,
          style: GoogleFonts.inter(fontSize: 16),
          decoration: InputDecoration(
            hintText: 'Search by username...',
            hintStyle: TextStyle(color: Colors.grey[600]),
            border: InputBorder.none,
          ),
        ),
        actions: [
          if (_loading)
            const Padding(
              padding: EdgeInsets.all(16),
              child: SizedBox(width: 20, height: 20,
                  child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF24A1DE))),
            ),
        ],
      ),
      body: _results.isEmpty
          ? Center(
              child: Text(
                _searchCtrl.text.length < 3
                    ? 'Type at least 3 characters'
                    : 'No users found',
                style: GoogleFonts.inter(color: Colors.grey[600]),
              ),
            )
          : ListView.separated(
              itemCount: _results.length,
              separatorBuilder: (_, __) => const Divider(height: 1, color: Color(0xFF1E2C3A)),
              itemBuilder: (context, i) {
                final user = _results[i];
                return ListTile(
                  contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                  leading: CircleAvatar(
                    backgroundColor: const Color(0xFF2B5278),
                    radius: 24,
                    child: Text(
                      user.displayName.isNotEmpty ? user.displayName[0].toUpperCase() : '?',
                      style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                    ),
                  ),
                  title: Text(user.displayName, style: GoogleFonts.inter(fontWeight: FontWeight.w600)),
                  subtitle: Text('@${user.username}',
                      style: GoogleFonts.inter(color: const Color(0xFF24A1DE), fontSize: 13)),
                  trailing: const Icon(Icons.arrow_forward_ios_rounded, size: 16, color: Colors.grey),
                  onTap: () {
                    // Navigate or start chat with user.uid
                    Navigator.of(context).pop(user);
                  },
                );
              },
            ),
    );
  }
}
