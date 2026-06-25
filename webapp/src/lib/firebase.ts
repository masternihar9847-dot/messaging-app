import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

const firebaseConfig = {
  apiKey: "AIzaSyCwBsFRf4IBXNPCwLZKyZ8yUYTl1Fs8vug",
  authDomain: "nihar-msg-app-1234.firebaseapp.com",
  projectId: "nihar-msg-app-1234",
  storageBucket: "nihar-msg-app-1234.firebasestorage.app",
  messagingSenderId: "46361986899",
  appId: "1:46361986899:web:7d297c25fa85b47d0483a6",
};

let app;
try {
  app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
} catch (error) {
  console.warn("Firebase initialization failed (probably missing API key).");
  app = null as any;
}

let auth: any = {} as any;
let db: any = {} as any;
let storage: any = {} as any;
let googleProvider: any = {} as any;

try {
  auth = app ? getAuth(app) : ({} as any);
  db = app ? getFirestore(app) : ({} as any);
  storage = app ? getStorage(app, 'gs://nihar-msg-app-1234.firebasestorage.app') : ({} as any);
  googleProvider = new GoogleAuthProvider();
} catch (error) {
  console.warn("Firebase services initialization failed (missing/invalid config).");
}

export { auth, db, storage, googleProvider };
export default app;
