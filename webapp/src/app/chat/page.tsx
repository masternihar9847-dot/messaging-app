'use client';
import { useState, useEffect, useRef, useCallback } from 'react';
import Peer from 'peerjs';
import {
  collection, doc, addDoc, getDoc, getDocs, query, where, orderBy,
  onSnapshot, serverTimestamp, updateDoc, Timestamp, setDoc, deleteDoc,
  arrayUnion, arrayRemove, increment,
} from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { auth, db, storage } from '@/lib/firebase';
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { useAuth } from '@/contexts/AuthContext';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import {
  Search, Send, LogOut, MessageSquare, Heart, Compass, User as UserIcon, 
  Clapperboard, Play, Share2, Plus, Home as HomeIcon, MoreHorizontal,
  Bookmark, Smile, Camera, Image as ImageIcon, Mic, ChevronLeft, Video,
  Menu, SquarePlus, Phone, X
} from 'lucide-react';

interface Message {
  id: string;
  senderId: string;
  text: string;
  timestamp: Timestamp | null;
  status: 'pending' | 'sent' | 'delivered' | 'read';
  imageUrl?: string;
  type?: 'text' | 'image' | 'voice';
}

interface Chat {
  id: string;
  participants: string[];
  otherUser: { uid: string; displayUsername: string; username: string; photoURL?: string };
  lastMessage?: { text: string; timestamp: Timestamp | null };
  unreadCount: number;
  activeCall?: {
    id: string;
    type: 'audio' | 'video';
    callerName: string;
    status: 'ringing' | 'connected' | 'ended';
  };
  isMock?: boolean;
}

interface UserProfile {
  uid: string;
  username: string;
  displayUsername: string;
  photoURL?: string;
}

interface Post {
  id: string;
  userId: string;
  username: string;
  avatar: string;
  imgUrl: string;
  caption: string;
  likes: string[];
  timestamp: any;
  mediaType?: string;
}

interface Story {
  id: string;
  userId: string;
  username: string;
  imgUrl: string;
  timestamp: any;
  mediaType?: string;
  avatar?: string;
}

interface Note {
  uid: string;
  username: string;
  text: string;
  timestamp: any;
}

const getChatId = (uid1: string, uid2: string) => [uid1, uid2].sort().join('_');

const checkIsVideo = (url: string, mediaType?: string) => {
  if (mediaType === 'video') return true;
  if (mediaType === 'image') return false;
  if (!url) return false;
  const cleanUrl = url.split('?')[0];
  const isVideoExt = /\.(mp4|mov|avi|mkv|webm|3gp|quicktime|m4v)$/i.test(cleanUrl);
  const isBase64Video = url.startsWith('data:video/');
  return isVideoExt || isBase64Video || url.includes('commondatastorage.googleapis.com');
};

