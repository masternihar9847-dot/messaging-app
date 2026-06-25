'use client';
import { useState, useEffect } from 'react';
import { signInWithPopup, signInWithRedirect, getRedirectResult, signInWithEmailAndPassword } from 'firebase/auth';
import { doc, setDoc, getDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db, googleProvider } from '@/lib/firebase';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { MessageSquare, Lock, Shield } from 'lucide-react';
import Link from 'next/link';

export default function LoginPage() {
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const router = useRouter();

  // Handle redirect result on page load
  useEffect(() => {
    const handleRedirectResult = async () => {
      try {
        const result = await getRedirectResult(auth);
        if (result?.user) {
          setLoading(true);
          const needsSetup = await createUserProfile(result.user);
          if (needsSetup) {
            router.replace('/setup-profile');
          } else {
            router.replace('/chat');
          }
        }
      } catch (err: unknown) {
        const code = (err as { code?: string }).code;
        const message = (err as { message?: string }).message;
        console.error('Redirect sign-in error:', code, message, err);
        if (code !== 'auth/popup-closed-by-user') {
          toast.error(`Sign-in failed: ${code || message || 'Unknown error'}`);
        }
      } finally {
        setLoading(false);
      }
    };
    handleRedirectResult();
  }, [router]);

  const createUserProfile = async (user: any): Promise<boolean> => {
    const userRef = doc(db, 'users', user.uid);
    const userSnap = await getDoc(userRef);

    if (!userSnap.exists()) {
      const username = user.email?.split('@')[0]?.replace(/[^a-zA-Z0-9_]/g, '_') || 'user';
      await Promise.all([
        setDoc(userRef, {
          uid: user.uid,
          email: user.email,
          username: username.toLowerCase(),
          displayUsername: user.displayName || username,
          photoURL: user.photoURL || '',
          publicKey: '',
          createdAt: serverTimestamp(),
        }),
        setDoc(doc(db, 'usernames', username.toLowerCase()), {
          uid: user.uid,
          d: user.displayName || username,
        }),
      ]);
      toast.success('Welcome to SecureChat! 🔐');
      return true; // Is new/incomplete profile (missing DOB)
    } else {
      const data = userSnap.data();
      if (!data.dob || !data.username || !data.displayUsername) {
        return true; // Profile is incomplete
      }
      toast.success('Welcome back! 🔐');
      return false; // Profile complete
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    try {
      // Try popup first
      const result = await signInWithPopup(auth, googleProvider);
      const needsSetup = await createUserProfile(result.user);
      if (needsSetup) {
        router.replace('/setup-profile');
      } else {
        router.replace('/chat');
      }
    } catch (err: unknown) {
      const code = (err as { code?: string }).code;
      const message = (err as { message?: string }).message;
      console.error('Google sign-in error:', code, message, err);

      // If popup blocked or failed, try redirect method
      if (code === 'auth/popup-blocked' || code === 'auth/popup-closed-by-user') {
        toast.error('Popup blocked. Trying redirect...');
        try {
          await signInWithRedirect(auth, googleProvider);
          return; // Page will redirect
        } catch (redirectErr) {
          console.error('Redirect also failed:', redirectErr);
        }
      } else if (code === 'auth/unauthorized-domain') {
        toast.error('This domain is not authorized. Add it in Firebase Console → Authentication → Authorized domains.');
      } else {
        toast.error(`Sign-in failed: ${code || message || 'Unknown error'}`);
      }
      setLoading(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return toast.error('Please enter email and password');
    setLoading(true);
    try {
      const result = await signInWithEmailAndPassword(auth, email, password);
      const userRef = doc(db, 'users', result.user.uid);
      const userSnap = await getDoc(userRef);
      
      if (userSnap.exists()) {
        const data = userSnap.data();
        if (!data.dob || !data.username || !data.displayUsername) {
          router.replace('/setup-profile');
        } else {
          router.replace('/chat');
        }
      } else {
        router.replace('/setup-profile');
      }
    } catch (err: any) {
      console.error(err);
      toast.error('Invalid email or password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page" style={{ background: 'var(--background)', color: 'var(--foreground)', height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div className="auth-card glass-panel animate-enter" style={{ width: '100%', maxWidth: 400, padding: 32, borderRadius: 24, border: '1px solid rgba(255,255,255,0.1)' }}>
        <div className="auth-logo animate-enter-1">
          <div className="auth-logo-icon" style={{ background: 'var(--ig-blue)', borderRadius: 16, padding: 16, marginBottom: 16, display: 'inline-flex' }}>
            <MessageSquare size={36} color="#fff" strokeWidth={2.5} />
          </div>
          <h1 style={{ fontSize: '2.5rem', marginBottom: '8px', fontWeight: 800, letterSpacing: '-1px' }}>SecureChat</h1>
          <p style={{ color: 'var(--ig-text-secondary)', fontSize: '1rem', letterSpacing: '0.5px' }}>
            Next-Gen Encrypted Messaging
          </p>
        </div>

        <div className="animate-enter-2" style={{ display: 'flex', flexDirection: 'column', gap: 24, marginTop: 40 }}>
          <button
            className="btn btn-google premium-hover"
            onClick={handleGoogleSignIn}
            disabled={loading}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 16,
              cursor: 'pointer',
              border: '1px solid rgba(255,255,255,0.1)',
              background: 'rgba(255,255,255,0.05)',
              color: 'white',
              width: '100%',
              fontSize: '1.05rem',
              padding: '14px',
              borderRadius: 12,
              transition: 'all 0.3s cubic-bezier(0.16, 1, 0.3, 1)'
            }}
          >
            {loading ? (
              <>
                <div className="spinner" style={{ width: 22, height: 22, borderTopColor: '#fff' }} />
                <span>Verifying...</span>
              </>
            ) : (
              <>
                <svg width="24" height="24" viewBox="0 0 48 48">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
                </svg>
                <span>Continue with Google</span>
              </>
            )}
          </button>

          <form onSubmit={handleEmailLogin} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <input 
              type="email" 
              placeholder="Email Address" 
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="smooth-input"
              style={{ padding: '14px 16px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.05)', color: 'white' }}
            />
            <input 
              type="password" 
              placeholder="Password" 
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="smooth-input"
              style={{ padding: '14px 16px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.05)', color: 'white' }}
            />
            <button 
              type="submit" 
              disabled={loading}
              className="premium-hover"
              style={{ background: 'var(--ig-blue)', color: 'white', padding: '14px', borderRadius: 12, border: 'none', fontWeight: 600, marginTop: 8, opacity: loading ? 0.7 : 1, cursor: loading ? 'not-allowed' : 'pointer', transition: 'all 0.3s' }}
            >
              Log in
            </button>
          </form>

          <div className="animate-enter-3" style={{ textAlign: 'center', fontSize: 14 }}>
            <span style={{ color: 'var(--ig-text-secondary)' }}>Don't have an account? </span>
            <Link href="/signup" style={{ color: 'var(--ig-blue)', fontWeight: 600, textDecoration: 'none' }}>Sign up</Link>
          </div>

          <div className="animate-enter-4" style={{ display: 'flex', alignItems: 'center', gap: 16, opacity: 0.5, marginTop: 16 }}>
            <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.2)' }} />
            <span style={{ fontSize: '0.7rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 2 }}>
              Secure Infrastructure
            </span>
            <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.2)' }} />
          </div>

          <div className="animate-enter-5" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <div className="glass-panel" style={{ padding: '16px', borderRadius: 16, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)' }}>
              <Shield size={20} color="var(--ig-blue)" />
              <span style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--ig-text-secondary)' }}>Military Grade</span>
            </div>
            <div className="glass-panel" style={{ padding: '16px', borderRadius: 16, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)' }}>
              <Lock size={20} color="var(--ig-blue)" />
              <span style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--ig-text-secondary)' }}>Zero Knowledge</span>
            </div>
          </div>
        </div>

        <div className="animate-enter-5" style={{ marginTop: 40, opacity: 0.6, textAlign: 'center' }}>
          <p style={{ fontSize: '0.8rem', color: 'var(--ig-text-secondary)' }}>By continuing, you agree to our terms and privacy policy.</p>
        </div>
      </div>
    </div>
  );
}

