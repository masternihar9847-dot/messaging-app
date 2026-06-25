import 'dart:async';
import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';
import '../../../injection_container.dart';
import '../../../services/optimized_messaging_repository.dart';
import '../../../core/encryption_service.dart';
import 'package:cryptography/cryptography.dart';

class ChatRoomScreen extends StatefulWidget {
  final String chatId;
  const ChatRoomScreen({super.key, required this.chatId});

  @override
  State<ChatRoomScreen> createState() => _ChatRoomScreenState();
}

class _ChatRoomScreenState extends State<ChatRoomScreen> {
  final _inputCtrl = TextEditingController();
  final _scrollCtrl = ScrollController();
  final _myUid = FirebaseAuth.instance.currentUser!.uid;
  final _repo = sl<OptimizedMessagingRepository>();

  // In production, this key comes from the session store.
  // For demo purposes, we derive a placeholder key.
  late SecretKey _sessionKey;
  bool _isTyping = false;
  Timer? _typingTimer;
  List<ChatMessage> _messages = [];

  @override
  void initState() {
    super.initState();
    _initSessionKey();
  }

  Future<void> _initSessionKey() async {
    // Placeholder: in production derive from X3DH handshake + Double Ratchet
    final generator = AesGcm.with256bits();
    _sessionKey = await generator.newSecretKey();
    await _repo.syncMessages(widget.chatId, _sessionKey);
    final msgs = await _repo.loadMessages(widget.chatId);
    if (mounted) setState(() => _messages = msgs);
  }

  @override
  void dispose() {
    _inputCtrl.dispose();
    _scrollCtrl.dispose();
    _typingTimer?.cancel();
    _repo.setTypingStatus(widget.chatId, _myUid, false);
    super.dispose();
  }

  void _onTypingChanged(String value) {
    if (!_isTyping) {
      _isTyping = true;
      _repo.setTypingStatus(widget.chatId, _myUid, true);
    }
    _typingTimer?.cancel();
    _typingTimer = Timer(const Duration(seconds: 2), () {
      _isTyping = false;
      _repo.setTypingStatus(widget.chatId, _myUid, false);
    });
  }

  Future<void> _sendMessage() async {
    final text = _inputCtrl.text.trim();
    if (text.isEmpty) return;
    _inputCtrl.clear();
    _repo.setTypingStatus(widget.chatId, _myUid, false);

    await _repo.sendMessage(
      chatId: widget.chatId,
      senderId: _myUid,
      plaintext: text,
      sessionKey: _sessionKey,
    );

    final msgs = await _repo.loadMessages(widget.chatId);
    if (mounted) setState(() => _messages = msgs);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF17212B),
      appBar: _buildAppBar(),
      body: Column(
        children: [
          Expanded(child: _buildMessageList()),
          _buildTypingIndicator(),
          _buildInputArea(),
        ],
      ),
    );
  }

  AppBar _buildAppBar() => AppBar(
    backgroundColor: const Color(0xFF17212B),
    elevation: 0,
    titleSpacing: 0,
    title: Row(children: [
      CircleAvatar(
        radius: 20,
        backgroundColor: const Color(0xFF2B5278),
        child: Text(widget.chatId.substring(0, 2).toUpperCase(),
            style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
      ),
      const SizedBox(width: 12),
      Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Secure Chat', style: GoogleFonts.inter(fontSize: 15, fontWeight: FontWeight.w600)),
        Row(children: [
          const Icon(Icons.lock, size: 10, color: Color(0xFF24A1DE)),
          const SizedBox(width: 4),
          Text('End-to-End Encrypted', style: GoogleFonts.inter(fontSize: 11, color: const Color(0xFF24A1DE))),
        ]),
      ]),
    ]),
    actions: [
      IconButton(icon: const Icon(Icons.more_vert_rounded), onPressed: () {}),
    ],
  );

  Widget _buildMessageList() {
    if (_messages.isEmpty) {
      return Center(child: Text('No messages yet', style: GoogleFonts.inter(color: Colors.grey[600])));
    }
    return ListView.builder(
      controller: _scrollCtrl,
      reverse: true,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      itemCount: _messages.length,
      itemBuilder: (context, i) => _MessageBubble(
        message: _messages[i],
        isMe: _messages[i].senderId == _myUid,
      ),
    );
  }

  Widget _buildTypingIndicator() {
    return StreamBuilder<Map<String, bool>>(
      stream: _repo.listenTyping(widget.chatId),
      builder: (context, snap) {
        final typing = snap.data?.entries
            .where((e) => e.key != _myUid && e.value)
            .toList() ?? [];
        if (typing.isEmpty) return const SizedBox.shrink();
        return Padding(
          padding: const EdgeInsets.only(left: 16, bottom: 6),
          child: Row(children: [
            _TypingDots(),
            const SizedBox(width: 8),
            Text('typing...', style: GoogleFonts.inter(color: Colors.grey[500], fontSize: 12)),
          ]),
        );
      },
    );
  }

  Widget _buildInputArea() {
    return Container(
      padding: const EdgeInsets.fromLTRB(8, 6, 8, 10),
      color: const Color(0xFF17212B),
      child: Row(children: [
        IconButton(
          icon: const Icon(Icons.attach_file_rounded, color: Colors.grey),
          onPressed: () {},
        ),
        Expanded(
          child: TextField(
            controller: _inputCtrl,
            onChanged: _onTypingChanged,
            maxLines: null,
            style: GoogleFonts.inter(fontSize: 15),
            decoration: InputDecoration(
              hintText: 'Message',
              hintStyle: TextStyle(color: Colors.grey[600]),
              filled: true,
              fillColor: const Color(0xFF1E2C3A),
              contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(24), borderSide: BorderSide.none),
            ),
          ),
        ),
        const SizedBox(width: 8),
        GestureDetector(
          onTap: _sendMessage,
          child: Container(
            width: 48, height: 48,
            decoration: const BoxDecoration(color: Color(0xFF24A1DE), shape: BoxShape.circle),
            child: const Icon(Icons.send_rounded, color: Colors.white, size: 22),
          ),
        ),
      ]),
    );
  }
}

