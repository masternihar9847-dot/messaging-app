import * as functions from 'firebase-functions';
import * as admin from 'firebase-admin';

admin.initializeApp();

const db = admin.firestore();

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────

const isValidUsername = (username: string): boolean => {
  const regex = /^[a-zA-Z0-9_]{3,15}$/;
  return regex.test(username);
};

// ─────────────────────────────────────────────────────────────────────────────
// AUTH: CHECK USERNAME AVAILABILITY
// Prevents direct enumeration of 'usernames' collection
// ─────────────────────────────────────────────────────────────────────────────
export const checkUsernameAvailability = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be logged in.');
  }

  const username = (data.username as string)?.toLowerCase().trim();

  if (!username || !isValidUsername(username)) {
    return { available: false, error: 'Invalid format. Use 3–15 alphanumeric characters or underscores.' };
  }

  // Rate limiting: 1 check per second per user
  const rateLimitRef = db.doc(`rateLimits/${context.auth.uid}`);
  const rateLimitDoc = await rateLimitRef.get();
  const now = Date.now();

  if (rateLimitDoc.exists) {
    const lastCall = rateLimitDoc.data()?.lastCall || 0;
    if (now - lastCall < 1000) {
      throw new functions.https.HttpsError('resource-exhausted', 'Too many requests. Slow down.');
    }
  }
  await rateLimitRef.set({ lastCall: now }, { merge: true });

  const usernameDoc = await db.doc(`usernames/${username}`).get();
  return { available: !usernameDoc.exists };
});

// ─────────────────────────────────────────────────────────────────────────────
// AUTH: CLAIM USERNAME
// Atomic transaction: writes to both 'usernames' and 'users' simultaneously
// ─────────────────────────────────────────────────────────────────────────────
export const claimUsername = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be logged in.');
  }

  const uid = context.auth.uid;
  const username = (data.username as string)?.toLowerCase().trim();
  const displayUsername = (data.username as string)?.trim();

  if (!username || !isValidUsername(username)) {
    throw new functions.https.HttpsError('invalid-argument', 'Invalid username format.');
  }

  return db.runTransaction(async (transaction) => {
    const usernameRef = db.doc(`usernames/${username}`);
    const userRef = db.doc(`users/${uid}`);

    const [usernameDoc, userDoc] = await Promise.all([
      transaction.get(usernameRef),
      transaction.get(userRef),
    ]);

    if (usernameDoc.exists) {
      throw new functions.https.HttpsError('already-exists', 'Username is already taken.');
    }

    // Check 30-day cooldown if user already has a username
    if (userDoc.exists && userDoc.data()?.username) {
      const lastChange = userDoc.data()?.lastUsernameChange?.toMillis() || 0;
      const thirtyDays = 30 * 24 * 60 * 60 * 1000;
      if (Date.now() - lastChange < thirtyDays) {
        throw new functions.https.HttpsError('failed-precondition', 'Username change cooldown is active (30 days).');
      }
      // Delete old username mapping
      const oldUsername = userDoc.data()?.username;
      if (oldUsername) transaction.delete(db.doc(`usernames/${oldUsername}`));
    }

    // Atomic write
    transaction.set(usernameRef, { uid });
    transaction.set(userRef, {
      username,
      displayUsername,
      lastUsernameChange: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      createdAt: userDoc.exists ? userDoc.data()?.createdAt : admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    return { success: true };
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SEARCH: USERNAME PREFIX SEARCH
// Secure, rate-limited search — never exposes the full usernames collection
// ─────────────────────────────────────────────────────────────────────────────
export const searchUsers = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be logged in.');
  }

  const query = (data.query as string)?.toLowerCase().trim();
  if (!query || query.length < 3) return { results: [] };

  // Rate limiting: max 15 searches per minute per user
  const rateLimitRef = db.doc(`searchRateLimits/${context.auth.uid}`);
  const rateLimitDoc = await rateLimitRef.get();
  const now = Date.now();

  if (rateLimitDoc.exists) {
    const { lastSearch = 0, count = 0 } = rateLimitDoc.data() || {};
    if (now - lastSearch > 60000) {
      await rateLimitRef.set({ lastSearch: now, count: 1 });
    } else if (count >= 15) {
      throw new functions.https.HttpsError('resource-exhausted', 'Search limit exceeded. Try again in a minute.');
    } else {
      await rateLimitRef.update({ lastSearch: now, count: count + 1 });
    }
  } else {
    await rateLimitRef.set({ lastSearch: now, count: 1 });
  }

  // Prefix range query on document IDs
  const snapshot = await db.collection('usernames')
    .orderBy(admin.firestore.FieldPath.documentId())
    .startAt(query)
    .endAt(query + '\uf8ff')
    .limit(15)
    .get();

  const results = snapshot.docs.map((doc) => ({
    username: doc.id,
    uid: doc.data().uid,
    displayName: doc.data().d || doc.id,
    photoUrl: doc.data().p || null,
  }));

  return { results };
});

// ─────────────────────────────────────────────────────────────────────────────
// NOTIFICATIONS: NEW MESSAGE TRIGGER
// Zero-Knowledge: Never logs or includes message content
// ─────────────────────────────────────────────────────────────────────────────
export const sendNewMessageNotification = functions.firestore
  .document('chats/{chatId}/messages/{messageId}')
  .onCreate(async (_snapshot, context) => {
    // ⚠️  DO NOT log _snapshot.data() — Zero-Knowledge Policy
    functions.logger.info(`Processing notification for chat: ${context.params.chatId}`);

    try {
      const messageData = _snapshot.data();
      const senderId: string = messageData.senderId;
      const chatId: string = context.params.chatId;
      const messageId: string = context.params.messageId;

      // Idempotency check — prevent double notifications
      const processedRef = db.doc(`processedNotifications/${messageId}`);
      const processedDoc = await processedRef.get();
      if (processedDoc.exists) return null;
      await processedRef.set({ processedAt: admin.firestore.FieldValue.serverTimestamp() });

      // Get chat participants
      const chatDoc = await db.doc(`chats/${chatId}`).get();
      const participants: string[] = chatDoc.data()?.participants || [];

      // Get all recipients (excluding sender)
      const recipientIds = participants.filter((uid) => uid !== senderId);
      if (!recipientIds.length) return null;

      // Send metadata-only notifications to each recipient
      const promises = recipientIds.map(async (recipientId) => {
        const userDoc = await db.doc(`users/${recipientId}`).get();
        const fcmToken: string | undefined = userDoc.data()?.fcmToken;
        if (!fcmToken) return;

        return admin.messaging().send({
          token: fcmToken,
          notification: {
            title: 'New Secure Message',
            body: 'Open the app to decrypt and read.',
          },
          // Metadata only — NO message content ever included
          data: {
            chatId,
            senderId,
            type: 'NEW_MESSAGE',
            click_action: 'FLUTTER_NOTIFICATION_CLICK',
          },
          android: { priority: 'high' },
          apns: {
            payload: { aps: { contentAvailable: true, sound: 'default' } },
          },
        });
      });

      await Promise.all(promises);
      functions.logger.info(`Notifications dispatched for chat ${chatId}`);

    } catch (error) {
      // Log only error type — never the message data
      functions.logger.error('Notification dispatch failed', (error as Error).message);
    }

    return null;
  });
