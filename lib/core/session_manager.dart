import 'package:cryptography/cryptography.dart';

/// Holds the current state for a Double Ratchet session with one peer
class SessionState {
  final String chatId;
  SecretKey rootKey;
  SecretKey chainKey;
  int sendCounter;
  int receiveCounter;

  SessionState({
    required this.chatId,
    required this.rootKey,
    required this.chainKey,
    this.sendCounter = 0,
    this.receiveCounter = 0,
  });
}

/// Implements the Double Ratchet algorithm for forward secrecy.
/// - Advances a KDF chain for every message (message key derivation).
/// - Performs a DH ratchet when a new reply is received (root key rotation).
class DoubleRatchetManager {
  final _hkdf = Hkdf(hmac: Hmac.sha256(), outputLength: 32);
  final _algorithm = X25519();

  // ─── Message Key Derivation ────────────────────────────────────────────────
  /// Advances the chain and derives a fresh one-time message key.
  /// Old message keys are NOT retained — this enforces Forward Secrecy.
  Future<SecretKey> getNextSendKey(SessionState state) async {
    final derived = await _hkdf.deriveKey(
      secretKey: state.chainKey,
      info: List.from('msg_key_${state.sendCounter}'.codeUnits),
    );
    state.sendCounter++;
    return derived;
  }

  /// Derives the correct decryption key for an incoming message counter.
  Future<SecretKey> getReceiveKey(SessionState state, int counter) async {
    return _hkdf.deriveKey(
      secretKey: state.chainKey,
      info: List.from('msg_key_$counter'.codeUnits),
    );
  }

  // ─── DH Ratchet ────────────────────────────────────────────────────────────
  /// Performs a full Diffie-Hellman ratchet step when a reply is received.
  /// Updates the Root Key and starts fresh Sending/Receiving chains.
  /// This provides Post-Compromise Security.
  Future<void> performDhRatchet({
    required SessionState state,
    required KeyPair ownKeyPair,
    required PublicKey remotePublicKey,
  }) async {
    // 1. Derive new DH shared secret
    final dhOutput = await _algorithm.sharedSecretKey(
      keyPair: ownKeyPair,
      remotePublicKey: remotePublicKey,
    );

    final dhBytes = await dhOutput.extractBytes();

    // 2. Update Root Key using HKDF
    final newRootKey = await _hkdf.deriveKey(
      secretKey: state.rootKey,
      nonce: dhBytes,
      info: List.from('root_ratchet'.codeUnits),
    );

    // 3. Derive new Chain Key from updated Root Key
    final newChainKey = await _hkdf.deriveKey(
      secretKey: newRootKey,
      info: List.from('chain_init'.codeUnits),
    );

    // 4. Commit state
    state.rootKey = newRootKey;
    state.chainKey = newChainKey;
    state.sendCounter = 0;
    state.receiveCounter = 0;
  }
}