class _MessageBubble extends StatelessWidget {
  final ChatMessage message;
  final bool isMe;
  const _MessageBubble({required this.message, required this.isMe});

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: isMe ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.72),
        margin: const EdgeInsets.only(bottom: 6),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: isMe ? const Color(0xFF2B5278) : const Color(0xFF1E2C3A),
          borderRadius: BorderRadius.only(
            topLeft: const Radius.circular(18),
            topRight: const Radius.circular(18),
            bottomLeft: Radius.circular(isMe ? 18 : 4),
            bottomRight: Radius.circular(isMe ? 4 : 18),
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Text(message.content, style: GoogleFonts.inter(fontSize: 15, height: 1.4)),
            const SizedBox(height: 4),
            Row(mainAxisSize: MainAxisSize.min, children: [
              Text(
                DateFormat('HH:mm').format(message.timestamp),
                style: GoogleFonts.inter(fontSize: 10, color: Colors.grey[500]),
              ),
              if (isMe) ...[
                const SizedBox(width: 4),
                _statusIcon(message.status),
              ],
            ]),
          ],
        ),
      ),
    );
  }

  Widget _statusIcon(MessageStatus status) {
    switch (status) {
      case MessageStatus.read:
        return const Icon(Icons.done_all_rounded, size: 14, color: Color(0xFF24A1DE));
      case MessageStatus.delivered:
        return const Icon(Icons.done_all_rounded, size: 14, color: Colors.grey);
      case MessageStatus.sent:
        return const Icon(Icons.done_rounded, size: 14, color: Colors.grey);
      default:
        return const Icon(Icons.access_time_rounded, size: 14, color: Colors.grey);
    }
  }
}

class _TypingDots extends StatefulWidget {
  @override
  State<_TypingDots> createState() => _TypingDotsState();
}

class _TypingDotsState extends State<_TypingDots> with TickerProviderStateMixin {
  late AnimationController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(vsync: this, duration: const Duration(milliseconds: 800))
      ..repeat(reverse: true);
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Row(children: List.generate(3, (i) => FadeTransition(
      opacity: Tween(begin: 0.2, end: 1.0).animate(
        CurvedAnimation(
          parent: _ctrl,
          curve: Interval(i * 0.2, i * 0.2 + 0.6, curve: Curves.easeIn),
        ),
      ),
      child: Container(
        margin: const EdgeInsets.only(right: 3),
        width: 6, height: 6,
        decoration: const BoxDecoration(color: Colors.grey, shape: BoxShape.circle),
      ),
    )));
  }
}
