'use client';
import { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useRouter } from 'next/navigation';
import { doc, getDoc, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import toast from 'react-hot-toast';
import { User, Calendar, AtSign, Loader2, LogOut } from 'lucide-react';
import { signOut } from 'firebase/auth';
import { auth } from '@/lib/firebase';

export default function SetupProfilePage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [checkingUsername, setCheckingUsername] = useState(false);
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'available' | 'taken'>('idle');
  
  const [formData, setFormData] = useState({
    fullName: '',
    username: '',
    dob: '',
  });

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login');
      return;
    }
    
    if (user) {
      const generatedUsername = user.email?.split('@')[0]?.replace(/[^a-zA-Z0-9_]/g, '_') || '';
      setFormData(prev => ({
        ...prev,
        fullName: prev.fullName || user.displayName || '',
        username: prev.username || generatedUsername.toLowerCase()
      }));

      // Fetch current profile to see if it already exists partially
      const userRef = doc(db, 'users', user.uid);
      getDoc(userRef).then(snap => {
        if (snap.exists()) {
          const data = snap.data();
          setFormData({
            fullName: data.displayUsername || user.displayName || '',
            username: data.username || generatedUsername.toLowerCase(),
            dob: data.dob || '',
          });
          // If profile is already fully complete, go to chat
          if (data.username && data.displayUsername && data.dob) {
            router.replace('/chat');
          }
        }
      });
    }
  }, [user, authLoading, router]);

  // Handle username check
  const checkUsername = async (val: string) => {
    const cleanVal = val.toLowerCase().replace(/[^a-zA-Z0-9_]/g, '');
    setFormData(prev => ({ ...prev, username: cleanVal }));
    
    if (cleanVal.length < 3) {
      setUsernameStatus('idle');
      return;
    }

    setCheckingUsername(true);
    try {
      const usernameRef = doc(db, 'usernames', cleanVal);
      const usernameSnap = await getDoc(usernameRef);
      
      if (usernameSnap.exists()) {
        const ownerUid = usernameSnap.data().uid;
        if (ownerUid === user?.uid) {
          setUsernameStatus('available'); // already owned by current user
        } else {
          setUsernameStatus('taken');
        }
      } else {
        setUsernameStatus('available');
      }
    } catch (err) {
      console.error(err);
    } finally {
      setCheckingUsername(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    if (!formData.fullName.trim() || !formData.username.trim() || !formData.dob) {
      return toast.error('Please fill in all fields');
    }

    if (usernameStatus === 'taken') {
      return toast.error('Username is already taken');
    }

    setLoading(true);
    try {
      const usernameLower = formData.username.toLowerCase();
      const userRef = doc(db, 'users', user.uid);
      const usernameRef = doc(db, 'usernames', usernameLower);
      
      const userSnap = await getDoc(userRef);
      const oldUsername = userSnap.exists() ? userSnap.data().username : null;

      await Promise.all([
        // Update user profile
        setDoc(userRef, {
          uid: user.uid,
          email: user.email || '',
          username: usernameLower,
          displayUsername: formData.fullName.trim(),
          dob: formData.dob,
          photoURL: user.photoURL || '',
          publicKey: userSnap.exists() ? (userSnap.data().publicKey || '') : '',
          createdAt: userSnap.exists() ? (userSnap.data().createdAt || serverTimestamp()) : serverTimestamp(),
          updatedAt: serverTimestamp(),
        }, { merge: true }),

        // Register username index
        setDoc(usernameRef, {
          uid: user.uid,
          d: formData.fullName.trim(),
        }),

        // If username changed, delete the old username doc
        oldUsername && oldUsername !== usernameLower ? deleteDoc(doc(db, 'usernames', oldUsername)) : Promise.resolve(),
      ]);

      toast.success('Profile setup completed! ✨');
      router.replace('/chat');
    } catch (err: any) {
      console.error(err);
      toast.error(`Setup failed: ${err.message || 'Unknown error'}`);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      router.replace('/login');
    } catch (err) {
      toast.error('Failed to log out');
    }
  };

  if (authLoading) {
    return (
      <div style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center', background: 'var(--background)' }}>
        <Loader2 size={40} color="#0095f6" className="animate-spin" />
      </div>
    );
  }

  return (
    <div className="auth-page" style={{ background: 'var(--background)', color: 'var(--foreground)', minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div className="auth-card glass-panel animate-enter" style={{ width: '100%', maxWidth: 450, padding: 36, borderRadius: 28, border: '1px solid rgba(255,255,255,0.08)', backdropFilter: 'blur(20px)', background: 'rgba(18, 18, 18, 0.7)' }}>
        
        <div className="animate-enter-1" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: 28 }}>
          <div style={{ width: 60, height: 60, background: 'linear-gradient(135deg, #a855f7 0%, #3b82f6 100%)', borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16, boxShadow: '0 8px 20px rgba(168, 85, 247, 0.3)' }}>
            <User size={30} color="#fff" />
          </div>
          <h1 style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.5px', background: 'linear-gradient(135deg, #fff 50%, #a855f7 100%)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>Complete Your Profile</h1>
          <p style={{ color: 'var(--ig-text-secondary)', textAlign: 'center', fontSize: 14, marginTop: 4 }}>Please enter a few details to get started with SecureChat.</p>
        </div>

        <form onSubmit={handleSubmit} className="animate-enter-2" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--ig-text-secondary)', marginLeft: 4 }}>Full Name</label>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <User size={18} color="rgba(255,255,255,0.4)" style={{ position: 'absolute', left: 16 }} />
              <input 
                type="text" 
                placeholder="e.g. John Doe" 
                value={formData.fullName}
                onChange={(e) => setFormData({...formData, fullName: e.target.value})}
                className="smooth-input"
                style={{ padding: '14px 16px 14px 46px', width: '100%', borderRadius: 14, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.05)', color: 'white', fontSize: 15, outline: 'none' }}
              />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--ig-text-secondary)', marginLeft: 4 }}>Username</label>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <AtSign size={18} color="rgba(255,255,255,0.4)" style={{ position: 'absolute', left: 16 }} />
              <input 
                type="text" 
                placeholder="e.g. johndoe" 
                value={formData.username}
                onChange={(e) => checkUsername(e.target.value)}
                className="smooth-input"
                style={{ padding: '14px 16px 14px 46px', width: '100%', borderRadius: 14, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.05)', color: 'white', fontSize: 15, outline: 'none' }}
              />
              {checkingUsername && <Loader2 size={16} color="var(--ig-blue)" className="animate-spin" style={{ position: 'absolute', right: 16 }} />}
            </div>
            {formData.username.length >= 3 && !checkingUsername && (
              <span style={{ fontSize: 12, marginLeft: 4, color: usernameStatus === 'available' ? '#22c55e' : usernameStatus === 'taken' ? 'var(--ig-red)' : 'var(--ig-text-secondary)' }}>
                {usernameStatus === 'available' ? '✓ Username is available' : usernameStatus === 'taken' ? '✗ Username is already taken' : ''}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--ig-text-secondary)', marginLeft: 4 }}>Date of Birth</label>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Calendar size={18} color="rgba(255,255,255,0.4)" style={{ position: 'absolute', left: 16 }} />
              <input 
                type="date" 
                value={formData.dob}
                onChange={(e) => setFormData({...formData, dob: e.target.value})}
                className="smooth-input"
                style={{ padding: '14px 16px 14px 46px', width: '100%', borderRadius: 14, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.05)', color: 'white', fontSize: 15, outline: 'none', colorScheme: 'dark' }}
              />
            </div>
          </div>

          <button 
            type="submit" 
            disabled={loading || checkingUsername || usernameStatus === 'taken'}
            style={{ 
              background: 'linear-gradient(135deg, var(--ig-blue) 0%, #3b82f6 100%)', 
              color: 'white', 
              padding: '16px', 
              borderRadius: 14, 
              border: 'none', 
              fontWeight: 700, 
              fontSize: 16, 
              marginTop: 12, 
              opacity: (loading || checkingUsername || usernameStatus === 'taken') ? 0.6 : 1, 
              cursor: (loading || checkingUsername || usernameStatus === 'taken') ? 'not-allowed' : 'pointer', 
              transition: 'all 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
              boxShadow: '0 4px 12px rgba(0, 149, 246, 0.2)'
            }}
          >
            {loading ? 'Completing Setup...' : 'Finish Setup ✨'}
          </button>
        </form>

        <div className="animate-enter-3" style={{ display: 'flex', justifyContent: 'center', marginTop: 24 }}>
          <button 
            onClick={handleLogout} 
            style={{ background: 'none', border: 'none', color: 'var(--ig-text-secondary)', display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 14 }}
          >
            <LogOut size={16} />
            <span>Cancel and Sign Out</span>
          </button>
        </div>

      </div>
    </div>
  );
}
