// ============================================================================
// FIREBASE CONFIG
// ============================================================================
import { initializeApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: "AIzaSyCtwKp6zjGoM4H8KdfBGOR9eqFNXbBNo7M",
  authDomain: "gator-sports.firebaseapp.com",
  projectId: "gator-sports",
  storageBucket: "gator-sports.firebasestorage.app",
  messagingSenderId: "757955653684",
  appId: "1:757955653684:web:92f268c633696db7501a61"
};

const app = initializeApp(firebaseConfig);
const auth: Auth = getAuth(app);
const db: Firestore = getFirestore(app);

export { auth, db };