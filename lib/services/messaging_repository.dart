import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cryptography/cryptography.dart';
import '../core/encryption_service.dart';

class MessagingRepository {
  final FirebaseFirestore _db = FirebaseFirestore.instance;
  final EncryptionService _encryption;

  MessagingRepository(this._encryption);

  Future<void> sendMessage({
    required String chatId,
    required String senderId,
    required String plaintext,
    required SecretKey sessionKey,
  }) async {
    final encryptedBlob = await _encryption.encryptMessage(plaintext, sessionKey);

    final messageData = {
      'senderId': senderId,
      'encryptedContent': encryptedBlob,
      'timestamp': FieldValue.serverTimestamp(),
      'status': 'sent',
    };

    final batch = _db.batch();
    final messageRef = _db.collection('chats').doc(chatId).collection('messages').doc();
    batch.set(messageRef, messageData);
    
    batch.update(_db.collection('chats').doc(chatId), {
      'lastMessage': {
        'snippet': encryptedBlob['ciphertext'],
        'senderId': senderId,
        'timestamp': FieldValue.serverTimestamp(),
      }
    });

    await batch.commit();
  }

  Stream<QuerySnapshot<Map<String, dynamic>>> getMessages(String chatId) {
    return _db
        .collection('chats')
        .doc(chatId)
        .collection('messages')
        .orderBy('timestamp', descending: true)
        .snapshots();
  }
}