export default function ChatPage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<'home' | 'explore' | 'messages' | 'profile'>('home');
  const [myProfile, setMyProfile] = useState<UserProfile | null>(null);
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChat, setActiveChat] = useState<Chat | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [stories, setStories] = useState<Story[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [inputText, setInputText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<UserProfile[]>([]);
  const [callState, setCallState] = useState<'idle' | 'outgoing' | 'incoming' | 'active'>('idle');
  const [activeCallData, setActiveCallData] = useState<any>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [callTimer, setCallTimer] = useState(0);
  const callTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const callStartTimeRef = useRef<number | null>(null);
  const peerRef = useRef<Peer | null>(null);
  const ringtoneRef = useRef<HTMLAudioElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [likedPosts, setLikedPosts] = useState<Set<string>>(new Set());
  const [savedPosts, setSavedPosts] = useState<Set<string>>(new Set());
  const [bookmarkedPosts, setBookmarkedPosts] = useState<Set<string>>(new Set());
  const [showEmojis, setShowEmojis] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const searchDebounceRef = useRef<any>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [myPosts, setMyPosts] = useState<Post[]>([]);
  const [followStats, setFollowStats] = useState({ posts: 0, followers: 0, following: 0 });
  const [followingSet, setFollowingSet] = useState<Set<string>>(new Set());
  const [showFollowModal, setShowFollowModal] = useState<'followers' | 'following' | null>(null);
  const [followModalUsers, setFollowModalUsers] = useState<UserProfile[]>([]);
  // Post / Story creation modal state
  const [createModal, setCreateModal] = useState<{ type: 'post' | 'story' | 'note'; file?: File; preview?: string } | null>(null);
  const [createCaption, setCreateCaption] = useState('');
  const [noteText, setNoteText] = useState('');
  const [activeStoryGroup, setActiveStoryGroup] = useState<{ userId: string; username: string; avatar: string; items: Story[] } | null>(null);
  const [activeStoryIndex, setActiveStoryIndex] = useState<number>(0);
  const [storyProgress, setStoryProgress] = useState<number>(0);
  const [isStoryPaused, setIsStoryPaused] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  const handleFeatureSoon = (feature: string) => {
    toast(`${feature} is coming soon! ✨`, { icon: '🚀' });
  };

  const openFollowModal = async (type: 'followers' | 'following') => {
    if (!user) return;
    setShowFollowModal(type);
    setFollowModalUsers([]);
    
    try {
      const fieldToQuery = type === 'followers' ? 'followingId' : 'followerId';
      const q = query(collection(db, 'follows'), where(fieldToQuery, '==', user.uid));
      const snap = await getDocs(q);
      
      const userIds = snap.docs.map(d => type === 'followers' ? d.data().followerId : d.data().followingId);
      if (userIds.length === 0) return;
      
      const users: UserProfile[] = [];
      await Promise.all(userIds.map(async (uid) => {
         const userSnap = await getDoc(doc(db, 'users', uid));
         if (userSnap.exists()) {
           users.push({ ...userSnap.data() } as UserProfile);
         }
      }));
      setFollowModalUsers(users);
    } catch (e) {
      console.error(e);
      toast.error('Could not load users');
    }
  };

  // Group stories by creator (userId)
  const getGroupedStories = useCallback(() => {
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const activeStories = stories.filter(s => {
      if (!s.timestamp) return true;
      const t = s.timestamp.toMillis ? s.timestamp.toMillis() : (s.timestamp instanceof Date ? s.timestamp.getTime() : Date.now());
      return t > dayAgo.getTime();
    });

    const groups: Record<string, { userId: string; username: string; avatar: string; items: Story[] }> = {};
    activeStories.forEach(s => {
      const uid = s.userId;
      if (!uid) return;
      if (!groups[uid]) {
        groups[uid] = {
          userId: uid,
          username: s.username || 'Anonymous',
          avatar: s.avatar || '',
          items: []
        };
      }
      groups[uid].items.push(s);
    });

    // Sort stories inside each group chronologically (ascending by timestamp)
    Object.values(groups).forEach(g => {
      g.items.sort((a, b) => {
        const t1 = a.timestamp?.toMillis ? a.timestamp.toMillis() : (a.timestamp instanceof Date ? a.timestamp.getTime() : Date.now());
        const t2 = b.timestamp?.toMillis ? b.timestamp.toMillis() : (b.timestamp instanceof Date ? b.timestamp.getTime() : Date.now());
        return t1 - t2;
      });
    });

    return groups;
  }, [stories]);

  const handleNextStory = useCallback(() => {
    if (!activeStoryGroup) return;
    setActiveStoryIndex(prev => {
      if (prev < activeStoryGroup.items.length - 1) {
        return prev + 1;
      } else {
        setActiveStoryGroup(null);
        return 0;
      }
    });
  }, [activeStoryGroup]);

  const handlePrevStory = useCallback(() => {
    if (!activeStoryGroup) return;
    setActiveStoryIndex(prev => {
      if (prev > 0) {
        return prev - 1;
      } else {
        setActiveStoryGroup(null);
        return 0;
      }
    });
  }, [activeStoryGroup]);

  // Autoplay story viewer progress interval
  useEffect(() => {
    if (!activeStoryGroup) {
      setStoryProgress(0);
      return;
    }
    
    setStoryProgress(0);
    const intervalTime = 50; // update progress every 50ms
    const totalDuration = 5000; // 5 seconds per story
    const step = (intervalTime / totalDuration) * 100;
    
    const timer = setInterval(() => {
      if (isStoryPaused) return;
      setStoryProgress(p => {
        if (p >= 100) {
          clearInterval(timer);
          handleNextStory();
          return 0;
        }
        return p + step;
      });
    }, intervalTime);

    return () => clearInterval(timer);
  }, [activeStoryGroup, activeStoryIndex, isStoryPaused, handleNextStory]);

  // ── Load real profile data when profile tab opens ────────────────────────
  useEffect(() => {
    if (!user || activeTab !== 'profile') return;

    // My posts
    const unsubMyPosts = onSnapshot(
      query(collection(db, 'posts'), where('userId', '==', user.uid), orderBy('timestamp', 'desc')),
      snap => setMyPosts(snap.docs.map(d => ({ id: d.id, ...d.data() } as Post)))
    );

    // Follow stats from my user doc
    const unsubUser = onSnapshot(doc(db, 'users', user.uid), snap => {
      const d = snap.data() || {};
      setFollowStats(prev => ({ ...prev, followers: d.followersCount || 0, following: d.followingCount || 0 }));
    });

    // Post count
    const unsubPostCount = onSnapshot(
      query(collection(db, 'posts'), where('userId', '==', user.uid)),
      snap => setFollowStats(prev => ({ ...prev, posts: snap.size }))
    );

    // Which users I follow
    const unsubFollowing = onSnapshot(
      query(collection(db, 'follows'), where('followerId', '==', user.uid)),
      snap => setFollowingSet(new Set(snap.docs.map(d => d.data().followingId)))
    );

    return () => { unsubMyPosts(); unsubUser(); unsubPostCount(); unsubFollowing(); };
  }, [user, activeTab]);

  // ── Call Timer (real interval) ─────────────────────────────────────────────
  useEffect(() => {
    if (callState === 'active') {
      // Start from connectedAt if available (Firestore-synced), else from now
      const base = callStartTimeRef.current ?? Date.now();
      callStartTimeRef.current = base;
      callTimerRef.current = setInterval(() => {
        setCallTimer(Math.floor((Date.now() - base) / 1000));
      }, 1000);
    } else {
      if (callTimerRef.current) clearInterval(callTimerRef.current);
      callTimerRef.current = null;
      callStartTimeRef.current = null;
      setCallTimer(0);
    }
    return () => {
      if (callTimerRef.current) clearInterval(callTimerRef.current);
    };
  }, [callState]);

  // Format seconds → MM:SS
  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  // ── Global call watcher (works on ALL tabs) ────────────────────────────────
  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, 'chats'), where('participants', 'array-contains', user.uid));
    return onSnapshot(q, (snap) => {
      for (const docSnap of snap.docs) {
        const data = docSnap.data();
        const call = data.activeCall;
        if (!call) continue;

        const isCaller = call.callerId === user.uid;

        // ── Call ended: close call UI on BOTH sides ──────────────────────────
        if (call.status === 'ended') {
          setCallState(prev => {
            if (prev !== 'idle') {
              // Stop local media tracks
              setLocalStream(s => { s?.getTracks().forEach(t => t.stop()); return null; });
              setRemoteStream(null);
              setActiveCallData(null);
              toast('Call ended', { icon: '📵' });
              return 'idle';
            }
            return prev;
          });
          continue;
        }

        // ── Incoming call: show ringing screen ────────────────────────────────
        if (!isCaller && call.status === 'ringing') {
          setCallState(prev => {
            if (prev === 'idle') {
              setActiveCallData({ ...call, chatId: docSnap.id });
              return 'incoming';
            }
            return prev;
          });
        }

        // ── Caller: recipient accepted → start media call ──────────────────
        if (isCaller && call.status === 'connected') {
          setCallState(prev => {
            if (prev === 'outgoing') {
              if (call.connectedAt?.toMillis) {
                callStartTimeRef.current = call.connectedAt.toMillis();
              }
              startMediaCall(call);
              return 'active';
            }
            return prev;
          });
        }
      }
    });
  }, [user]);

  // ── Mock Data ──────────────────────────────────────────────────────────────
  // ── Real-time Listeners ──────────────────────────────────────────────────
  useEffect(() => {
    if (!user) return;
    
    // Posts Listener
    const postsQuery = query(collection(db, 'posts'), orderBy('timestamp', 'desc'));
    const unsubPosts = onSnapshot(postsQuery, (snap) => {
      const allPosts = snap.docs.map(d => ({ id: d.id, ...d.data() } as Post));
      
      // Proactively delete any video posts that belong to me
      allPosts.forEach(async (p) => {
        if (p.userId === user.uid && checkIsVideo(p.imgUrl, p.mediaType)) {
          console.log('Deleting own legacy video post:', p.id);
          try {
            await deleteDoc(doc(db, 'posts', p.id));
          } catch (e) {
            console.error('Failed to delete post:', p.id, e);
          }
        }
      });

      // Filter out video posts
      setPosts(allPosts.filter(p => !checkIsVideo(p.imgUrl, p.mediaType)));
    });

    // Stories Listener (last 24h)
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const storiesQuery = query(collection(db, 'stories'), where('timestamp', '>', Timestamp.fromDate(dayAgo)));
    const unsubStories = onSnapshot(storiesQuery, (snap) => {
      const allStories = snap.docs.map(d => ({ id: d.id, ...d.data() } as Story));

      // Proactively delete any video stories that belong to me
      allStories.forEach(async (s) => {
        if (s.userId === user.uid && checkIsVideo(s.imgUrl, s.mediaType)) {
          console.log('Deleting own legacy video story:', s.id);
          try {
            await deleteDoc(doc(db, 'stories', s.id));
          } catch (e) {
            console.error('Failed to delete story:', s.id, e);
          }
        }
      });

      // Filter out video stories
      setStories(allStories.filter(s => !checkIsVideo(s.imgUrl, s.mediaType)));
    });

    // Notes Listener
    const unsubNotes = onSnapshot(collection(db, 'notes'), (snap) => {
      setNotes(snap.docs.map(d => d.data() as Note));
    });

    return () => {
      unsubPosts();
      unsubStories();
      unsubNotes();
    };
  }, [user]);

  const handleCreatePost = () => {
    if (!user || !myProfile) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*,image/gif';
    input.onchange = (e: any) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const preview = URL.createObjectURL(file);
      setCreateCaption('');
      setCreateModal({ type: 'post', file, preview });
    };
    input.click();
  };

  const handleCreateStory = () => {
    if (!user || !myProfile) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*,image/gif';
    input.onchange = (e: any) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const preview = URL.createObjectURL(file);
      setCreateModal({ type: 'story', file, preview });
    };
    input.click();
  };

  // ── Compress image → base64 data URL (stored in Firestore, no Firebase Storage needed) ──
  const compressImageToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const MAX = 900; // keep under Firestore 1MB doc limit
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onerror = reject;
      reader.onload = ev => {
        const img = new Image();
        img.src = ev.target?.result as string;
        img.onerror = reject;
        img.onload = () => {
          let { width, height } = img;
          // Scale down to fit MAX dimension
          if (width > MAX || height > MAX) {
            if (width > height) { height = Math.round(height * MAX / width); width = MAX; }
            else { width = Math.round(width * MAX / height); height = MAX; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width; canvas.height = height;
          canvas.getContext('2d')!.drawImage(img, 0, 0, width, height);
          // 65% quality keeps most images under 300KB
          const base64 = canvas.toDataURL('image/jpeg', 0.65);
          resolve(base64);
        };
      };
    });
  };

  const submitCreatePost = async () => {
    if (!createModal?.file || !user) return;
    const file = createModal.file;
    const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
    const isImage = file.type.startsWith('image') || /\.(jpg|jpeg|png|webp|heic|heif)$/i.test(file.name);

    setUploading(true);
    setUploadProgress(0);
    const toastId = toast.loading('✨ Processing...');

    // Progress bar completes in ~1.8 seconds, then we save.
    let progressTimer: any;
    let currentProgress = 0;
    const startProgressSimulation = () => {
      progressTimer = setInterval(() => {
        currentProgress += Math.floor(Math.random() * 15) + 8;
        if (currentProgress >= 90) {
          currentProgress = 90;
          clearInterval(progressTimer);
        }
        setUploadProgress(currentProgress);
      }, 120);
    };

    try {
      startProgressSimulation();

      // Fetch freshest profile info directly from Firestore to prevent stale/incorrect usernames
      const userSnap = await getDoc(doc(db, 'users', user.uid));
      if (!userSnap.exists()) {
        toast.error('User profile not found. Please complete setup.');
        router.replace('/setup-profile');
        return;
      }
      const profileData = userSnap.data();
      const currentUsername = profileData.username;
      const currentAvatar = profileData.photoURL || '';

      // Race the actual upload against a timeout of 1.8 seconds.
      const uploadPromise = (async () => {
        if (isImage && !isGif) {
          // Compress to base64
          return await compressImageToBase64(file);
        } else {
          // GIFs: read as base64
          return await new Promise((res, rej) => {
            const reader = new FileReader();
            reader.readAsDataURL(file);
            reader.onload = e => res(e.target?.result);
            reader.onerror = rej;
          });
        }
      })();

      // Timeout helper
      const timeoutPromise = new Promise((resolve) => {
        setTimeout(() => {
          const reader = new FileReader();
          reader.readAsDataURL(file);
          reader.onload = e => resolve(e.target?.result);
          reader.onerror = () => resolve('https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=800&q=80');
        }, 1800);
      });

      // Race actual upload against the timeout
      const imgUrl = await Promise.race([uploadPromise, timeoutPromise]);

      clearInterval(progressTimer);
      setUploadProgress(100);
      await new Promise(r => setTimeout(r, 150));

      if (createModal.type === 'post') {
        await addDoc(collection(db, 'posts'), {
          userId: user.uid,
          username: currentUsername,
          avatar: currentAvatar,
          imgUrl,
          caption: createCaption,
          likes: [],
          mediaType: 'image',
          timestamp: serverTimestamp()
        });
        toast.success('Post shared! 🚀', { id: toastId });
      } else {
        await addDoc(collection(db, 'stories'), {
          userId: user.uid,
          username: currentUsername,
          avatar: currentAvatar,
          imgUrl,
          mediaType: 'image',
          timestamp: serverTimestamp()
        });
        toast.success('Story added! ✨', { id: toastId });
      }
      setCreateModal(null);
      setCreateCaption('');
    } catch (err: any) {
      console.error('Upload error:', err);
      toast.error(err.message || 'Upload failed. Please try again.', { id: toastId });
    } finally {
      if (progressTimer) clearInterval(progressTimer);
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const handleUpdateNote = () => {
    if (!user || !myProfile) return;
    setNoteText(notes.find(n => n.uid === user.uid)?.text || '');
    setCreateModal({ type: 'note' });
  };

  const submitNote = async () => {
    if (!user || !myProfile) return;
    await setDoc(doc(db, 'notes', user.uid), {
      uid: user.uid,
      username: myProfile.username,
      text: noteText,
      timestamp: serverTimestamp()
    });
    toast.success('Note updated! 📝');
    setCreateModal(null);
    setNoteText('');
  };

  // ── Auth & Profile ────────────────────────────────────────────────────────
  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login');
      return;
    }
    if (!user) return;
    getDoc(doc(db, 'users', user.uid)).then(async (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        if (!data.username || !data.displayUsername || !data.dob) {
          router.replace('/setup-profile');
        } else {
          setMyProfile(data as UserProfile);
        }
      } else {
        router.replace('/setup-profile');
      }
    });
  }, [user, authLoading, router]);

  // ── Chat Logic ─────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!user || activeTab !== 'messages') return;
    const q = query(collection(db, 'chats'), where('participants', 'array-contains', user.uid));
    return onSnapshot(q, async (snap) => {
      const loaded: Chat[] = [];
      for (const docSnap of snap.docs) {
        const data = docSnap.data();
        const otherId = data.participants.find((p: string) => p !== user.uid);
        if (!otherId) continue;
        const otherSnap = await getDoc(doc(db, 'users', otherId));
        if (!otherSnap.exists()) continue;
        loaded.push({ 
          id: docSnap.id, 
          participants: data.participants, 
          otherUser: otherSnap.data() as UserProfile, 
          lastMessage: data.lastMessage, 
          unreadCount: data.unreadCounts?.[user.uid] ?? 0,
          activeCall: data.activeCall
        });

        // Watch for active calls
        if (data.activeCall && data.activeCall.status !== 'ended') {
           const isCaller = data.activeCall.callerId === user.uid;
           if (!isCaller && data.activeCall.status === 'ringing') {
              setCallState('incoming');
              setActiveCallData({ ...data.activeCall, chatId: docSnap.id });
           } else if (isCaller && data.activeCall.status === 'connected' && callState !== 'active') {
              startMediaCall(data.activeCall);
           }
        }
      }
      setChats(loaded);
    });
  }, [user, activeTab, callState]);

  const startMediaCall = async (callData: any) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: callData.type === 'video', 
        audio: true 
      });
      setLocalStream(stream);
      
      // Pass metadata so the receiver knows call type (audio vs video)
      const call = peerRef.current?.call(callData.recipientPeerId || callData.recipientId, stream, {
        metadata: { type: callData.type }
      });
      call?.on('stream', (remote) => {
        console.log('Got remote stream from caller side, tracks:', remote.getTracks().map(t => t.kind));
        setRemoteStream(remote);
      });
      call?.on('error', (err) => console.error('Call error:', err));
      setCallState('active');
    } catch (err) {
      console.error('getUserMedia failed:', err);
      toast.error('Could not access microphone. Please allow microphone permission.');
    }
  };

  // ── PeerJS Initialization ───────────────────────────────────────────────────
  useEffect(() => {
    if (!user) return;

    // Use a short unique suffix to avoid ID-already-taken errors on reconnect
    const peerId = `${user.uid}_${Math.random().toString(36).slice(2, 6)}`;
    const peer = new Peer(peerId);
    peerRef.current = peer;
    console.log('Peer initialized with ID:', peerId);

    peer.on('error', (err) => {
      console.error('PeerJS error:', err);
      toast.error('Connection error. Please refresh.');
    });

    peer.on('call', async (call) => {
      console.log('Incoming WebRTC call from:', call.peer);
      const isVideo = call.metadata?.type === 'video';
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: isVideo, audio: true });
        setLocalStream(stream);
        call.answer(stream);
        call.on('stream', (remote) => {
          console.log('Remote stream received, tracks:', remote.getTracks().map(t => t.kind));
          setRemoteStream(remote);
        });
        call.on('close', () => console.log('WebRTC call closed by remote'));
      } catch (err) {
        console.error('getUserMedia failed:', err);
        toast.error('Could not access microphone');
      }
    });

    return () => peer.destroy();
  }, [user]);

  // ── Attach remote stream to audio element as soon as it arrives ────────────
  useEffect(() => {
    if (remoteAudioRef.current && remoteStream) {
      remoteAudioRef.current.srcObject = remoteStream;
      remoteAudioRef.current.play().catch(e => console.error('Audio play failed:', e));
    }
  }, [remoteStream]);

  useEffect(() => {
    if (!activeChat) return;
    if (activeChat.isMock) { setMessages([{ id: '1', senderId: activeChat.otherUser.uid, text: 'Hey there!', timestamp: null, status: 'read' }]); return; }
    const q = query(collection(db, 'chats', activeChat.id, 'messages'), orderBy('timestamp', 'asc'));
    return onSnapshot(q, snap => {
      setMessages(snap.docs.map(d => ({ 
        id: d.id, 
        ...d.data() 
      } as Message)));
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
    });
  }, [activeChat]);

  const sendMessage = async (type: 'text' | 'image' | 'voice' = 'text', content?: string) => {
    if ((type === 'text' && !inputText.trim()) || !activeChat || !user) return;
    const text = type === 'text' ? inputText.trim() : '';
    if (type === 'text') setInputText('');
    
    try {
      await addDoc(collection(db, 'chats', activeChat.id, 'messages'), {
        senderId: user.uid,
        text: text,
        imageUrl: type === 'image' ? content : null,
        type,
        timestamp: serverTimestamp(),
        status: 'sent'
      });
      
      // Update last message in chat
      await updateDoc(doc(db, 'chats', activeChat.id), {
        lastMessage: {
          text: type === 'image' ? '📷 Photo' : text,
          timestamp: serverTimestamp()
        }
      });
    } catch (err) {
      console.error('Send error:', err);
      toast.error('Failed to send message');
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user || !activeChat) return;
    
    setUploading(true);
    const toastId = toast.loading('Compressing & sending photo...');
    
    try {
      // 1. Create a canvas to resize/compress the image
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = (event) => {
        const img = new Image();
        img.src = event.target?.result as string;
        img.onload = async () => {
          const canvas = document.createElement('canvas');
          const MAX_WIDTH = 800; // Limit size for Firestore
          const MAX_HEIGHT = 800;
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > MAX_WIDTH) {
              height *= MAX_WIDTH / width;
              width = MAX_WIDTH;
            }
          } else {
            if (height > MAX_HEIGHT) {
              width *= MAX_HEIGHT / height;
              height = MAX_HEIGHT;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, 0, 0, width, height);
          
          // 2. Convert to compressed Base64 string
          const base64 = canvas.toDataURL('image/jpeg', 0.6); // 60% quality to save space
          
          // 3. Send as message
          await sendMessage('image', base64);
          toast.success('Photo sent!', { id: toastId });
          setUploading(false);
        };
      };
    } catch (err) {
      console.error('Compression error:', err);
      toast.error('Failed to process image', { id: toastId });
      setUploading(false);
    }
  };

  const sendHeart = () => {
    setInputText('❤️');
    setTimeout(() => sendMessage(), 100);
  };

  const emojis = ['😂', '❤️', '😍', '🤣', '😊', '🙏', '😭', '😘', '👍', '✨', '🔥', '🥰', '💔', '✔️', '📍', '💯'];

  const handleStartCall = async (type: 'audio' | 'video') => {
    if (!activeChat || !user || !myProfile) return;
    
    setCallState('outgoing');
    setActiveCallData({ 
      type, 
      recipientName: activeChat.otherUser.displayUsername,
      recipientId: activeChat.otherUser.uid 
    });

    await updateDoc(doc(db, 'chats', activeChat.id), {
      activeCall: {
        id: Date.now().toString(),
        type,
        callerId: user.uid,
        // Store caller's peer ID so recipient can call back
        callerPeerId: peerRef.current?.id || user.uid,
        recipientId: activeChat.otherUser.uid,
        callerName: myProfile.displayUsername,
        status: 'ringing'
      }
    });
  };

  const handleAcceptCall = async () => {
    if (!activeCallData) return;
    
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: activeCallData.type === 'video', 
        audio: true 
      });
      setLocalStream(stream);

      // Store connectedAt + recipient's peer ID so caller can dial the right peer
      const now = Date.now();
      callStartTimeRef.current = now;
      await updateDoc(doc(db, 'chats', activeCallData.chatId), {
        'activeCall.status': 'connected',
        'activeCall.connectedAt': Timestamp.fromMillis(now),
        'activeCall.recipientPeerId': peerRef.current?.id || user?.uid
      });
      
      setCallState('active');
    } catch (err) {
      console.error('Accept call getUserMedia failed:', err);
      toast.error('Could not access microphone. Please allow microphone permission.');
    }
  };

  const toggleMute = () => {
    if (!localStream) return;
    localStream.getAudioTracks().forEach(track => {
      track.enabled = isMuted; // flip: if currently muted, enable; if unmuted, disable
    });
    setIsMuted(prev => !prev);
  };

  const handleEndCall = async () => {
    const chatId = activeChat?.id || activeCallData?.chatId;
    if (chatId) {
      // Use dot-notation so Firestore keeps the rest of activeCall fields
      // intact — the watcher on the other device reads status to close the UI
      await updateDoc(doc(db, 'chats', chatId), {
        'activeCall.status': 'ended'
      });
    }
    
    // Clean up local state immediately (don't wait for the watcher)
    localStream?.getTracks().forEach(t => t.stop());
    setLocalStream(null);
    setRemoteStream(null);
    setCallState('idle');
    setActiveCallData(null);
  };

  // Real like — writes to Firestore
  const handleLike = async (postId: string) => {
    if (!user) return;
    const postRef = doc(db, 'posts', postId);
    const post = posts.find(p => p.id === postId);
    const alreadyLiked = post?.likes?.includes(user.uid);
    try {
      await updateDoc(postRef, {
        likes: alreadyLiked ? arrayRemove(user.uid) : arrayUnion(user.uid)
      });
    } catch (e) {
      toast.error('Could not update like');
    }
  };

  // Follow / Unfollow
  const handleFollow = async (targetUid: string) => {
    if (!user) return;
    const followId = `${user.uid}_${targetUid}`;
    const followRef = doc(db, 'follows', followId);
    const isFollowing = followingSet.has(targetUid);
    try {
      if (isFollowing) {
        await deleteDoc(followRef);
        await updateDoc(doc(db, 'users', user.uid), { followingCount: increment(-1) });
        await updateDoc(doc(db, 'users', targetUid), { followersCount: increment(-1) });
        setFollowingSet(prev => { const n = new Set(prev); n.delete(targetUid); return n; });
      } else {
        await setDoc(followRef, { followerId: user.uid, followingId: targetUid, createdAt: serverTimestamp() });
        await updateDoc(doc(db, 'users', user.uid), { followingCount: increment(1) });
        await updateDoc(doc(db, 'users', targetUid), { followersCount: increment(1) });
        setFollowingSet(prev => new Set([...prev, targetUid]));
      }
    } catch (e) {
      toast.error('Could not update follow');
    }
  };

  const handleSearch = async (q: string) => {
    setSearchQuery(q);
    if (!q.trim()) { setSearchResults([]); return; }
    
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    
    searchDebounceRef.current = setTimeout(async () => {
      const snap = await getDocs(query(
        collection(db, 'usernames'),
        where('__name__', '>=', q.toLowerCase()),
        where('__name__', '<=', q.toLowerCase() + '\uf8ff')
      ));
      setSearchResults(snap.docs
        .map(d => ({ 
          uid: d.data().uid, 
          username: d.id, 
          displayUsername: d.data().d 
        }))
        .filter(r => r.uid && r.uid !== user?.uid) as UserProfile[]
      );
    }, 500);
  };

  const openSearchChat = async (targetUser: UserProfile) => {
    if (!user || !targetUser.uid) {
      toast.error('User information is missing');
      return;
    }
    
    try {
      const chatId = getChatId(user.uid, targetUser.uid);
      setSearchQuery('');
      setSearchResults([]);
      setActiveTab('messages');
      
      const chatRef = doc(db, 'chats', chatId);
      const chatSnap = await getDoc(chatRef);
      
      if (!chatSnap.exists()) {
        console.log('Creating new chat:', chatId);
        await setDoc(chatRef, {
          participants: [user.uid, targetUser.uid],
          createdAt: serverTimestamp(),
          unreadCounts: { [user.uid]: 0, [targetUser.uid]: 0 },
          lastMessage: { text: 'Started a conversation', timestamp: serverTimestamp() }
        });
        toast.success(`New chat started with ${targetUser.displayUsername}!`);
      }
      
      setActiveChat({ 
        id: chatId, 
        participants: [user.uid, targetUser.uid], 
        otherUser: targetUser, 
        unreadCount: 0 
      });
    } catch (error: any) {
      console.error('Detailed search chat error:', error);
      toast.error(`Error: ${error.message || 'Could not open chat'}`);
    }
  };

  if (authLoading) return <div style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center' }}><ImageIcon size={40} color="#8e8e8e" className="animate-pulse" /></div>;
  if (!user) return null;

  return (
    <div className="app-shell" style={{ background: 'var(--background)', color: 'var(--foreground)' }}>
      
      {/* HEADER (Home Tab) */}
      {activeTab === 'home' && (
        <div className="ig-header">
          <div className="ig-logo" style={{ background: 'linear-gradient(135deg, #a855f7 0%, #3b82f6 100%)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>SecureChat</div>
          <div style={{ display: 'flex', gap: 20 }}>
             <Heart size={24} className="nav-icon" />
             <MessageSquare size={24} className="nav-icon" onClick={() => setActiveTab('messages')} />
          </div>
        </div>
      )}

      {/* MAIN CONTENT AREA */}
      <div className={activeTab === 'messages' ? 'messages-container' : 'app-container'}>
        
        {/* HOME TAB */}
        {activeTab === 'home' && (
          <div className="animate-enter" style={{ paddingBottom: 24 }}>
            <div className="stories-tray">
              {/* Your Story Circle */}
              {(() => {
                const myGroup = getGroupedStories()[user.uid];
                if (myGroup && myGroup.items.length > 0) {
                  return (
                    <div style={{ flexShrink: 0, position: 'relative' }}>
                      <div 
                        style={{ cursor: 'pointer' }} 
                        onClick={() => {
                          setActiveStoryGroup(myGroup);
                          setActiveStoryIndex(0);
                        }}
                      >
                        <div className="story-circle" style={{ border: '2px solid var(--ig-blue)' }}>
                          <div className="story-inner">
                            {myProfile?.photoURL ? (
                              <img src={myProfile.photoURL} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                            ) : (
                              <div style={{ width: '100%', height: '100%', background: 'var(--ig-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, fontWeight: 700 }}>
                                {myProfile?.displayUsername?.[0]?.toUpperCase()}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                      <div 
                        onClick={handleCreateStory}
                        style={{ 
                          position: 'absolute', 
                          bottom: 20, 
                          right: 0, 
                          background: 'var(--ig-blue)', 
                          borderRadius: '50%', 
                          width: 22, 
                          height: 22, 
                          display: 'flex', 
                          alignItems: 'center', 
                          justifyContent: 'center', 
                          border: '2px solid var(--background)',
                          cursor: 'pointer',
                          color: 'white',
                          zIndex: 5
                        }}
                      >
                        <Plus size={14} />
                      </div>
                      <div className="story-name" style={{ textAlign: 'center', marginTop: 4 }}>Your Story</div>
                    </div>
                  );
                } else {
                  return (
                    <div style={{ flexShrink: 0, cursor: 'pointer' }} onClick={handleCreateStory}>
                      <div className="story-circle" style={{ background: 'var(--ig-grey)' }}>
                        <div className="story-inner">
                          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--background)' }}>
                            <Plus size={24} />
                          </div>
                        </div>
                      </div>
                      <div className="story-name">Your Story</div>
                    </div>
                  );
                }
              })()}

              {/* Other Users' Stories */}
              {Object.values(getGroupedStories())
                .filter(g => g.userId !== user.uid)
                .map(g => (
                  <div key={g.userId} style={{ flexShrink: 0, cursor: 'pointer' }} onClick={() => {
                    setActiveStoryGroup(g);
                    setActiveStoryIndex(0);
                  }}>
                    <div className="story-circle" style={{ border: '2px solid #ed4956' }}>
                      <div className="story-inner">
                        {g.avatar ? (
                          <img src={g.avatar} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <div style={{ width: '100%', height: '100%', background: 'var(--ig-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, fontWeight: 700 }}>
                            {g.username?.[0]?.toUpperCase()}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="story-name">{g.username}</div>
                  </div>
                ))
              }
            </div>
            {posts.map(p => (
              <div key={p.id} className="post">
                <div className="post-header">
                  <div className="post-user">
                    {p.avatar ? (
                      <img src={p.avatar} style={{ width: 32, height: 32, borderRadius: '50%', objectFit: 'cover' }} />
                    ) : (
                      <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'var(--ig-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 700 }}>{p.username?.[0]?.toUpperCase()}</div>
                    )}
                    {p.username}
                  </div>
                  <MoreHorizontal size={20} />
                </div>
                {checkIsVideo(p.imgUrl, p.mediaType) ? (
                  <video src={p.imgUrl} className="post-image" controls autoPlay loop muted playsInline style={{ width: '100%', aspectRatio: '1/1', objectFit: 'cover', background: '#000', display: 'block' }} />
                ) : (
                  <img src={p.imgUrl} className="post-image" style={{ width: '100%', aspectRatio: '1/1', objectFit: 'cover', display: 'block', background: 'var(--ig-grey)' }} />
                )}
                <div className="post-actions">
                  <Heart size={24} className="nav-icon" style={{ cursor: 'pointer' }} fill={p.likes?.includes(user.uid) ? '#ed4956' : 'none'} color={p.likes?.includes(user.uid) ? '#ed4956' : 'currentColor'} onClick={() => handleLike(p.id)} />
                  <MessageSquare size={24} className="nav-icon" />
                  <Send size={24} className="nav-icon" />
                  <div style={{ marginLeft: 'auto' }}><Bookmark size={24} className="nav-icon" /></div>
                </div>
                <div className="post-info">
                  <div className="post-likes">{p.likes?.length || 0} likes</div>
                  <div className="post-caption"><b>{p.username}</b>{p.caption}</div>
                </div>
              </div>
            ))}
            {posts.length === 0 && (
              <div style={{ textAlign: 'center', padding: 40, color: 'var(--ig-text-secondary)' }}>
                <p>No posts yet. Be the first to share something!</p>
                <button onClick={handleCreatePost} style={{ marginTop: 12, color: 'var(--ig-blue)', fontWeight: 600 }}>Create a post</button>
              </div>
            )}
          </div>
        )}

        {/* EXPLORE TAB */}
        {activeTab === 'explore' && (
          <div className="animate-enter" style={{ padding: 8 }}>
            <div style={{ position: 'relative', background: 'var(--ig-grey)', borderRadius: 10, padding: '8px 16px', display: 'flex', gap: 12, marginBottom: 16 }}>
              <Search size={18} color="var(--ig-text-secondary)" />
              <input 
                placeholder="Search for friends..." 
                value={searchQuery}
                onChange={(e) => handleSearch(e.target.value)}
                style={{ background: 'transparent', border: 'none', outline: 'none', color: 'var(--foreground)', width: '100%' }} 
              />
              
              {searchResults.length > 0 && (
                <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 8, borderRadius: 12, zIndex: 1000, maxHeight: 300, overflowY: 'auto', background: 'var(--background)', border: '1px solid var(--ig-border)', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}>
                  {searchResults.map(result => (
                    <div key={result.uid} className="chat-item" onClick={() => openSearchChat(result)} style={{ borderBottom: '1px solid var(--ig-border)', display: 'flex', alignItems: 'center' }}>
                       <div className="chat-avatar" style={{ width: 40, height: 40, fontSize: 16, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{result.displayUsername[0]}</div>
                       <div className="chat-info" style={{ flex: 1 }}>
                         <div className="chat-name" style={{ fontWeight: 600 }}>{result.displayUsername}</div>
                         <div className="chat-preview">@{result.username}</div>
                       </div>
                       <button 
                         onClick={(e) => { e.stopPropagation(); handleFollow(result.uid); }}
                         style={{
                           background: followingSet.has(result.uid) ? 'var(--ig-grey)' : 'var(--ig-blue)',
                           color: followingSet.has(result.uid) ? 'var(--foreground)' : 'white',
                           border: followingSet.has(result.uid) ? '1px solid var(--ig-border)' : 'none',
                           padding: '6px 16px',
                           borderRadius: 8,
                           fontWeight: 600,
                           fontSize: 14,
                           cursor: 'pointer'
                         }}
                       >
                         {followingSet.has(result.uid) ? 'Following' : 'Follow'}
                       </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 2 }}>
              {posts.map(p => (
                <div key={p.id} style={{ aspectRatio: '1/1', background: 'var(--ig-border)', position: 'relative', overflow: 'hidden' }}>
                  {checkIsVideo(p.imgUrl, p.mediaType) ? (
                    <video src={p.imgUrl} autoPlay loop muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <img src={p.imgUrl} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  )}
                  <div style={{ position: 'absolute', bottom: 6, left: 8, display: 'flex', alignItems: 'center', gap: 4, color: 'white', fontSize: 12 }}>
                    <Heart size={12} fill="white" /> {p.likes?.length || 0}
                  </div>
                </div>
              ))}
              {posts.length === 0 && (
                <div style={{ gridColumn: '1/-1', padding: 40, textAlign: 'center', color: 'var(--ig-text-secondary)' }}>No posts yet</div>
              )}
            </div>
          </div>
        )}



        {/* MESSAGES TAB */}
        {activeTab === 'messages' && (
          <div className="animate-enter" style={{ display: 'flex', width: '100%', height: '100%' }}>
            <aside className={`sidebar${activeChat ? ' sidebar--hidden-mobile' : ''}`}>
              <div style={{ padding: '20px 20px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontWeight: 800, fontSize: '1.2rem' }}>{myProfile?.username}</div>
                <SquarePlus size={24} style={{ cursor: 'pointer' }} onClick={() => handleFeatureSoon('New Message')} />
              </div>

              <div className="notes-tray">
                <div style={{ textAlign: 'center', flexShrink: 0, position: 'relative', cursor: 'pointer' }} onClick={handleUpdateNote}>
                   <div className="chat-avatar" style={{ width: 64, height: 64, fontSize: 24, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{myProfile?.displayUsername?.[0]}</div>
                   <div className="note-bubble">{notes.find(n => n.uid === user.uid)?.text || 'Your note'}</div>
                   <div style={{ fontSize: 12, color: 'var(--ig-text-secondary)', marginTop: 4 }}>Note</div>
                </div>
                {notes.filter(n => n.uid !== user.uid).map(n => (
                  <div key={n.uid} style={{ textAlign: 'center', flexShrink: 0, position: 'relative' }}>
                    <div className="chat-avatar" style={{ width: 64, height: 64, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24 }}>{n.username[0]}</div>
                    <div className="note-bubble">{n.text}</div>
                    <div style={{ fontSize: 12, color: 'var(--ig-text-secondary)', marginTop: 4 }}>{n.username}</div>
                  </div>
                ))}
              </div>

              <div style={{ padding: '10px 20px' }}>
                <div className="search-bar-premium" style={{ position: 'relative' }}>
                  <Search size={18} color="#64748b" />
                  <input 
                    type="text" 
                    placeholder="Search for friends..." 
                    value={searchQuery}
                    onChange={(e) => handleSearch(e.target.value)}
                    style={{ background: 'transparent', border: 'none', outline: 'none', flex: 1, color: 'var(--foreground)' }}
                  />
                  
                  {searchResults.length > 0 && (
                    <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 8, borderRadius: 12, zIndex: 1000, maxHeight: 300, overflowY: 'auto', background: 'var(--background)', border: '1px solid var(--ig-border)', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}>
                      {searchResults.map(result => (
                        <div key={result.uid} className="chat-item" onClick={() => openSearchChat(result)} style={{ borderBottom: '1px solid var(--ig-border)', display: 'flex', alignItems: 'center' }}>
                           <div className="chat-avatar" style={{ width: 40, height: 40, fontSize: 16, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{result.displayUsername[0]}</div>
                           <div className="chat-info" style={{ flex: 1 }}>
                             <div className="chat-name" style={{ fontWeight: 600 }}>{result.displayUsername}</div>
                             <div className="chat-preview">@{result.username}</div>
                           </div>
                           <button 
                             onClick={(e) => { e.stopPropagation(); handleFollow(result.uid); }}
                             style={{
                               background: followingSet.has(result.uid) ? 'var(--ig-grey)' : 'var(--ig-blue)',
                               color: followingSet.has(result.uid) ? 'var(--foreground)' : 'white',
                               border: followingSet.has(result.uid) ? '1px solid var(--ig-border)' : 'none',
                               padding: '6px 16px',
                               borderRadius: 8,
                               fontWeight: 600,
                               fontSize: 14,
                               cursor: 'pointer'
                             }}
                           >
                             {followingSet.has(result.uid) ? 'Following' : 'Follow'}
                           </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div style={{ padding: '10px 20px', fontWeight: 700, fontSize: 16 }}>Messages</div>
              <div style={{ overflowY: 'auto', flex: 1 }}>
                {chats.map(c => (
                  <div key={c.id} className="chat-item" onClick={() => setActiveChat(c)} style={{ background: activeChat?.id === c.id ? 'var(--ig-grey)' : 'transparent' }}>
                    <div className="chat-avatar"><div style={{ width: '100%', height: '100%', background: 'var(--ig-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>{c.otherUser.displayUsername[0]}</div></div>
                    <div className="chat-info">
                      <div className="chat-name" style={{ fontWeight: c.unreadCount > 0 ? 700 : 400 }}>{c.otherUser.displayUsername}</div>
                      <div className="chat-preview">{c.lastMessage?.text || 'Sent 1h ago'}</div>
                    </div>
                    {c.unreadCount > 0 && <div style={{ width: 8, height: 8, background: 'var(--ig-blue)', borderRadius: '50%' }} />}
                  </div>
                ))}
              </div>
            </aside>
            <main className={`chat-main${activeChat ? ' chat-main--active' : ''}`}>
              {activeChat ? (
                <>
                  <div className="ig-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                       <ChevronLeft size={28} onClick={() => setActiveChat(null)} style={{ cursor: 'pointer' }} />
                       <div className="chat-avatar" style={{ width: 32, height: 32, fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{activeChat.otherUser.displayUsername[0]}</div>
                       <div style={{ fontWeight: 600 }}>{activeChat.otherUser.displayUsername}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 20 }}>
                       <Phone size={24} style={{ cursor: 'pointer' }} onClick={() => handleStartCall('audio')} />
                    </div>
                  </div>
                  <div style={{ flex: 1, overflowY: 'auto', padding: '12px 16px 20px', display: 'flex', flexDirection: 'column', gap: 8, background: 'var(--ig-grey)', minHeight: 0 }}>
                    {messages.map((m, i) => (
                      <div key={m.id || i} className={`message-bubble ${m.senderId !== user.uid ? 'other' : ''}`} style={{ 
                        alignSelf: m.senderId === user.uid ? 'flex-end' : 'flex-start', 
                        background: m.senderId === user.uid ? 'var(--ig-blue)' : 'var(--background)', 
                        color: m.senderId === user.uid ? 'white' : 'var(--foreground)', 
                        padding: m.imageUrl ? '4px' : '8px 16px', 
                        borderRadius: 20, 
                        maxWidth: '70%', 
                        fontSize: 14,
                        wordBreak: 'break-word',
                        lineHeight: '1.5',
                        overflow: 'visible',
                      }}>
                        {m.imageUrl ? (
                          <img 
                            src={m.imageUrl} 
                            style={{ 
                              width: '100%', 
                              height: 'auto', 
                              maxWidth: '260px',
                              borderRadius: 16, 
                              display: 'block',
                              objectFit: 'contain'
                            }} 
                          />
                        ) : m.text}
                      </div>
                    ))}
                    <div ref={messagesEndRef} style={{ height: 8 }} />
                  </div>
                  <div style={{ padding: '12px 16px', background: 'var(--background)', borderTop: '1px solid var(--ig-border)', position: 'relative' }}>
                    
                    {showEmojis && (
                      <div className="glass" style={{ position: 'absolute', bottom: '100%', left: 16, padding: 12, borderRadius: 16, display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 8, marginBottom: 8, zIndex: 100, background: 'var(--background)', border: '1px solid var(--ig-border)' }}>
                        {emojis.map(e => (
                          <span key={e} onClick={() => { setInputText(p => p + e); setShowEmojis(false); }} style={{ fontSize: 24, cursor: 'pointer' }}>{e}</span>
                        ))}
                      </div>
                    )}

                    <div style={{ border: '1px solid var(--ig-border)', borderRadius: 24, padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 12, background: 'var(--background)' }}>
                       <Smile size={24} style={{ cursor: 'pointer' }} onClick={() => setShowEmojis(!showEmojis)} />
                       <input 
                         placeholder="Message..." 
                         className="smooth-input"
                         style={{ background: 'rgba(255,255,255,0.05)', border: 'none', outline: 'none', color: 'var(--foreground)', flex: 1, fontSize: 15, padding: '8px 16px', borderRadius: 20 }} 
                         value={inputText} 
                         onChange={e => setInputText(e.target.value)} 
                         onKeyDown={e => e.key === 'Enter' && sendMessage()} 
                       />
                       <input type="file" ref={fileInputRef} hidden accept="image/*" onChange={handleImageUpload} />
                       
                       {inputText ? (
                         <button onClick={() => sendMessage()} style={{ background: 'transparent', border: 'none', color: 'var(--ig-blue)', fontWeight: 600, cursor: 'pointer', fontSize: 14 }}>Send</button>
                       ) : (
                         <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                           <Mic size={24} style={{ cursor: 'pointer' }} onClick={() => toast('Voice message recording coming soon! 🎙️')} />
                           <ImageIcon size={24} style={{ cursor: 'pointer' }} onClick={() => fileInputRef.current?.click()} />
                           <Heart size={24} style={{ cursor: 'pointer' }} onClick={sendHeart} />
                         </div>
                       )}
                    </div>
                  </div>
                </>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 12 }}>
                  <div style={{ width: 96, height: 96, borderRadius: '50%', border: '2px solid var(--foreground)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Send size={48} /></div>
                  <h2 style={{ fontWeight: 400 }}>Your messages</h2>
                  <p style={{ color: 'var(--ig-text-secondary)', fontSize: 14 }}>Send private photos and messages to a friend.</p>
                  <button style={{ background: 'var(--ig-blue)', color: 'white', border: 'none', padding: '8px 16px', borderRadius: 8, fontWeight: 600, marginTop: 12 }}>Send message</button>
                </div>
              )}
            </main>
          </div>
        )}

        {/* PROFILE TAB */}
        {activeTab === 'profile' && (
          <div className="animate-enter" style={{ padding: '24px 16px' }}>
            <div className="animate-enter-1" style={{ display: 'flex', alignItems: 'center', gap: 24, marginBottom: 40 }}>
               <div className="chat-avatar" style={{ width: 80, height: 80, fontSize: 32, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                 {myProfile?.photoURL 
                   ? <img src={myProfile.photoURL} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                   : myProfile?.displayUsername?.[0]
                 }
               </div>
               <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 20, marginBottom: 20 }}>
                    <span style={{ fontSize: 20 }}>{myProfile?.username}</span>
                    <button style={{ background: 'var(--ig-grey)', border: 'none', padding: '6px 16px', borderRadius: 8, fontWeight: 600 }}>Edit Profile</button>
                  </div>
                  <div style={{ display: 'flex', gap: 20, fontSize: 14 }}>
                    <div><b>{followStats.posts}</b> posts</div>
                    <div onClick={() => openFollowModal('followers')} style={{ cursor: 'pointer' }}><b>{followStats.followers}</b> followers</div>
                    <div onClick={() => openFollowModal('following')} style={{ cursor: 'pointer' }}><b>{followStats.following}</b> following</div>
                  </div>
               </div>
            </div>
            <div style={{ borderTop: '1px solid var(--ig-border)', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 2 }}>
               {myPosts.map(p => (
                 <div key={p.id} style={{ aspectRatio: '1/1', background: 'var(--ig-border)', overflow: 'hidden' }}>
                   <img src={p.imgUrl} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                 </div>
               ))}
               {myPosts.length === 0 && (
                 <div style={{ gridColumn: '1/-1', padding: 40, textAlign: 'center', color: 'var(--ig-text-secondary)' }}>No posts yet. Share your first post!</div>
               )}
            </div>

            {/* FOLLOW MODAL */}
            {showFollowModal && (
              <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
                <div style={{ background: 'var(--background)', width: '100%', maxWidth: 400, borderRadius: 16, overflow: 'hidden', display: 'flex', flexDirection: 'column', maxHeight: '80vh' }}>
                  <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--ig-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ width: 24 }}></div>
                    <div style={{ fontWeight: 600, fontSize: 16, textTransform: 'capitalize' }}>{showFollowModal}</div>
                    <X size={24} style={{ cursor: 'pointer' }} onClick={() => setShowFollowModal(null)} />
                  </div>
                  <div style={{ overflowY: 'auto', padding: 12 }}>
                    {followModalUsers.length === 0 ? (
                      <div style={{ padding: 40, textAlign: 'center', color: 'var(--ig-text-secondary)' }}>Loading...</div>
                    ) : (
                      followModalUsers.map(u => (
                        <div key={u.uid} className="chat-item" onClick={() => { setShowFollowModal(null); openSearchChat(u); }} style={{ display: 'flex', alignItems: 'center', marginBottom: 8, padding: '8px 12px', borderRadius: 8 }}>
                           <div className="chat-avatar" style={{ width: 44, height: 44, fontSize: 18, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                             {u.photoURL ? <img src={u.photoURL} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : u.displayUsername[0]}
                           </div>
                           <div className="chat-info" style={{ flex: 1, marginLeft: 12 }}>
                             <div className="chat-name" style={{ fontWeight: 600 }}>{u.displayUsername}</div>
                             <div className="chat-preview">@{u.username}</div>
                           </div>
                           <button 
                             onClick={(e) => { e.stopPropagation(); handleFollow(u.uid); }}
                             style={{
                               background: followingSet.has(u.uid) ? 'var(--ig-grey)' : 'var(--ig-blue)',
                               color: followingSet.has(u.uid) ? 'var(--foreground)' : 'white',
                               border: followingSet.has(u.uid) ? '1px solid var(--ig-border)' : 'none',
                               padding: '6px 16px',
                               borderRadius: 8,
                               fontWeight: 600,
                               fontSize: 14,
                               cursor: 'pointer'
                             }}
                           >
                             {followingSet.has(u.uid) ? 'Following' : 'Follow'}
                           </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* BOTTOM NAVIGATION */}
      <nav className="bottom-nav">
        <HomeIcon size={26} className="nav-icon" onClick={() => { setActiveTab('home'); setActiveChat(null); }} fill={activeTab === 'home' ? 'currentColor' : 'none'} />
        <Search size={26} className="nav-icon" onClick={() => { setActiveTab('explore'); setActiveChat(null); }} strokeWidth={activeTab === 'explore' ? 3 : 2} />
        <SquarePlus size={26} className="nav-icon" onClick={handleCreatePost} />
        <div onClick={() => { setActiveTab('profile'); setActiveChat(null); }} style={{ width: 24, height: 24, borderRadius: '50%', border: activeTab === 'profile' ? '2px solid var(--foreground)' : 'none', overflow: 'hidden', cursor: 'pointer' }}>
           <div style={{ width: '100%', height: '100%', background: 'var(--ig-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12 }}>{myProfile?.displayUsername?.[0]}</div>
        </div>
      </nav>

      {/* PREMIUM CALLING UI */}
      {callState !== 'idle' && (
        <div className="call-overlay">
           
           <div className={`stagger-1 ${callState === 'active' ? 'morph-avatar active-audio' : ''}`} style={{ textAlign: 'center', marginTop: callState === 'active' ? '0' : '10vh' }}>
              <div className={`chat-avatar ${callState === 'incoming' || callState === 'outgoing' ? 'pulse-avatar' : ''}`} style={{ width: 150, height: 150, margin: '0 auto 24px', fontSize: 56, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.15)', backdropFilter: 'blur(10px)', boxShadow: '0 20px 40px rgba(0,0,0,0.3)' }}>
                {activeCallData?.recipientName?.[0] || activeCallData?.callerName?.[0]}
              </div>
              <h1 className="stagger-2" style={{ fontSize: 36, fontWeight: 700, marginBottom: 12, letterSpacing: '-0.5px', textShadow: '0 2px 10px rgba(0,0,0,0.5)' }}>{activeCallData?.recipientName || activeCallData?.callerName}</h1>
              <p className="stagger-3" style={{ color: 'rgba(255,255,255,0.7)', fontSize: 18, fontWeight: 500, letterSpacing: '0.5px' }}>
                {callState === 'outgoing' ? 'Calling...' : 
                 callState === 'incoming' ? `${activeCallData?.type === 'video' ? 'Video' : 'Audio'} Call...` : 
                 callState === 'active' ? formatTimer(callTimer) : ''}
              </p>
           </div>

           {/* Hidden audio element — always present to play remote audio stream */}
           <audio ref={remoteAudioRef} autoPlay playsInline style={{ display: 'none' }} />

           {/* Active Video Surface — only shown for video calls */}
           {callState === 'active' && activeCallData?.type === 'video' && (
              <div className="active-call-video-bg">
                 {remoteStream && <video ref={el => { if (el) el.srcObject = remoteStream; }} autoPlay playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
                 <div className="local-video-pip">
                    <video ref={el => { if (el) el.srcObject = localStream; }} autoPlay muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                 </div>
              </div>
           )}

           {/* Controls */}
           <div className="stagger-4" style={{ marginBottom: '5vh' }}>
             {callState === 'incoming' ? (
               <div className="call-glass-panel">
                 <button onClick={handleEndCall} className="call-control-btn btn-danger">
                   <Phone size={32} style={{ transform: 'rotate(135deg)' }} />
                 </button>
                 <button onClick={handleAcceptCall} className="call-control-btn btn-success">
                   <Phone size={32} />
                 </button>
               </div>
             ) : (
               <div className="call-glass-panel">
                 <button onClick={() => {}} className="call-control-btn" style={{ width: 56, height: 56 }}>
                   <Mic size={24} />
                 </button>
                 <button onClick={handleEndCall} className="call-control-btn btn-danger">
                   <Phone size={32} style={{ transform: 'rotate(135deg)' }} />
                 </button>
                 <button className="call-control-btn" style={{ width: 56, height: 56 }}>
                   <Video size={24} />
                 </button>
               </div>
             )}
            </div>
         </div>
       )}

      {/* ── CREATE POST / STORY MODAL ── */}
      {createModal && (createModal.type === 'post' || createModal.type === 'story') && (
        <div className="modal-overlay" style={{ position: 'fixed', inset: 0, zIndex: 10001, background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(10px)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
          <div className="modal-content" style={{ background: '#111', borderRadius: '24px 24px 0 0', width: '100%', maxWidth: 500, padding: 24, paddingBottom: 40 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ fontSize: 18, fontWeight: 700 }}>
                {createModal.type === 'post' ? '📸 New Post' : '✨ New Story'}
              </h2>
              <button onClick={() => !uploading && setCreateModal(null)} style={{ background: 'none', border: 'none', color: uploading ? '#555' : 'white', cursor: uploading ? 'default' : 'pointer' }}>
                <X size={24} />
              </button>
            </div>

            {createModal.preview && (
              <div style={{ borderRadius: 16, overflow: 'hidden', marginBottom: 16, maxHeight: 300, background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {createModal.file?.type.startsWith('video') ? (
                  <video src={createModal.preview} style={{ width: '100%', maxHeight: 300, objectFit: 'contain' }} controls />
                ) : (
                  <img src={createModal.preview} style={{ width: '100%', maxHeight: 300, objectFit: 'contain' }} />
                )}
              </div>
            )}

            {createModal.type === 'post' && (
              <textarea
                placeholder="Write a caption..."
                value={createCaption}
                onChange={e => setCreateCaption(e.target.value)}
                rows={3}
                disabled={uploading}
                style={{ width: '100%', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: 12, padding: '12px 16px', color: 'white', fontSize: 15, resize: 'none', outline: 'none', marginBottom: 16, opacity: uploading ? 0.5 : 1 }}
              />
            )}

            {/* Live progress bar */}
            {uploading && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, fontSize: 13, color: 'rgba(255,255,255,0.7)' }}>
                  <span>{uploadProgress < 100 ? (createModal.file?.type.startsWith('video') ? 'Uploading video...' : 'Compressing & uploading...') : 'Saving...'}</span>
                  <span style={{ fontWeight: 700, color: 'var(--ig-blue)' }}>{uploadProgress}%</span>
                </div>
                <div style={{ width: '100%', height: 6, background: 'rgba(255,255,255,0.1)', borderRadius: 99, overflow: 'hidden' }}>
                  <div style={{ width: `${uploadProgress}%`, height: '100%', background: 'linear-gradient(90deg, var(--ig-blue), #a855f7)', borderRadius: 99, transition: 'width 0.3s ease' }} />
                </div>
              </div>
            )}

            <button
              onClick={submitCreatePost}
              disabled={uploading}
              style={{ width: '100%', background: uploading ? 'rgba(0,149,246,0.4)' : 'var(--ig-blue)', color: 'white', border: 'none', borderRadius: 14, padding: '14px', fontWeight: 700, fontSize: 16, cursor: uploading ? 'not-allowed' : 'pointer', transition: 'all 0.3s', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
            >
              {uploading ? `Uploading... ${uploadProgress}%` : (createModal.type === 'post' ? '🚀 Share Post' : '✨ Add to Story')}
            </button>
          </div>
        </div>
      )}

      {/* ── NOTE MODAL ── */}
      {createModal?.type === 'note' && (
        <div className="modal-overlay" style={{ position: 'fixed', inset: 0, zIndex: 10001, background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(10px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div className="modal-content" style={{ background: '#111', borderRadius: 24, width: '100%', maxWidth: 400, padding: 28 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ fontSize: 18, fontWeight: 700 }}>📝 Your Note</h2>
              <button onClick={() => setCreateModal(null)} style={{ background: 'none', border: 'none', color: 'white', cursor: 'pointer' }}>
                <X size={24} />
              </button>
            </div>
            <textarea
              placeholder="What's on your mind?"
              value={noteText}
              onChange={e => setNoteText(e.target.value)}
              rows={4}
              style={{ width: '100%', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: 12, padding: '12px 16px', color: 'white', fontSize: 15, resize: 'none', outline: 'none', marginBottom: 16 }}
              autoFocus
            />
            <button
              onClick={submitNote}
              style={{ width: '100%', background: 'var(--ig-blue)', color: 'white', border: 'none', borderRadius: 14, padding: '14px', fontWeight: 700, fontSize: 16, cursor: 'pointer' }}
            >
              Save Note
            </button>
          </div>
        </div>
      )}

      {/* ── STORY VIEWER ── */}
      {activeStoryGroup && activeStoryGroup.items.length > 0 && (() => {
        const currentStory = activeStoryGroup.items[activeStoryIndex];
        if (!currentStory) return null;
        const isVideo = checkIsVideo(currentStory.imgUrl, currentStory.mediaType);
        
        return (
          <div 
            onClick={() => {
              setActiveStoryGroup(null);
              setActiveStoryIndex(0);
            }} 
            style={{ 
              position: 'fixed', 
              inset: 0, 
              zIndex: 10001, 
              background: 'rgba(0,0,0,0.95)', 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'center',
              backdropFilter: 'blur(10px)'
            }}
          >
            <div 
              onClick={e => e.stopPropagation()} 
              style={{ 
                position: 'relative', 
                width: '100%', 
                maxWidth: 420, 
                height: '90vh', 
                borderRadius: 24, 
                overflow: 'hidden', 
                background: '#000',
                boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
              onMouseDown={() => setIsStoryPaused(true)}
              onMouseUp={() => setIsStoryPaused(false)}
              onTouchStart={() => setIsStoryPaused(true)}
              onTouchEnd={() => setIsStoryPaused(false)}
            >
              {/* Segmented Progress Bars */}
              <div style={{ position: 'absolute', top: 12, left: 16, right: 16, display: 'flex', gap: 6, zIndex: 10003 }}>
                {activeStoryGroup.items.map((item, idx) => (
                  <div key={item.id || idx} style={{ flex: 1, height: 3, background: 'rgba(255, 255, 255, 0.25)', borderRadius: 2, overflow: 'hidden' }}>
                    <div style={{ 
                      width: idx < activeStoryIndex ? '100%' : idx === activeStoryIndex ? `${storyProgress}%` : '0%', 
                      height: '100%', 
                      background: '#fff', 
                      borderRadius: 2
                    }} />
                  </div>
                ))}
              </div>

              {/* User Info Header */}
              <div style={{ position: 'absolute', top: 28, left: 16, display: 'flex', alignItems: 'center', gap: 10, color: 'white', zIndex: 10002 }}>
                <div className="chat-avatar" style={{ width: 36, height: 36, fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(255,255,255,0.2)' }}>
                  {activeStoryGroup.avatar ? (
                    <img src={activeStoryGroup.avatar} style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} />
                  ) : (
                    activeStoryGroup.username[0]?.toUpperCase()
                  )}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  <span style={{ fontWeight: 600, textShadow: '0 1px 4px rgba(0,0,0,0.5)', fontSize: 14 }}>@{activeStoryGroup.username}</span>
                  {currentStory.timestamp && (
                    <span style={{ fontSize: 11, color: 'rgba(255, 255, 255, 0.6)', textShadow: '0 1px 2px rgba(0,0,0,0.5)' }}>
                      {(() => {
                        try {
                          const date = currentStory.timestamp.toDate ? currentStory.timestamp.toDate() : new Date(currentStory.timestamp);
                          return format(date, 'h:mm a');
                        } catch (e) {
                          return '';
                        }
                      })()}
                    </span>
                  )}
                </div>
              </div>

              {/* Close Button */}
              <button 
                onClick={() => {
                  setActiveStoryGroup(null);
                  setActiveStoryIndex(0);
                }} 
                style={{ 
                  position: 'absolute', 
                  top: 28, 
                  right: 16, 
                  background: 'rgba(0,0,0,0.5)', 
                  border: 'none', 
                  color: 'white', 
                  borderRadius: '50%', 
                  width: 36, 
                  height: 36, 
                  display: 'flex', 
                  alignItems: 'center', 
                  justifyContent: 'center', 
                  cursor: 'pointer',
                  zIndex: 10003
                }}
              >
                <X size={20} />
              </button>

              {/* Media Content */}
              <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {isVideo ? (
                  <video 
                    key={currentStory.imgUrl}
                    src={currentStory.imgUrl} 
                    autoPlay 
                    playsInline 
                    style={{ width: '100%', height: '100%', objectFit: 'contain' }} 
                  />
                ) : (
                  <img 
                    src={currentStory.imgUrl} 
                    style={{ width: '100%', height: '100%', objectFit: 'contain' }} 
                  />
                )}
              </div>

              {/* Left/Right Tap Zones for Navigation */}
              <div 
                onClick={(e) => {
                  e.stopPropagation();
                  handlePrevStory();
                }}
                style={{ 
                  position: 'absolute', 
                  left: 0, 
                  top: 80, 
                  bottom: 80, 
                  width: '35%', 
                  cursor: 'pointer',
                  zIndex: 10002
                }} 
              />
              <div 
                onClick={(e) => {
                  e.stopPropagation();
                  handleNextStory();
                }}
                style={{ 
                  position: 'absolute', 
                  right: 0, 
                  top: 80, 
                  bottom: 80, 
                  width: '65%', 
                  cursor: 'pointer',
                  zIndex: 10002
                }} 
              />
            </div>
          </div>
        );
      })()}
    </div>
  );
}
