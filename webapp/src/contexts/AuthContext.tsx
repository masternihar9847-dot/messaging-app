'use client';
import { createContext, useContext, useEffect, useState } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import { auth } from '@/lib/firebase';

interface AuthContextType {
  user: User | null;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType>({ user: null, loading: true });

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Prevent crash if Firebase is not initialized due to missing env variables
    if (!auth || Object.keys(auth).length === 0) {
      console.error("Firebase auth is not initialized. Please add Vercel Environment Variables.");
      setLoading(false);
      return () => {};
    }
    
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
    return unsub;
  }, []);

  if (!auth || Object.keys(auth).length === 0) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center', fontFamily: 'sans-serif', color: 'red' }}>
        <h2>Firebase Configuration Missing</h2>
        <p>The web app cannot connect to Firebase because the environment variables are not set in Vercel.</p>
        <p>Please go to your Vercel Project Settings &gt; Environment Variables and add your Firebase API keys, then redeploy.</p>
      </div>
    );
  }

  return <AuthContext.Provider value={{ user, loading }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
