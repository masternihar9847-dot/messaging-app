import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cryptography/cryptography.dart';
import '../core/encryption_service.dart';
import 'local_database_service.dart';

enum MessageStatus { pending, sent, delivered, read }

class ChatMessage {
  final String id;
  final String chatId;
  final String senderId;
  final String content;
  final DateTime timestamp;
  final MessageStatus status;

  ChatMessage({
    required this.id,
    required this.chatId,
    required this.senderId,
    required this.content,
    required this.timestamp,
    required this.status,
  });
}

class OptimizedMessagingRepository {
  final FirebaseFirestore _db = FirebaseFirestore.instance;
  final EncryptionService _encryption;
  final LocalDatabaseService _local;

  OptimizedMessagingRepository(this._encryption, this._local);

  // ─── Send Message ───────────────────────────────────────────────────────────
  Future<void> sendMessage({
    required String chatId,
    required String senderId,
    required String plaintext,
    required SecretKey sessionKey,
  }) async {
    // 1. Encrypt locally — never send plaintext
    final blob = await _encryption.encryptMessage(plaintext, sessionKey);

    final localId = _db.collection('chats').doc().id; // Generate ID client-side
    final now = DateTime.now();

    // 2. Save optimistically to local DB (pending)
    await _local.saveMessage({
      'id': localId,
      'chatId': chatId,
      'senderId': senderId,
      'content': plaintext,
      'timestamp': now.millisecondsSinceEpoch,
      'status': 'pending',
    });

    // 3. Write encrypted blob to Firestore using batch
    final batch = _db.batch();
    final msgRef = _db.collection('chats').doc(chatId).collection('messages').doc(localId);
    batch.set(msgRef, {
      'senderId': senderId,
      'encryptedContent': blob,  // {'ciphertext': ..., 'nonce': ..., 'mac': ...}
      'timestamp': FieldValue.serverTimestamp(),
      'status': 'sent',
    });
    batch.update(_db.collection('chats').doc(chatId), {
      'lastMessage': {
        'snippet': blob['ciphertext'],  // Still encrypted!
        'senderId': senderId,
        'timestamp': FieldValue.serverTimestamp(),
      }
    });
    await batch.commit();

    // 4. Update local status to 'sent'
    await _local.updateMessageStatus(localId, 'sent');
  }

  // ─── Load Messages (Offline-First) ─────────────────────────────────────────
  Future<List<ChatMessage>> loadMessages(String chatId, {int limit = 30, int? beforeTimestamp}) async {
    final rows = await _local.getMessages(chatId, limit: limit, beforeTimestamp: beforeTimestamp);
    return rows.map((r) => ChatMessage(
      id: r['id'] as String,
      chatId: chatId,
      senderId: r['senderId'] as String,
      content: r['content'] as String,
      timestamp: DateTime.fromMillisecondsSinceEpoch(r['timestamp'] as int),
      status: _statusFrom(r['status'] as String),
    )).toList();
  }

  // ─── Delta Sync (Firestore → SQLite) ────────────────────────────────────────
  Future<void> syncMessages(String chatId, SecretKey sessionKey) async {
    final lastTs = await _local.getLastTimestamp(chatId);
    final lastTimestamp = Timestamp.fromMillisecondsSinceEpoch(lastTs);

    final snap = await _db
        .collection('chats').doc(chatId).collection('messages')
        .where('timestamp', isGreaterThan: lastTimestamp)
        .get();

    for (final doc in snap.docs) {
      final data = doc.data();
      final blob = Map<String, String>.from(data['encryptedContent'] as Map);
      try {
        final decrypted = await _encryption.decryptMessage(
          ciphertext: blob['ciphertext']!,
          nonce: blob['nonce']!,
          mac: blob['mac']!,
          messageKey: sessionKey,
        );
        await _local.saveMessage({
          'id': doc.id,
          'chatId': chatId,
          'senderId': data['senderId'] as String,
          'content': decrypted,
          'timestamp': (data['timestamp'] as Timestamp).millisecondsSinceEpoch,
          'status': data['status'] as String? ?? 'sent',
        });
      } catch (_) {
        // Decryption failure — corrupted or wrong session key — skip silently
      }
    }
  }

  // ─── Real-time Listener (Active Chat) ──────────────────────────────────────
  Stream<List<ChatMessage>> listenMessages(String chatId, SecretKey sessionKey) {
    return _db
        .collection('chats').doc(chatId).collection('messages')
        .orderBy('timestamp', descending: true)
        .limit(30)
        .snapshots()
        .asyncMap((snap) async {
          final messages = <ChatMessage>[];
          for (final doc in snap.docs) {
            final data = doc.data();
            final blob = Map<String, String>.from(data['encryptedContent'] as Map);
            try {
              final decrypted = await _encryption.decryptMessage(
                ciphertext: blob['ciphertext']!,
                nonce: blob['nonce']!,
                mac: blob['mac']!,
                messageKey: sessionKey,
              );
              // Cache decrypted locally
              await _local.saveMessage({
                'id': doc.id, 'chatId': chatId,
                'senderId': data['senderId'],
                'content': decrypted,
                'timestamp': (data['timestamp'] as Timestamp?)?.millisecondsSinceEpoch ?? DateTime.now().millisecondsSinceEpoch,
                'status': data['status'] ?? 'sent',
              });
              messages.add(ChatMessage(
                id: doc.id, chatId: chatId,
                senderId: data['senderId'] as String,
                content: decrypted,
                timestamp: (data['timestamp'] as Timestamp?)?.toDate() ?? DateTime.now(),
                status: _statusFrom(data['status'] as String? ?? 'sent'),
              ));
            } catch (_) {}
          }
          return messages;
        });
  }

  // ─── Typing Indicators ──────────────────────────────────────────────────────
  Future<void> setTypingStatus(String chatId, String userId, bool isTyping) async {
    await _db.collection('chats').doc(chatId).update({'typing.$userId': isTyping});
  }

  Stream<Map<String, bool>> listenTyping(String chatId) {
    return _db.collection('chats').doc(chatId).snapshots().map((snap) {
      final data = snap.data();
      if (data == null || !data.containsKey('typing')) return {};
      return Map<String, bool>.from(data['typing'] as Map);
    });
  }

  // ─── Message Status ─────────────────────────────────────────────────────────
  Future<void> markDelivered(String chatId, String messageId) =>
      _db.collection('chats').doc(chatId).collection('messages').doc(messageId)
          .update({'status': 'delivered'});

  Future<void> markRead(String chatId, String messageId) async {
    await _db.collection('chats').doc(chatId).collection('messages').doc(messageId)
        .update({'status': 'read'});
    await _local.updateMessageStatus(messageId, 'read');
  }

  // ─── Helpers ────────────────────────────────────────────────────────────────
  MessageStatus _statusFrom(String s) => switch (s) {
    'read' => MessageStatus.read,
    'delivered' => MessageStatus.delivered,
    'sent' => MessageStatus.sent,
    _ => MessageStatus.pending,
  };
}
