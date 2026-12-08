import type { Provider } from '@angular/core';
import { AUTH_CLIENT, type AuthClientLike } from '../auth-client';

export function provideFakeAuthClient(fake: FakeAuthClient): Provider {
  return { provide: AUTH_CLIENT, useValue: Promise.resolve(fake as unknown as AuthClientLike) };
}

interface SessionValue {
  data: { session: { id: string }; user: { id: string; name: string } } | null;
  error: { status: number; statusText: string } | Error | null;
  isPending: boolean;
  isRefetching: boolean;
  refetch: () => Promise<void>;
}

export class FakeAuthClient {
  private readonly refetch = () => {
    this.refetches++;
    this.emitChecking();
    return Promise.resolve();
  };
  private value: SessionValue = {
    data: null,
    error: null,
    isPending: true,
    isRefetching: false,
    refetch: this.refetch,
  };
  private readonly listeners = new Set<(value: SessionValue) => void>();

  refetches = 0;

  nextToken: string | null = 'jwt';
  tokenRequests = 0;
  tokenThrows: Error | null = null;
  nextSignUpError: { status: number; code?: string; message?: string } | null = null;
  signUpThrows: Error | null = null;
  holdSignUp = false;
  /** Sending on: the server answers a sign-up with `token: null` and sets no session. */
  signUpWithoutSession = false;
  private release: (() => void) | null = null;
  readonly signUps: Record<string, unknown>[] = [];
  nextSignInError: {
    status: number;
    code?: string;
    message?: string;
    retryAfterSeconds?: number;
  } | null = null;
  signInThrows: Error | null = null;
  /** Answers for the next sign-ins, in order, before `nextSignInError` applies: `null` is a success. */
  readonly queuedSignIns: ({ status: number; code?: string } | null)[] = [];
  holdSignIn = false;
  private releaseHeldSignIn: (() => void) | null = null;
  readonly signIns: Record<string, unknown>[] = [];
  signOuts = 0;
  signOutRejects = false;
  holdSignOut = false;
  private releaseHeldSignOut: (() => void) | null = null;
  private readonly signOutHoldWaiters: (() => void)[] = [];
  storedCookie = 'better-auth.session_token=stored';
  getCookieThrows: Error | null = null;
  holdTokens = false;
  private readonly heldTokens: (() => void)[] = [];

  get sessionListeners(): number {
    return this.listeners.size;
  }

  emitSession(session: { id: string } | null, userId = 'u1'): void {
    this.set({
      ...this.value,
      data: session ? { session, user: { id: userId, name: 'Maya Okafor' } } : null,
      error: null,
      isPending: false,
      isRefetching: false,
    });
  }

  emitPending(): void {
    this.set({ ...this.value, isPending: true, isRefetching: true });
  }

  /** As Better Auth's session store does when a check starts: pending only while it has no session yet. */
  emitChecking(): void {
    this.set({ ...this.value, isPending: this.value.data === null, isRefetching: true });
  }

  /** A failed check: Better Auth keeps the last session except on a 401. */
  emitError(error: { status: number; statusText: string } | Error): void {
    const unauthorized = !(error instanceof Error) && error.status === 401;
    this.set({
      ...this.value,
      data: unauthorized ? null : this.value.data,
      error,
      isPending: false,
      isRefetching: false,
    });
  }

  readonly useSession = {
    subscribe: (listener: (value: SessionValue) => void) => {
      this.listeners.add(listener);
      listener(this.value);
      return () => {
        this.listeners.delete(listener);
      };
    },
  };

  readonly getCookie = () => {
    if (this.getCookieThrows) throw this.getCookieThrows;
    return this.storedCookie;
  };

  readonly convex = {
    token: async () => {
      this.tokenRequests++;
      if (this.holdTokens) await new Promise<void>((resolve) => this.heldTokens.push(resolve));
      if (this.tokenThrows) throw this.tokenThrows;
      const token = this.nextToken;
      return token === null
        ? { data: null, error: { status: 401, statusText: 'Unauthorized' } }
        : { data: { token }, error: null };
    },
  };

