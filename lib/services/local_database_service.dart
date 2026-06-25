import 'package:sqflite/sqflite.dart';
import 'package:path/path.dart';

class LocalDatabaseService {
  static Database? _db;

  Future<Database> get database async {
    if (_db != null) return _db!;
    _db = await _initDB('secure_messaging.db');
    return _db!;
  }

  Future<Database> _initDB(String fileName) async {
    final dbPath = await getDatabasesPath();
    final path = join(dbPath, fileName);
    return openDatabase(path, version: 1, onCreate: _createTables);
  }

  Future<void> _createTables(Database db, int version) async {
    // Messages table
    await db.execute('''
      CREATE TABLE messages (
        id         TEXT PRIMARY KEY,
        chatId     TEXT NOT NULL,
        senderId   TEXT NOT NULL,
        content    TEXT NOT NULL,
        timestamp  INTEGER NOT NULL,
        status     TEXT NOT NULL DEFAULT 'sent'
      )
    ''');

    // Chats table
    await db.execute('''
      CREATE TABLE chats (
        id             TEXT PRIMARY KEY,
        lastSnippet    TEXT,
        lastTimestamp  INTEGER,
        unreadCount    INTEGER DEFAULT 0
      )
    ''');

    // Optimized indexes
    await db.execute('CREATE INDEX idx_msg_chat_time ON messages (chatId, timestamp DESC)');
    await db.execute('CREATE INDEX idx_chat_time ON chats (lastTimestamp DESC)');
  }

  // ─── Messages ──────────────────────────────────────────────────────────────

  Future<void> saveMessage(Map<String, dynamic> message) async {
    final db = await database;
    await db.insert('messages', message, conflictAlgorithm: ConflictAlgorithm.replace);
  }

  Future<List<Map<String, dynamic>>> getMessages(String chatId, {int limit = 30, int? beforeTimestamp}) async {
    final db = await database;
    final where = beforeTimestamp != null
        ? 'chatId = ? AND timestamp < ?'
        : 'chatId = ?';
    final whereArgs = beforeTimestamp != null ? [chatId, beforeTimestamp] : [chatId];

    return db.query(
      'messages',
      where: where,
      whereArgs: whereArgs,
      orderBy: 'timestamp DESC',
      limit: limit,
    );
  }

  Future<int> getLastTimestamp(String chatId) async {
    final db = await database;
    final result = await db.query(
      'messages',
      columns: ['timestamp'],
      where: 'chatId = ?',
      whereArgs: [chatId],
      orderBy: 'timestamp DESC',
      limit: 1,
    );
    return result.isNotEmpty ? result.first['timestamp'] as int : 0;
  }

  Future<void> updateMessageStatus(String messageId, String status) async {
    final db = await database;
    await db.update('messages', {'status': status}, where: 'id = ?', whereArgs: [messageId]);
  }

  // ─── Chats ─────────────────────────────────────────────────────────────────

  Future<void> upsertChat(Map<String, dynamic> chat) async {
    final db = await database;
    await db.insert('chats', chat, conflictAlgorithm: ConflictAlgorithm.replace);
  }

  Future<List<Map<String, dynamic>>> getChats() async {
    final db = await database;
    return db.query('chats', orderBy: 'lastTimestamp DESC');
  }

  Future<void> clearChat(String chatId) async {
    final db = await database;
    await db.delete('messages', where: 'chatId = ?', whereArgs: [chatId]);
  }
}
