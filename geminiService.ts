/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, Component, useRef } from 'react';
import { translateToSanskrit, generateWordOfTheDay, checkTranslation, generateSpeech } from './services/geminiService';
import { auth, db } from './firebase';
import { 
  signInWithPopup, 
  GoogleAuthProvider, 
  onAuthStateChanged, 
  signOut,
  User as FirebaseUser 
} from 'firebase/auth';
import { 
  doc, 
  getDoc, 
  setDoc, 
  updateDoc, 
  increment, 
  onSnapshot,
  getDocFromServer,
  collection,
  query,
  orderBy,
  limit,
  addDoc,
  deleteDoc
} from 'firebase/firestore';
import { 
  Languages, 
  Send, 
  Copy, 
  Check, 
  Loader2, 
  Sparkles, 
  History, 
  Trash2, 
  LogIn, 
  LogOut, 
  Trophy, 
  Calendar,
  AlertCircle,
  Bell,
  BellOff,
  User as UserIcon,
  Mail,
  Mic,
  MicOff,
  Volume2,
  VolumeX
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface TranslationResult {
  detectedLanguage: string;
  sanskritTranslation: string;
  transliteration: string;
  meaning: string;
  meaningInInputLang: string;
}

interface HistoryItem extends TranslationResult {
  id: string;
  originalText: string;
  timestamp: number;
}

interface UserProfile {
  uid: string;
  email: string;
  displayName?: string;
  points: number;
  lastChallengeDate: string;
  role: 'user' | 'admin';
}

interface DailyWord {
  date: string;
  sanskritWord: string;
  transliteration: string;
  correctTranslation: string;
  example: string;
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: any;
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = { hasError: false, error: null };

  constructor(props: ErrorBoundaryProps) {
    super(props);
  }

  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      let displayMessage = "Something went wrong.";
      if (this.state.error && this.state.error.message) {
        try {
          const parsed = JSON.parse(this.state.error.message);
          if (parsed.error && parsed.error.includes("Missing or insufficient permissions")) {
            displayMessage = "You don't have permission to perform this action. Please make sure you are logged in.";
          }
        } catch (e) {
          if (this.state.error.message.includes("Missing or insufficient permissions")) {
            displayMessage = "You don't have permission to perform this action. Please make sure you are logged in.";
          }
        }
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-[#fdfcf8] p-6">
          <div className="bg-white border border-ocean/10 rounded-[32px] p-8 max-w-md w-full text-center shadow-lg">
            <AlertCircle className="mx-auto text-red-500 mb-4" size={48} />
            <h2 className="text-2xl font-bold mb-2">Application Error</h2>
            <p className="text-ocean mb-6">{displayMessage}</p>
            <button 
              onClick={() => window.location.reload()}
              className="bg-ocean text-white px-6 py-2 rounded-full font-sans font-bold"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    return (this as any).props.children;
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <SanskritApp />
    </ErrorBoundary>
  );
}

function SanskritApp() {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  
  const [inputText, setInputText] = useState('');
  const [result, setResult] = useState<TranslationResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);

  // Word of the Day State
  const [dailyWord, setDailyWord] = useState<DailyWord | null>(null);
  const [userChallengeInput, setUserChallengeInput] = useState('');
  const [challengeFeedback, setChallengeFeedback] = useState<{ isCorrect: boolean; feedback: string } | null>(null);
  const [isCheckingChallenge, setIsCheckingChallenge] = useState(false);
  
  const [showNameModal, setShowNameModal] = useState(false);
  const [tempName, setTempName] = useState('');
  const [isSavingName, setIsSavingName] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  
  const [isListening, setIsListening] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audio, setAudio] = useState<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<any>(null);
  
  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
    };
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setIsAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (user && isAuthReady) {
      const userRef = doc(db, 'users', user.uid);
      const unsub = onSnapshot(userRef, (docSnap) => {
        if (docSnap.exists()) {
          const profile = docSnap.data() as UserProfile;
          setUserProfile(profile);
          if (!profile.displayName) {
            setShowNameModal(true);
          }
        } else {
          // Initialize profile
          const initialProfile: UserProfile = {
            uid: user.uid,
            email: user.email || '',
            points: 0,
            lastChallengeDate: '',
            role: 'user',
          };
          setDoc(userRef, initialProfile).catch(e => handleFirestoreError(e, OperationType.WRITE, `users/${user.uid}`));
        }
      }, (err) => {
        handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
      });
      return () => unsub();
    } else {
      setUserProfile(null);
    }
  }, [user, isAuthReady]);

  useEffect(() => {
    if (user && isAuthReady) {
      const historyRef = collection(db, 'users', user.uid, 'history');
      const q = query(historyRef, orderBy('timestamp', 'desc'), limit(20));
      
      const unsub = onSnapshot(q, (snapshot) => {
        const items: HistoryItem[] = [];
        snapshot.forEach((doc) => {
          items.push({ id: doc.id, ...doc.data() } as HistoryItem);
        });
        setHistory(items);
      }, (err) => {
        console.error("Error fetching history:", err);
      });
      
      return () => unsub();
    } else {
      // If not logged in, we might want to keep local history or clear it
      // For now, let's just keep it local if not logged in
    }
  }, [user, isAuthReady]);

  useEffect(() => {
    const fetchDailyWord = async () => {
      const today = new Date().toISOString().split('T')[0];
      const challengeRef = doc(db, 'challenges', today);
      
      try {
        const snap = await getDoc(challengeRef);
        if (snap.exists()) {
          setDailyWord(snap.data() as DailyWord);
        } else {
          const newWordData = await generateWordOfTheDay();
          if (newWordData) {
            const newWord: DailyWord = {
              ...newWordData,
              date: today
            };
            // Only attempt to create if authenticated, otherwise wait for a user to log in
            if (auth.currentUser) {
              await setDoc(challengeRef, newWord).catch(e => handleFirestoreError(e, OperationType.WRITE, `challenges/${today}`));
              setDailyWord(newWord);
            } else {
              // If not logged in, we just show the word locally for now
              setDailyWord(newWord);
            }
          }
        }
      } catch (err) {
        console.error("Error fetching daily word:", err);
        if (err instanceof Error) {
          if (err.message.includes("Missing or insufficient permissions")) {
            handleFirestoreError(err, OperationType.GET, `challenges/${today}`);
          } else if (err.message.includes("the client is offline")) {
            setError("Unable to connect to the database. Please check your internet connection.");
          }
        }
      }
    };
    fetchDailyWord();
  }, [isAuthReady]);

  useEffect(() => {
    // Check notification permission on load
    if ("Notification" in window) {
      setNotificationsEnabled(Notification.permission === "granted");
    }

    // Daily check for 10 AM notification
    const interval = setInterval(() => {
      const now = new Date();
      if (now.getHours() === 10 && now.getMinutes() === 0 && notificationsEnabled && dailyWord) {
        new Notification("Sanskrit Word of the Day", {
          body: `Today's word is "${dailyWord.sanskritWord}". Open the app to learn more!`,
          icon: "/favicon.ico"
        });
      }
    }, 60000); // Check every minute

    return () => clearInterval(interval);
  }, [notificationsEnabled, dailyWord]);

  const handleLogin = async () => {
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (err) {
      console.error("Login error:", err);
    }
  };

  const handleLogout = () => signOut(auth);

  const handleTranslate = async () => {
    if (!inputText.trim()) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await translateToSanskrit(inputText);
      setResult(data);
      
      const historyData = {
        ...data,
        originalText: inputText,
        timestamp: Date.now(),
      };

      if (user) {
        const historyRef = collection(db, 'users', user.uid, 'history');
        await addDoc(historyRef, historyData).catch(e => handleFirestoreError(e, OperationType.WRITE, `users/${user.uid}/history`));
      } else {
        const newItem: HistoryItem = {
          ...historyData,
          id: crypto.randomUUID(),
        };
        setHistory(prev => [newItem, ...prev].slice(0, 10));
      }
    } catch (err) {
      setError('Failed to translate. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleChallengeSubmit = async () => {
    if (!dailyWord || !user || !userProfile || isCheckingChallenge) return;
    
    const today = new Date().toISOString().split('T')[0];
    if (userProfile.lastChallengeDate === today) {
      setChallengeFeedback({ isCorrect: false, feedback: "You've already completed today's challenge!" });
      return;
    }

    setIsCheckingChallenge(true);
    try {
      const check = await checkTranslation(userChallengeInput, dailyWord.correctTranslation, dailyWord.sanskritWord);
      setChallengeFeedback(check);
      
      if (check.isCorrect) {
        const userRef = doc(db, 'users', user.uid);
        await updateDoc(userRef, {
          points: increment(10),
          lastChallengeDate: today
        }).catch(e => handleFirestoreError(e, OperationType.UPDATE, `users/${user.uid}`));
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsCheckingChallenge(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const clearHistory = async () => {
    if (user) {
      try {
        const promises = history.map(item => 
          deleteDoc(doc(db, 'users', user.uid, 'history', item.id))
        );
        await Promise.all(promises);
      } catch (err) {
        console.error("Error clearing history:", err);
      }
    } else {
      setHistory([]);
    }
  };

  const requestNotificationPermission = async () => {
    if (!("Notification" in window)) {
      alert("This browser does not support desktop notifications");
      return;
    }

    const permission = await Notification.requestPermission();
    if (permission === "granted") {
      setNotificationsEnabled(true);
    }
  };

  const handleSaveName = async () => {
    if (!tempName.trim() || !user) return;
    setIsSavingName(true);
    try {
      const userRef = doc(db, 'users', user.uid);
      await updateDoc(userRef, {
        displayName: tempName.trim()
      }).catch(e => handleFirestoreError(e, OperationType.UPDATE, `users/${user.uid}`));
      setShowNameModal(false);
    } catch (err) {
      console.error(err);
    } finally {
      setIsSavingName(false);
    }
  };

  const createWavHeader = (dataLength: number) => {
    const buffer = new ArrayBuffer(44);
    const view = new DataView(buffer);
    const sampleRate = 24000; // Gemini TTS default
    const numChannels = 1;
    const bitsPerSample = 16;

    /* RIFF identifier */
    view.setUint32(0, 0x52494646, false);
    /* file length */
    view.setUint32(4, 36 + dataLength, true);
    /* RIFF type */
    view.setUint32(8, 0x57415645, false);
    /* format chunk identifier */
    view.setUint32(12, 0x666d7420, false);
    /* format chunk length */
    view.setUint32(16, 16, true);
    /* sample format (raw) */
    view.setUint16(20, 1, true);
    /* channel count */
    view.setUint16(22, numChannels, true);
    /* sample rate */
    view.setUint32(24, sampleRate, true);
    /* byte rate (sample rate * block align) */
    view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
    /* block align (channel count * bytes per sample) */
    view.setUint16(32, numChannels * (bitsPerSample / 8), true);
    /* bits per sample */
    view.setUint16(34, bitsPerSample, true);
    /* data chunk identifier */
    view.setUint32(36, 0x64617461, false);
    /* data chunk length */
    view.setUint32(40, dataLength, true);

    return new Uint8Array(buffer);
  };

  const handleVoiceInput = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      console.error("Speech recognition is not supported in this browser.");
      return;
    }

    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognitionRef.current = recognition;
    
    recognition.continuous = false;
    recognition.interimResults = true;
    // Use browser language if available, otherwise fallback to en-US
    recognition.lang = navigator.language || 'en-US';

    recognition.onstart = () => {
      setIsListening(true);
      setError(null);
    };

    recognition.onend = () => {
      setIsListening(false);
      recognitionRef.current = null;
    };
    
    recognition.onerror = (event: any) => {
      const ignoredErrors = ['aborted', 'no-speech'];
      if (!ignoredErrors.includes(event.error)) {
        console.error("Speech recognition error", event.error);
        if (event.error === 'not-allowed') {
          setError("Microphone access denied. Please check your browser permissions.");
        } else if (event.error === 'audio-capture') {
          setError("Microphone not found or access blocked. Please ensure you've allowed microphone access in your browser settings and try opening the app in a new tab.");
        } else if (event.error === 'network') {
          setError("Network error during speech recognition. Please check your connection.");
        } else {
          setError(`Speech recognition error: ${event.error}`);
        }
      }
      setIsListening(false);
      recognitionRef.current = null;
    };

    recognition.onresult = (event: any) => {
      let finalTranscript = '';
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript;
        }
      }
      if (finalTranscript) {
        console.log("Speech recognized:", finalTranscript);
        setInputText(prev => prev + (prev ? ' ' : '') + finalTranscript);
      }
    };

    try {
      recognition.start();
    } catch (err) {
      console.error("Failed to start recognition", err);
      setIsListening(false);
    }
  };

  const handleVoiceOutput = async (text: string) => {
    if (isPlaying) {
      audio?.pause();
      setIsPlaying(false);
      return;
    }

    setIsPlaying(true);
    try {
      const base64Audio = await generateSpeech(text);
      if (base64Audio) {
        // Clean up previous audio URL if it exists
        if (audio) {
          URL.revokeObjectURL(audio.src);
        }

        const rawData = Uint8Array.from(atob(base64Audio), c => c.charCodeAt(0));
        const wavHeader = createWavHeader(rawData.length);
        const wavData = new Uint8Array(wavHeader.length + rawData.length);
        wavData.set(wavHeader);
        wavData.set(rawData, wavHeader.length);

        const audioBlob = new Blob([wavData], { type: 'audio/wav' });
        const url = URL.createObjectURL(audioBlob);
        const newAudio = new Audio(url);
        
        newAudio.onended = () => {
          setIsPlaying(false);
          URL.revokeObjectURL(url);
        };

        newAudio.onerror = (e) => {
          console.error("Audio element error:", e);
          setIsPlaying(false);
          URL.revokeObjectURL(url);
        };

        setAudio(newAudio);
        newAudio.play().catch(err => {
          console.error("Playback failed:", err);
          setIsPlaying(false);
        });
      } else {
        setIsPlaying(false);
      }
    } catch (err) {
      console.error("Audio playback error", err);
      setIsPlaying(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#fdfcf8] text-[#2c2c2c] font-serif selection:bg-ocean/10">
      {/* Header */}
      <header className="border-b border-ocean/10 py-6 px-6 bg-white/50 backdrop-blur-sm sticky top-0 z-10">
        <div className="max-w-5xl mx-auto flex justify-between items-center">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-ocean rounded-full text-white">
              <Languages size={24} />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-ocean">संस्कृतम्</h1>
              <p className="text-xs uppercase tracking-[0.2em] text-forest font-sans font-semibold">Sanskrit Translator</p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            {userProfile && (
              <div className="hidden md:flex items-center gap-2 px-4 py-2 bg-ocean/5 rounded-full border border-ocean/10">
                <Trophy size={16} className="text-saffron" />
                <span className="font-sans font-bold text-sm text-ocean">{userProfile.displayName || 'User'}: {userProfile.points} pts</span>
              </div>
            )}
            
            <button 
              onClick={() => setShowHistory(!showHistory)}
              className="p-2 hover:bg-ocean/5 rounded-full transition-colors relative"
              title="History"
            >
              <History size={20} className="text-ocean" />
              {history.length > 0 && (
                <span className="absolute top-0 right-0 w-2 h-2 bg-saffron rounded-full border-2 border-white"></span>
              )}
            </button>

            <button 
              onClick={requestNotificationPermission}
              className={`p-2 rounded-full transition-colors ${notificationsEnabled ? 'text-saffron hover:bg-saffron/10' : 'text-ocean hover:bg-ocean/5'}`}
              title={notificationsEnabled ? "Notifications Enabled" : "Enable Daily Notifications"}
            >
              {notificationsEnabled ? <Bell size={20} /> : <BellOff size={20} />}
            </button>

            {isAuthReady && (
              user ? (
                <div className="relative">
                  <button 
                    onClick={() => setShowProfileMenu(!showProfileMenu)}
                    className="flex items-center gap-2 p-1 hover:bg-ocean/5 rounded-full transition-all border border-transparent hover:border-ocean/10"
                  >
                    {user.photoURL ? (
                      <img 
                        src={user.photoURL} 
                        alt="Profile" 
                        className="w-8 h-8 rounded-full border border-ocean/10"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-ocean text-white flex items-center justify-center">
                        <UserIcon size={16} />
                      </div>
                    )}
                  </button>

                  <AnimatePresence>
                    {showProfileMenu && (
                      <>
                        <div 
                          className="fixed inset-0 z-20" 
                          onClick={() => setShowProfileMenu(false)}
                        />
                        <motion.div
                          initial={{ opacity: 0, y: 10, scale: 0.95 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 10, scale: 0.95 }}
                          className="absolute right-0 mt-2 w-72 bg-white border border-ocean/10 rounded-3xl shadow-xl z-30 overflow-hidden"
                        >
                          <div className="p-6 bg-[#fdfcf8] border-b border-ocean/10">
                            <div className="flex items-center gap-4 mb-4">
                              {user.photoURL ? (
                                <img 
                                  src={user.photoURL} 
                                  alt="Profile" 
                                  className="w-12 h-12 rounded-full border-2 border-white shadow-sm"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <div className="w-12 h-12 rounded-full bg-ocean text-white flex items-center justify-center text-xl">
                                  {userProfile?.displayName?.[0] || user.email?.[0] || '?'}
                                </div>
                              )}
                              <div className="overflow-hidden">
                                <p className="font-bold text-ocean truncate">{userProfile?.displayName || 'User'}</p>
                                <div className="flex items-center gap-1 text-ocean/60 text-xs">
                                  <Mail size={12} />
                                  <p className="truncate">{user.email}</p>
                                </div>
                              </div>
                            </div>
                            
                            <div className="grid grid-cols-2 gap-2">
                              <div className="bg-white p-3 rounded-2xl border border-ocean/10 text-center">
                                <p className="text-[10px] uppercase tracking-wider text-ocean/50 font-sans font-bold mb-1">Points</p>
                                <p className="text-xl font-bold text-saffron">{userProfile?.points || 0}</p>
                              </div>
                              <div className="bg-white p-3 rounded-2xl border border-ocean/10 text-center">
                                <p className="text-[10px] uppercase tracking-wider text-ocean/50 font-sans font-bold mb-1">Rank</p>
                                <p className="text-xl font-bold text-forest">#{Math.floor((userProfile?.points || 0) / 50) + 1}</p>
                              </div>
                            </div>
                          </div>

                          <div className="p-2">
                            <button 
                              onClick={() => {
                                setShowHistory(true);
                                setShowProfileMenu(false);
                              }}
                              className="w-full flex items-center gap-3 px-4 py-3 hover:bg-ocean/5 text-ocean rounded-2xl transition-colors text-sm font-sans font-bold"
                            >
                              <History size={18} />
                              <span>Translation History</span>
                            </button>
                            <button 
                              onClick={() => {
                                handleLogout();
                                setShowProfileMenu(false);
                              }}
                              className="w-full flex items-center gap-3 px-4 py-3 hover:bg-red-50 text-red-600 rounded-2xl transition-colors text-sm font-sans font-bold"
                            >
                              <LogOut size={18} />
                              <span>Sign Out</span>
                            </button>
                          </div>
                        </motion.div>
                      </>
                    )}
                  </AnimatePresence>
                </div>
              ) : (
                <button 
                  onClick={handleLogin}
                  className="flex items-center gap-2 px-5 py-2 bg-ocean text-white rounded-full transition-all text-sm font-sans font-medium hover:bg-ocean-dark shadow-sm"
                >
                  <LogIn size={18} />
                  <span>Login</span>
                </button>
              )
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-12 grid grid-cols-1 lg:grid-cols-3 gap-12">
        
        {/* Left Column: Translator */}
        <div className="lg:col-span-2 space-y-8">
          <section className="space-y-4">
            {error && (
              <motion.div 
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-red-50 border border-red-100 text-red-600 px-6 py-4 rounded-3xl flex items-center gap-3 text-sm font-sans"
              >
                <AlertCircle size={18} />
                <p>{error}</p>
                <button onClick={() => setError(null)} className="ml-auto hover:bg-red-100 p-1 rounded-full transition-colors">
                  <Check size={14} />
                </button>
              </motion.div>
            )}
            <div className="relative">
              <textarea
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Enter text to translate..."
                className="w-full h-48 p-8 bg-white border border-ocean/10 rounded-[32px] shadow-sm focus:ring-2 focus:ring-ocean/20 focus:border-ocean/30 outline-none transition-all resize-none text-xl leading-relaxed italic"
              />
              <div className="absolute bottom-6 left-6 flex gap-3">
                {((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition) && (
                  <button
                    onClick={handleVoiceInput}
                    className={`px-4 py-3 rounded-full transition-all shadow-lg active:scale-95 flex items-center gap-2 ${isListening ? 'bg-red-500 text-white animate-pulse' : 'bg-ocean/5 text-ocean hover:bg-ocean/10'}`}
                    title={isListening ? "Stop Listening" : "Voice Input"}
                  >
                    {isListening ? <MicOff size={20} /> : <Mic size={20} />}
                    <span className="text-xs font-bold uppercase tracking-wider">
                      {isListening ? "Listening..." : "Speak"}
                    </span>
                  </button>
                )}
                {inputText.trim() && (
                  <button
                    onClick={() => handleVoiceOutput(inputText)}
                    className={`p-4 rounded-full transition-all shadow-lg active:scale-95 bg-ocean/5 text-ocean hover:bg-ocean/10 flex items-center justify-center ${isPlaying ? 'opacity-50' : ''}`}
                    title="Listen to Input"
                    disabled={isPlaying}
                  >
                    <Volume2 size={24} />
                  </button>
                )}
              </div>
              <button
                onClick={handleTranslate}
                disabled={isLoading || !inputText.trim()}
                className="absolute bottom-6 right-6 bg-ocean text-white px-8 py-4 rounded-full flex items-center gap-3 hover:bg-ocean-dark disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-lg hover:shadow-xl active:scale-95"
              >
                {isLoading ? <Loader2 className="animate-spin" size={24} /> : <Send size={24} />}
                <span className="font-sans font-bold text-lg">Translate</span>
              </button>
            </div>
          </section>

          <AnimatePresence mode="wait">
            {result && !isLoading && (
              <motion.section
                key="result"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="bg-white border border-ocean/10 rounded-[40px] p-10 shadow-sm space-y-8 relative overflow-hidden"
              >
                <div className="absolute top-0 right-0 p-6 opacity-5">
                  <Sparkles size={160} className="text-ocean" />
                </div>

                <div className="flex justify-between items-start">
                  <div>
                    <span className="inline-block px-4 py-1.5 bg-forest/10 text-forest rounded-full text-xs uppercase tracking-widest font-sans font-bold mb-4">
                      Detected: {result.detectedLanguage}
                    </span>
                    <h2 className="text-5xl font-bold text-ocean leading-tight mb-2 flex items-center gap-4">
                      {result.sanskritTranslation}
                      <button 
                        onClick={() => handleVoiceOutput(result.sanskritTranslation)}
                        className="p-2 hover:bg-ocean/5 rounded-full text-ocean transition-all"
                        title="Listen to Pronunciation"
                      >
                        <Volume2 size={24} />
                      </button>
                    </h2>
                    <p className="text-2xl italic text-forest opacity-70">{result.transliteration}</p>
                    {result.pronunciationGuide && (
                      <div className="flex items-center gap-2 mt-2">
                        <p className="text-sm font-mono text-ocean opacity-50 tracking-wider">
                          Pronunciation: {result.pronunciationGuide}
                        </p>
                        <button 
                          onClick={() => handleVoiceOutput(result.sanskritTranslation)}
                          className="p-1 hover:bg-ocean/5 rounded-full text-ocean opacity-40 hover:opacity-100 transition-all"
                        >
                          <Volume2 size={14} />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleVoiceOutput(result.sanskritTranslation)}
                      className={`p-4 rounded-full transition-colors ${isPlaying ? 'bg-saffron/10 text-saffron' : 'hover:bg-ocean/5 text-ocean'}`}
                      title="Listen to Translation"
                    >
                      {isPlaying ? <VolumeX size={24} /> : <Volume2 size={24} />}
                    </button>
                    <button
                      onClick={() => copyToClipboard(result.sanskritTranslation)}
                      className="p-4 hover:bg-ocean/5 rounded-full transition-colors text-ocean"
                    >
                      {copied ? <Check size={24} /> : <Copy size={24} />}
                    </button>
                  </div>
                </div>

                <div className="h-px bg-ocean/10 w-full" />

                <div>
                  <h3 className="text-xs uppercase tracking-widest text-ocean font-sans font-bold mb-3 opacity-50">English Meaning</h3>
                  <p className="text-xl text-[#2c2c2c] leading-relaxed italic">{result.meaning}</p>
                </div>

                {result.detectedLanguage.toLowerCase() !== 'english' && (
                  <div>
                    <h3 className="text-xs uppercase tracking-widest text-ocean font-sans font-bold mb-3 opacity-50">{result.detectedLanguage} Meaning</h3>
                    <p className="text-xl text-[#2c2c2c] leading-relaxed italic">{result.meaningInInputLang}</p>
                  </div>
                )}
              </motion.section>
            )}
          </AnimatePresence>
        </div>

        {/* Right Column: Daily Challenge & Stats */}
        <div className="space-y-8">
          {/* Daily Challenge Card */}
          <section className="bg-forest text-white rounded-[40px] p-8 shadow-xl relative overflow-hidden">
            <div className="absolute top-0 right-0 p-4 opacity-10">
              <Calendar size={100} />
            </div>
            
            <div className="flex items-center gap-2 mb-6">
              <Sparkles size={20} className="text-saffron" />
              <h2 className="text-xs uppercase tracking-[0.3em] font-sans font-bold">Word of the Day</h2>
            </div>

            {dailyWord ? (
              <div className="space-y-6">
                <div className="text-center py-4 relative group">
                  <h3 className="text-4xl font-bold mb-2">{dailyWord.sanskritWord}</h3>
                  <p className="text-sm opacity-70 italic">{dailyWord.transliteration}</p>
                  <button
                    onClick={() => handleVoiceOutput(dailyWord.sanskritWord)}
                    className="absolute top-0 right-0 p-2 bg-white/10 rounded-full hover:bg-white/20 transition-all"
                    title="Listen to Pronunciation"
                  >
                    <Volume2 size={16} />
                  </button>
                </div>

                {user ? (
                  userProfile?.lastChallengeDate === new Date().toISOString().split('T')[0] ? (
                    <div className="bg-white/10 rounded-3xl p-6 text-center border border-white/20">
                      <Check className="mx-auto mb-2 text-saffron" size={32} />
                      <p className="font-sans font-medium text-sm">Challenge Completed!</p>
                      <p className="text-xs opacity-60 mt-1">+10 points earned</p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <p className="text-sm font-sans opacity-80 text-center">What does this word mean in English?</p>
                      <input 
                        type="text"
                        value={userChallengeInput}
                        onChange={(e) => setUserChallengeInput(e.target.value)}
                        placeholder="Your translation..."
                        className="w-full bg-white/10 border border-white/20 rounded-2xl px-4 py-3 outline-none focus:bg-white/20 transition-all placeholder:text-white/40"
                      />
                      <button 
                        onClick={handleChallengeSubmit}
                        disabled={isCheckingChallenge || !userChallengeInput.trim()}
                        className="w-full bg-saffron text-white py-3 rounded-2xl font-sans font-bold hover:bg-saffron/90 transition-all disabled:opacity-50"
                      >
                        {isCheckingChallenge ? <Loader2 className="animate-spin mx-auto" size={20} /> : "Submit & Earn Points"}
                      </button>
                    </div>
                  )
                ) : (
                  <div className="bg-black/20 rounded-3xl p-6 text-center">
                    <p className="text-sm font-sans mb-4">Login to participate in daily challenges and earn points!</p>
                    <button onClick={handleLogin} className="text-xs uppercase tracking-widest font-bold underline">Login with Google</button>
                  </div>
                )}

                {challengeFeedback && (
                  <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={`p-4 rounded-2xl text-sm font-sans ${challengeFeedback.isCorrect ? 'bg-saffron/20 border border-saffron/30' : 'bg-red-500/20 border border-red-500/30'}`}
                  >
                    <div className="flex gap-2">
                      {challengeFeedback.isCorrect ? <Check size={16} /> : <AlertCircle size={16} />}
                      <p>{challengeFeedback.feedback}</p>
                    </div>
                  </motion.div>
                )}
              </div>
            ) : (
              <div className="flex justify-center py-12">
                <Loader2 className="animate-spin opacity-50" size={32} />
              </div>
            )}
          </section>

          {/* Points Info Card */}
          {userProfile && (
            <section className="bg-white border border-ocean/10 rounded-[40px] p-8 shadow-sm">
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-xs uppercase tracking-widest font-sans font-bold text-ocean opacity-60">Your Progress</h3>
                <Trophy size={20} className="text-saffron" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-5xl font-bold text-ocean">{userProfile.points}</span>
                <span className="text-sm font-sans font-bold text-ocean opacity-60">Points</span>
              </div>
              <div className="mt-6 pt-6 border-t border-ocean/5">
                <p className="text-xs text-ocean opacity-70 leading-relaxed">
                  Earn points by completing daily challenges. Each correct translation adds 10 points to your profile.
                </p>
              </div>
            </section>
          )}
        </div>
      </main>

      {/* History Drawer */}
      <AnimatePresence>
        {showHistory && (
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            className="fixed inset-y-0 right-0 w-full max-w-md bg-white shadow-2xl z-50 border-l border-ocean/10 flex flex-col"
          >
            <div className="p-6 border-b border-ocean/10 flex justify-between items-center bg-[#fdfcf8]">
              <h2 className="text-xl font-bold text-ocean">Recent Translations</h2>
              <div className="flex items-center gap-2">
                {history.length > 0 && (
                  <button 
                    onClick={clearHistory}
                    className="p-2 hover:bg-red-50 text-red-500 rounded-full transition-colors"
                    title="Clear All History"
                  >
                    <Trash2 size={20} />
                  </button>
                )}
                <button onClick={() => setShowHistory(false)} className="p-2 hover:bg-ocean/5 rounded-full transition-colors">
                  <Check size={20} className="text-ocean" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-[#fdfcf8]">
              {history.length === 0 ? (
                <div className="text-center py-20 text-ocean opacity-50 italic">No recent translations</div>
              ) : (
                history.map((item) => (
                  <div 
                    key={item.id} 
                    className="group p-6 bg-white border border-ocean/10 rounded-3xl hover:shadow-lg transition-all relative"
                  >
                    <div className="flex justify-between items-start mb-4">
                      <span className="px-3 py-1 bg-ocean/5 text-ocean rounded-full text-[10px] uppercase tracking-widest font-sans font-bold opacity-70">
                        {item.detectedLanguage}
                      </span>
                      <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            copyToClipboard(item.sanskritTranslation);
                          }}
                          className="p-2 hover:bg-ocean/5 rounded-full text-ocean transition-colors"
                          title="Copy Translation"
                        >
                          <Copy size={14} />
                        </button>
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            setInputText(item.originalText);
                            setResult(item);
                            setShowHistory(false);
                          }}
                          className="p-2 hover:bg-ocean/5 rounded-full text-ocean transition-colors"
                          title="Re-translate"
                        >
                          <Languages size={14} />
                        </button>
                      </div>
                    </div>
                    
                    <div className="space-y-2">
                      <p className="text-sm text-ocean opacity-60 italic line-clamp-2">"{item.originalText}"</p>
                      <h4 className="text-2xl font-bold text-ocean leading-tight">{item.sanskritTranslation}</h4>
                      <p className="text-sm italic text-forest opacity-50">{item.transliteration}</p>
                    </div>

                    <div className="mt-4 pt-4 border-t border-ocean/5 flex justify-between items-center">
                      <p className="text-[10px] text-ocean opacity-40 font-sans font-bold uppercase tracking-widest">
                        {new Date(item.timestamp).toLocaleDateString()}
                      </p>
                      <button 
                        onClick={() => handleVoiceOutput(item.sanskritTranslation)}
                        className="text-ocean opacity-40 hover:opacity-100 transition-opacity"
                      >
                        <Volume2 size={14} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <footer className="max-w-5xl mx-auto px-6 py-12 text-center border-t border-ocean/10 mt-12">
        <p className="text-xs uppercase tracking-[0.3em] text-ocean font-sans font-bold opacity-40">
          Sanskrit AI Translator & Learning Platform
        </p>
      </footer>

      {/* Name Modal */}
      <AnimatePresence>
        {showNameModal && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-6 bg-black/40 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="bg-white rounded-[40px] p-8 max-w-md w-full shadow-2xl border border-ocean/10"
            >
              <h2 className="text-2xl font-bold text-ocean mb-2">Welcome!</h2>
              <p className="text-ocean opacity-70 mb-6 font-sans">Please enter your name to personalize your profile and track your progress.</p>
              
              <input 
                type="text"
                value={tempName}
                onChange={(e) => setTempName(e.target.value)}
                placeholder="Your Name"
                className="w-full px-6 py-4 bg-ocean/5 border border-ocean/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-ocean/20 font-sans mb-6"
                autoFocus
              />
              
              <button 
                onClick={handleSaveName}
                disabled={!tempName.trim() || isSavingName}
                className="w-full bg-ocean text-white py-4 rounded-2xl font-sans font-bold hover:bg-ocean-dark transition-all disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {isSavingName ? <Loader2 className="animate-spin" size={20} /> : 'Save and Continue'}
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
