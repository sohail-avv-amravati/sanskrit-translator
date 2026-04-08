import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { initializeFirestore } from 'firebase/firestore';
import localConfig from '../firebase-applet-config.json';

// Prioritize localConfig (from set_up_firebase) over environment variables in the preview environment
const firebaseConfig = {
  apiKey: localConfig.apiKey || import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: localConfig.authDomain || import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: localConfig.projectId || import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: localConfig.storageBucket || import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: localConfig.messagingSenderId || import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: localConfig.appId || import.meta.env.VITE_FIREBASE_APP_ID,
};

const app = initializeApp(firebaseConfig);
const dbId = localConfig.firestoreDatabaseId || import.meta.env.VITE_FIREBASE_DATABASE_ID;

// Initialize Firestore with long polling for better compatibility in sandboxed environments
export const db = initializeFirestore(app, {
  experimentalForceLongPolling: true,
}, (dbId === '(default)' || !dbId) ? undefined : dbId);

export const auth = getAuth(app);
