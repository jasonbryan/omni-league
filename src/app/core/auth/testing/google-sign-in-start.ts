import {
  GOOGLE_SIGN_IN_NONCE_PARAM,
  GOOGLE_SIGN_IN_STARTED_KEY,
  type GoogleSignInStart,
} from '../one-time-token';

export function storeGoogleSignInStart(start: GoogleSignInStart): void {
  sessionStorage.setItem(GOOGLE_SIGN_IN_STARTED_KEY, JSON.stringify(start));
}

export function recordedGoogleSignInStart(): GoogleSignInStart {
  const stored = sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY);
  if (stored === null) throw new Error('this tab has recorded no Google sign-in start');
  return JSON.parse(stored) as GoogleSignInStart;
}

export function withRecordedNonce(path: string): string {
  return `${path}?${GOOGLE_SIGN_IN_NONCE_PARAM}=${recordedGoogleSignInStart().nonce}`;
}

/** Browsers define `crypto.randomUUID` only in secure contexts. */
export function removeRandomUUID(): () => void {
  const crypto = window.crypto;
  const own = Object.getOwnPropertyDescriptor(crypto, 'randomUUID');
  Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
  return () => {
    if (own) Object.defineProperty(crypto, 'randomUUID', own);
    else delete (crypto as Partial<Crypto>).randomUUID;
  };
}
