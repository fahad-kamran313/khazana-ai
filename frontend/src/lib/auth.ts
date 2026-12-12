import { FirebaseError, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';
import { create } from 'zustand';
import { getAuthEmulatorUrl, getFirebaseConfig } from '../config/env';

export interface AuthUser {
  uid: string;
  name: string | null;
  email: string | null;
}

interface AuthState {
  /** False until Firebase has restored, or ruled out, an earlier sign-in. */
  ready: boolean;
  user: AuthUser | null;
}

const config = getFirebaseConfig();
export const isAuthConfigured = config !== null;

export const useAuthStore = create<AuthState>(() => ({ ready: !isAuthConfigured, user: null }));

const auth: Auth | null = config ? getAuth(initializeApp(config)) : null;
const emulatorUrl = getAuthEmulatorUrl();
if (auth && emulatorUrl) connectAuthEmulator(auth, emulatorUrl, { disableWarnings: true });

const toAuthUser = (user: User | null): AuthUser | null =>
  user ? { uid: user.uid, name: user.displayName?.trim() || null, email: user.email } : null;

if (auth) onAuthStateChanged(auth, (user) => useAuthStore.setState({ ready: true, user: toAuthUser(user) }));

function requireAuth(): Auth {
  if (!auth) throw new Error('Sign-in is not configured');
  return auth;
}

export async function signInWithGoogle(): Promise<void> {
  await signInWithPopup(requireAuth(), new GoogleAuthProvider());
}

export async function signInWithPassword(email: string, password: string): Promise<void> {
  await signInWithEmailAndPassword(requireAuth(), email, password);
}

export async function createAccount(name: string, email: string, password: string): Promise<void> {
  const { user } = await createUserWithEmailAndPassword(requireAuth(), email, password);
  // The account exists from here on, so a failed name update must not look like a failed sign-up.
  await updateProfile(user, { displayName: name }).catch(() => undefined);
  if (requireAuth().currentUser?.uid === user.uid) useAuthStore.setState({ user: toAuthUser(user) });
}

/** Resolves for unknown addresses too, so the page never reveals who has an account. */
export async function requestPasswordReset(email: string): Promise<void> {
  try {
    await sendPasswordResetEmail(requireAuth(), email);
  } catch (err) {
    if (err instanceof FirebaseError && err.code === 'auth/user-not-found') return;
    throw err;
  }
}

export async function signOut(): Promise<void> {
  if (auth) await firebaseSignOut(auth);
}

/** Current ID token, refreshed by Firebase when it is about to expire. */
export async function getIdToken(): Promise<string | null> {
  return (await auth?.currentUser?.getIdToken()) ?? null;
}

const MESSAGES: Record<string, string> = {
  'auth/invalid-credential': 'That email and password do not match an account.',
  'auth/user-not-found': 'That email and password do not match an account.',
  'auth/wrong-password': 'That email and password do not match an account.',
  'auth/invalid-email': 'Enter a full email address, like name@example.com.',
  'auth/email-already-in-use': 'An account with this email already exists. Sign in instead.',
  'auth/weak-password': 'Choose a longer password, at least 8 characters.',
  'auth/password-does-not-meet-requirements': 'Choose a stronger password, at least 8 characters.',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes, or reset your password.',
  'auth/user-disabled': 'This account has been disabled.',
  'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this site and try again.',
  'auth/network-request-failed': 'No connection. Check your internet and try again.',
  'auth/configuration-not-found': 'Sign-in is not switched on for this site yet. You can still open the demo map.',
  'auth/operation-not-allowed': 'This way of signing in is not switched on for this site yet.',
  'auth/unauthorized-domain': 'Google sign-in is not set up for this web address yet.',
};
const SILENT = new Set(['auth/popup-closed-by-user', 'auth/cancelled-popup-request']);

/** A sentence for the user, or null when they simply closed the Google window. */
export function describeAuthError(err: unknown): string | null {
  const code = err instanceof FirebaseError ? err.code : '';
  if (SILENT.has(code)) return null;
  return MESSAGES[code] ?? 'Something went wrong. Try again.';
}
