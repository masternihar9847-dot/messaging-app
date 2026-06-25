import 'dart:convert';
import 'dart:typed_data';
import 'package:cryptography/cryptography.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class EncryptionService {
  final _algorithm = X25519();
  final _cipher = AesGcm.with256bits();
  final _storage = const FlutterSecureStorage();

  static const String _ikPrivatePath = 'ik_private_key';

  Future<SimpleKeyPair> generateIdentityKeys() async {
    final keyPair = await _algorithm.newKeyPair();
    final privateKey = await keyPair.extractPrivateKeyBytes();
    await _storage.write(key: _ikPrivatePath, value: base64Encode(privateKey));
    return keyPair;
  }

  Future<Map<String, String>> encryptMessage(String plaintext, SecretKey messageKey) async {
    final secretBox = await _cipher.encrypt(
      utf8.encode(plaintext),
      secretKey: messageKey,
    );

    return {
      'ciphertext': base64Encode(secretBox.cipherText),
      'nonce': base64Encode(secretBox.nonce),
      'mac': base64Encode(secretBox.mac.bytes),
    };
  }

  Future<String> decryptMessage({
    required String ciphertext,
    required String nonce,
    required String mac,
    required SecretKey messageKey,
  }) async {
    final secretBox = SecretBox(
      base64Decode(ciphertext),
      nonce: base64Decode(nonce),
      mac: Mac(base64Decode(mac)),
    );

    final clearTextBytes = await _cipher.decrypt(
      secretBox,
      secretKey: messageKey,
    );

    return utf8.decode(clearTextBytes);
  }
}
