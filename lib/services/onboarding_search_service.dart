import 'dart:async';
import 'package:cloud_functions/cloud_functions.dart';

// ─── Models ───────────────────────────────────────────────────────────────────

class UserSearchResult {
  final String uid;
  final String username;
  final String displayName;
  final String? photoUrl;

  UserSearchResult({
    required this.uid,
    required this.username,
    required this.displayName,
    this.photoUrl,
  });

  factory UserSearchResult.fromMap(Map<String, dynamic> map) {
    return UserSearchResult(
      uid: map['uid'] as String,
      username: map['username'] as String,
      displayName: map['displayName'] as String,
      photoUrl: map['photoUrl'] as String?,
    );
  }
}

// ─── Onboarding Service ───────────────────────────────────────────────────────

class OnboardingService {
  final _functions = FirebaseFunctions.instance;

  Future<bool> checkAvailability(String username) async {
    try {
      final result = await _functions
          .httpsCallable('checkUsernameAvailability')
          .call({'username': username});
      return result.data['available'] as bool? ?? false;
    } catch (_) {
      return false;
    }
  }

  Future<void> claimUsername(String username) async {
    try {
      await _functions
          .httpsCallable('claimUsername')
          .call({'username': username});
    } on FirebaseFunctionsException catch (e) {
      throw Exception(e.message ?? 'Failed to claim username.');
    }
  }

  String? validateUsernameLocally(String? value) {
    if (value == null || value.isEmpty) return 'Username is required';
    if (value.length < 3) return 'Too short (min 3 characters)';
    if (value.length > 15) return 'Too long (max 15 characters)';
    final regex = RegExp(r'^[a-zA-Z0-9_]+$');
    if (!regex.hasMatch(value)) return 'Only letters, numbers, and underscores allowed';
    return null;
  }
}

// ─── Search Service ───────────────────────────────────────────────────────────

class SearchService {
  final _functions = FirebaseFunctions.instance;
  final Map<String, List<UserSearchResult>> _cache = {};
  Timer? _debounce;

  Future<List<UserSearchResult>> search(String query) async {
    final q = query.toLowerCase().trim();
    if (q.length < 3) return [];
    if (_cache.containsKey(q)) return _cache[q]!;

    try {
      final result = await _functions.httpsCallable('searchUsers').call({'query': q});
      final list = (result.data['results'] as List)
          .map((e) => UserSearchResult.fromMap(Map<String, dynamic>.from(e as Map)))
          .toList();
      // LRU: cap cache at 20 entries
      if (_cache.length >= 20) _cache.remove(_cache.keys.first);
      _cache[q] = list;
      return list;
    } catch (_) {
      return [];
    }
  }

  void onSearchChanged(String query, void Function(List<UserSearchResult>) callback) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 500), () async {
      final results = await search(query);
      callback(results);
    });
  }

  void dispose() => _debounce?.cancel();
}
