'use client';
import { useState } from 'react';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { doc, setDoc, getDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { MessageSquare } from 'lucide-react';
import Link from 'next/link';

export default function SignUpPage() {
  const [formData, setFormData] = useState({
    fullName: '',
    username: '',
    dob: '',
    email: '',
    password: ''
  });
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.fullName || !formData.username || !formData.dob || !formData.email || !formData.password) {
      return toast.error('Please fill in all fields');
    }

    setLoading(true);
    try {
      // Check if username is already taken
      const usernameRef = doc(db, 'usernames', formData.username.toLowerCase());
      const usernameSnap = await getDoc(usernameRef);
      if (usernameSnap.exists()) {
        toast.error('Username is already taken');
        setLoading(false);
        return;
      }

      // Create auth user
      const result = await createUserWithEmailAndPassword(auth, formData.email, formData.password);
      
      // Create Firestore profile
      const userRef = doc(db, 'users', result.user.uid);
      await Promise.all([
        setDoc(userRef, {
          uid: result.user.uid,
          email: formData.email,
          username: formData.username.toLowerCase(),
          displayUsername: formData.fullName,
          dob: formData.dob,
          photoURL: '',
          publicKey: '',
          createdAt: serverTimestamp(),
        }),
        setDoc(usernameRef, {
          uid: result.user.uid,
          d: formData.fullName,
        }),
      ]);

      toast.success('Account created successfully! 🚀');
      router.replace('/chat');
    } catch (err: any) {
      console.error(err);
      toast.error(`Sign up failed: ${err.message || 'Unknown error'}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page" style={{ background: 'var(--background)', color: 'var(--foreground)', height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div className="auth-card glass-panel animate-enter" style={{ width: '100%', maxWidth: 400, padding: 32, borderRadius: 24, border: '1px solid rgba(255,255,255,0.1)' }}>
        <div className="animate-enter-1" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: 32 }}>
          <div style={{ width: 64, height: 64, background: 'var(--ig-blue)', borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
            <MessageSquare size={32} color="#fff" strokeWidth={2.5} />
          </div>
          <h1 style={{ fontSize: 24, fontWeight: 800, letterSpacing: '-0.5px' }}>Create Account</h1>
          <p style={{ color: 'var(--ig-text-secondary)' }}>Sign up to connect with friends.</p>
        </div>

        <form onSubmit={handleSignUp} className="animate-enter-2" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <input 
            type="text" 
            placeholder="Full Name" 
            value={formData.fullName}
            onChange={(e) => setFormData({...formData, fullName: e.target.value})}
            className="smooth-input"
            style={{ padding: '14px 16px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.05)', color: 'white' }}
          />
          <input 
            type="text" 
            placeholder="Username" 
            value={formData.username}
            onChange={(e) => setFormData({...formData, username: e.target.value.replace(/[^a-zA-Z0-9_]/g, '')})}
            className="smooth-input"
            style={{ padding: '14px 16px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.05)', color: 'white' }}
          />
          <input 
            type="date" 
            placeholder="Date of Birth" 
            value={formData.dob}
            onChange={(e) => setFormData({...formData, dob: e.target.value})}
            className="smooth-input"
            style={{ padding: '14px 16px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.05)', color: 'white', colorScheme: 'dark' }}
          />
          <input 
            type="email" 
            placeholder="Email Address" 
            value={formData.email}
            onChange={(e) => setFormData({...formData, email: e.target.value})}
            className="smooth-input"
            style={{ padding: '14px 16px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.05)', color: 'white' }}
          />
          <input 
            type="password" 
            placeholder="Password" 
            value={formData.password}
            onChange={(e) => setFormData({...formData, password: e.target.value})}
            className="smooth-input"
            style={{ padding: '14px 16px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.05)', color: 'white' }}
          />
          
          <button 
            type="submit" 
            disabled={loading}
            className="premium-hover"
            style={{ background: 'var(--ig-blue)', color: 'white', padding: '14px', borderRadius: 12, border: 'none', fontWeight: 600, marginTop: 8, opacity: loading ? 0.7 : 1, cursor: loading ? 'not-allowed' : 'pointer', transition: 'all 0.3s' }}
          >
            {loading ? 'Creating Account...' : 'Sign Up'}
          </button>
        </form>

        <div className="animate-enter-3" style={{ textAlign: 'center', marginTop: 24, fontSize: 14 }}>
          <span style={{ color: 'var(--ig-text-secondary)' }}>Already have an account? </span>
          <Link href="/login" style={{ color: 'var(--ig-blue)', fontWeight: 600, textDecoration: 'none' }}>Log in</Link>
        </div>
      </div>
    </div>
  );
}