  releaseTokens(): void {
    this.holdTokens = false;
    for (const release of this.heldTokens.splice(0)) release();
  }

  readonly signUp = {
    email: async (body: Record<string, unknown>) => {
      this.signUps.push(body);
      if (this.holdSignUp) await new Promise<void>((resolve) => (this.release = resolve));
      if (this.signUpThrows) throw this.signUpThrows;
      const error = this.nextSignUpError;
      if (error) return { data: null, error: { statusText: '', ...error } };
      if (this.signUpWithoutSession)
        return { data: { token: null, user: { id: 'u1' } }, error: null };
      this.storedCookie = 'better-auth.session_token=t';
      return { data: { token: 't', user: { id: 'u1' } }, error: null };
    },
  };

  readonly socialSignIns: Record<string, unknown>[] = [];
  nextSocialError: { status: number; code?: string } | null = null;
  socialThrows: Error | null = null;
  holdSocial = false;
  private releaseHeldSocial: (() => void) | null = null;

  /** One-time tokens the server would accept once; each stores a session when exchanged. */
  readonly oneTimeTokens = new Set<string>();
  readonly verifiedOneTimeTokens: string[] = [];

  readonly crossDomain = {
    oneTimeToken: {
      verify: ({ token }: { token: string }): Promise<unknown> => {
        this.verifiedOneTimeTokens.push(token);
        if (!this.oneTimeTokens.delete(token)) {
          return Promise.resolve({ data: null, error: { status: 400, statusText: 'Bad Request' } });
        }
        this.storedCookie = `better-auth.session_token=${token}-session`;
        return Promise.resolve({ data: { session: { token: `${token}-session` } }, error: null });
      },
    },
  };

  readonly signIn = {
    social: async (body: Record<string, unknown>) => {
      this.socialSignIns.push(body);
      if (this.holdSocial) {
        await new Promise<void>((resolve) => (this.releaseHeldSocial = resolve));
      }
      if (this.socialThrows) throw this.socialThrows;
      const error = this.nextSocialError;
      return error
        ? { data: null, error: { statusText: '', ...error } }
        : {
            data: { url: 'https://accounts.google.com/o/oauth2/v2/auth', redirect: true },
            error: null,
          };
    },
    email: async (body: Record<string, unknown>) => {
      this.signIns.push(body);
      if (this.holdSignIn) await new Promise<void>((resolve) => (this.releaseHeldSignIn = resolve));
      if (this.signInThrows) throw this.signInThrows;
      const error =
        this.queuedSignIns.length > 0 ? this.queuedSignIns.shift() : this.nextSignInError;
      if (!error) this.storedCookie = 'better-auth.session_token=t';
      return error
        ? { data: null, error: { statusText: '', ...error } }
        : { data: { token: 't', user: { id: 'u1' } }, error: null };
    },
  };

  releaseSocial(): void {
    this.releaseHeldSocial?.();
    this.releaseHeldSocial = null;
  }

  releaseSignIn(): void {
    this.releaseHeldSignIn?.();
    this.releaseHeldSignIn = null;
  }

  releaseSignUp(): void {
    this.release?.();
    this.release = null;
  }

  readonly signOut = async () => {
    this.signOuts++;
    if (this.holdSignOut) {
      await new Promise<void>((resolve) => {
        this.releaseHeldSignOut = resolve;
        for (const reached of this.signOutHoldWaiters.splice(0)) reached();
      });
    }
    if (this.signOutRejects) throw new Error('network');
    this.storedCookie = '';
    this.emitSession(null);
    return { data: { success: true }, error: null };
  };

  signOutHeld(): Promise<void> {
    if (this.releaseHeldSignOut) return Promise.resolve();
    return new Promise<void>((resolve) => this.signOutHoldWaiters.push(resolve));
  }

  releaseSignOut(): void {
    this.releaseHeldSignOut?.();
    this.releaseHeldSignOut = null;
  }

  private set(value: SessionValue): void {
    this.value = value;
    for (const listener of [...this.listeners]) listener(value);
  }
}
