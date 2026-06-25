# Secure Messaging App — Setup Guide

## Prerequisites
- Flutter 3.x SDK
- Firebase CLI (`npm install -g firebase-tools`)
- Node.js 18+

---

## 1. Firebase Project Setup

1. Go to https://console.firebase.google.com/
2. Create a new project.
3. Enable these services:
   - **Authentication** → Email/Password + Phone providers
   - **Firestore** → Start in Production mode
   - **Cloud Functions** → Blaze (Pay-as-go) plan required
   - **Cloud Messaging** (FCM) → Enabled by default
   - **App Check** → Enable with Play Integrity (Android) + App Attest (iOS)
   - **Crashlytics** → Follow setup guide
   - **Performance** → Enabled by default with Firebase SDK

---

## 2. Add Firebase Config Files

### Android
Download `google-services.json` → place at `android/app/google-services.json`

### iOS
Download `GoogleService-Info.plist` → place at `ios/Runner/GoogleService-Info.plist`

---

## 3. Install Flutter Dependencies

```bash
cd "MESSAGING APP"
flutter pub get
```

---

## 4. Deploy Firestore Rules & Indexes

```bash
firebase login
firebase init
firebase deploy --only firestore
```

---

## 5. Deploy Cloud Functions

```bash
cd functions
npm install
npm run build
cd ..
firebase deploy --only functions
```

---

## 6. Run the App

```bash
flutter run
```

---

## Project Structure

```
MESSAGING APP/
├── firestore.rules              # E2EE-enforcing security rules
├── firestore.indexes.json       # Optimized composite indexes
├── firebase.json                # Firebase deployment config
├── pubspec.yaml                 # Flutter dependencies
├── functions/
│   └── src/index.ts             # Cloud Functions (Auth, Search, Notifications)
└── lib/
    ├── main.dart                # App entry + Auth gate
    ├── injection_container.dart # Dependency Injection
    ├── core/
    │   ├── encryption_service.dart     # AES-256-GCM + Curve25519
    │   ├── session_manager.dart        # Double Ratchet (Forward Secrecy)
    │   ├── security_hardening_service.dart  # App Check + Jailbreak
    │   └── monitoring_service.dart     # Crashlytics + Performance
    ├── services/
    │   ├── auth_service.dart
    │   ├── local_database_service.dart      # SQLite offline cache
    │   ├── optimized_messaging_repository.dart  # E2EE messaging + delta sync
    │   ├── onboarding_search_service.dart   # Username claims + search
    │   └── push_notification_service.dart
    └── features/
        ├── auth/
        │   ├── login_screen.dart
        │   └── signup_screen.dart
        ├── chat/
        │   ├── chat_list_screen.dart
        │   └── chat_room_screen.dart
        └── search/
            └── search_screen.dart
```
