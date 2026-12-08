import { TestBed } from '@angular/core/testing';
import { AUTH_CLIENT } from './auth-client';
import { AuthService } from './auth.service';
import type { GoogleSignInInput, GoogleSignInResult } from './google-auth';
import { GOOGLE_SIGN_IN_STARTED_KEY, GOOGLE_SIGN_IN_STARTED_LIMIT_MS } from './one-time-token';
import { FakeAuthClient, provideFakeAuthClient } from './testing/fake-auth-client';

const GOOGLE_INPUT: GoogleSignInInput = {
  callbackURL: '/app',
  errorCallbackURL: '/sign-in?returnTo=%2Fapp',
  signUp: false,
};

const answering = (result: GoogleSignInResult) => () => Promise.resolve(result);

describe('AuthService after a Google return', () => {
  let client: FakeAuthClient;
  let start: string;

  beforeEach(() => {
    client = new FakeAuthClient();
    client.storedCookie = '';
    start = `${location.pathname}${location.search}${location.hash}`;
  });

  afterEach(() => {
    history.replaceState(null, '', start);
    sessionStorage.clear();
  });

  function startedGoogleSignIn(at = Date.now()): void {
    sessionStorage.setItem(GOOGLE_SIGN_IN_STARTED_KEY, String(at));
  }

  function blockSessionStorage() {
    return vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });
  }

  function arriveAt(url: string, state: unknown = { navigationId: 1 }): number {
    history.pushState(state, '', url);
    return history.length;
  }

  function configure(fake: FakeAuthClient | null = client) {
    TestBed.configureTestingModule({
      providers: [fake ? provideFakeAuthClient(fake) : { provide: AUTH_CLIENT, useValue: null }],
    });
    return TestBed.inject(AuthService);
  }

  it('exchanges the token once in the tab that started Google sign-in, signs in, and removes the record', async () => {
    client.oneTimeTokens.add('ott-1');
    startedGoogleSignIn();
    arriveAt('/leagues/sunset/register?ott=ott-1');
    const auth = configure();
    await expect(auth.isSignedIn()).resolves.toBe(true);
    expect(client.verifiedOneTimeTokens).toEqual(['ott-1']);
    expect(client.sessionListeners).toBe(1);
    expect(sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY)).toBeNull();
  });

  it('removes a token this tab did not ask for, never sends it, and keeps the stored session', async () => {
    client.storedCookie = 'better-auth.session_token=mine';
    client.oneTimeTokens.add('someone-elses');
    arriveAt('/leagues/sunset/register?ott=someone-elses');
    const auth = configure();
    await expect(auth.isSignedIn()).resolves.toBe(true);
    expect(client.verifiedOneTimeTokens).toEqual([]);
    expect(client.storedCookie).toBe('better-auth.session_token=mine');
    expect(location.search).toBe('');
  });

  it('with no stored session, stays signed out on a token this tab did not ask for', async () => {
    client.oneTimeTokens.add('someone-elses');
    arriveAt('/app?ott=someone-elses');
    const auth = configure();
    await expect(auth.isSignedIn()).resolves.toBe(false);
    expect(client.verifiedOneTimeTokens).toEqual([]);
    expect(client.storedCookie).toBe('');
  });

  it('does not exchange when this tab started Google sign-in longer ago than the OAuth state lives', async () => {
    client.oneTimeTokens.add('ott-1');
    startedGoogleSignIn(Date.now() - GOOGLE_SIGN_IN_STARTED_LIMIT_MS - 1);
    arriveAt('/app?ott=ott-1');
    const auth = configure();
    await expect(auth.isSignedIn()).resolves.toBe(false);
    expect(client.verifiedOneTimeTokens).toEqual([]);
    expect(sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY)).toBeNull();
  });

  it.each(['', 'not-a-time'])('does not exchange when the stored record is %j', async (record) => {
    client.oneTimeTokens.add('ott-1');
    sessionStorage.setItem(GOOGLE_SIGN_IN_STARTED_KEY, record);
    arriveAt('/app?ott=ott-1');
    await configure().isSignedIn();
    expect(client.verifiedOneTimeTokens).toEqual([]);
  });

  it('does not exchange when the stored start is later than now', async () => {
    client.oneTimeTokens.add('ott-1');
    startedGoogleSignIn(Date.now() + 60_000);
    arriveAt('/app?ott=ott-1');
    await expect(configure().isSignedIn()).resolves.toBe(false);
    expect(client.verifiedOneTimeTokens).toEqual([]);
    expect(location.search).toBe('');
  });

  it('with session storage blocked, removes the token, never sends it, and keeps the stored session', async () => {
    client.storedCookie = 'better-auth.session_token=mine';
    client.oneTimeTokens.add('ott-1');
    startedGoogleSignIn();
    arriveAt('/app?ott=ott-1');
    const blocked = blockSessionStorage();
    const auth = configure();
    await expect(auth.isSignedIn()).resolves.toBe(true);
    blocked.mockRestore();
    expect(client.verifiedOneTimeTokens).toEqual([]);
    expect(client.storedCookie).toBe('better-auth.session_token=mine');
    expect(location.search).toBe('');
  });

  it('removes the token from the URL by replacing the entry, before the client loads, keeping the rest', () => {
    client.oneTimeTokens.add('ott-1');
    const length = arriveAt('/find?sport=soccer&ott=ott-1#results', { navigationId: 7 });
    const replace = vi.spyOn(history, 'replaceState');
    configure();
    expect(`${location.pathname}${location.search}${location.hash}`).toBe(
      '/find?sport=soccer#results',
    );
    expect(replace).toHaveBeenCalledTimes(1);
    expect(history.length).toBe(length);
    expect(history.state).toEqual({ navigationId: 7 });
    replace.mockRestore();
  });

  it('stays signed out on a token the server refuses, and leaves no token in the URL', async () => {
    startedGoogleSignIn();
    arriveAt('/app?ott=spent');
    const auth = configure();
    await expect(auth.isSignedIn()).resolves.toBe(false);
    expect(client.verifiedOneTimeTokens).toEqual(['spent']);
    expect(location.search).toBe('');
  });

  it('stays signed out when the exchange throws', async () => {
    client.crossDomain.oneTimeToken.verify = () => Promise.reject(new TypeError('Failed to fetch'));
    startedGoogleSignIn();
    arriveAt('/app?ott=ott-1');
    const auth = configure();
    await expect(auth.isSignedIn()).resolves.toBe(false);
  });

  it('exchanges nothing, leaves history alone, and removes the record with no token in the URL', async () => {
    startedGoogleSignIn();
    arriveAt('/app?sport=soccer');
    const replace = vi.spyOn(history, 'replaceState');
    const auth = configure();
    await expect(auth.isSignedIn()).resolves.toBe(false);
    expect(client.verifiedOneTimeTokens).toEqual([]);
    expect(replace).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY)).toBeNull();
    replace.mockRestore();
  });

  it('a reload of the cleaned URL does not exchange again', async () => {
    client.oneTimeTokens.add('ott-1');
    startedGoogleSignIn();
    arriveAt('/app?ott=ott-1');
    await configure().isSignedIn();
    TestBed.resetTestingModule();
    await configure().isSignedIn();
    expect(client.verifiedOneTimeTokens).toEqual(['ott-1']);
  });

  describe('continueWithGoogle', () => {
    it('records the start in this tab before the request', async () => {
      let recorded: string | null = null;
      const auth = configure();
      await auth.continueWithGoogle(() => {
        recorded = sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY);
        return Promise.resolve({ ok: true });
      }, GOOGLE_INPUT);
      expect(recorded).not.toBeNull();
      expect(sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY)).toBe(recorded);
    });

    it('removes the record when the request is refused', async () => {
      const auth = configure();
      await expect(
        auth.continueWithGoogle(answering({ ok: false, error: 'unexpected' }), GOOGLE_INPUT),
      ).resolves.toEqual({ ok: false, error: 'unexpected' });
      expect(sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY)).toBeNull();
    });

    it('with session storage blocked, still asks for Google and returns its answer', async () => {
      const auth = configure();
      const blocked = blockSessionStorage();
      const request = vi.fn(answering({ ok: true }));
      await expect(auth.continueWithGoogle(request, GOOGLE_INPUT)).resolves.toEqual({ ok: true });
      await expect(
        auth.continueWithGoogle(answering({ ok: false, error: 'rate-limited' }), GOOGLE_INPUT),
      ).resolves.toEqual({ ok: false, error: 'rate-limited' });
      blocked.mockRestore();
      expect(request).toHaveBeenCalledTimes(1);
    });

    it('without an auth client, records nothing', async () => {
      const auth = configure(null);
      await auth.continueWithGoogle(answering({ ok: true }), GOOGLE_INPUT);
      expect(sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY)).toBeNull();
    });
  });
});
