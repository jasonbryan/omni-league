import { TestBed } from '@angular/core/testing';
import { AUTH_CLIENT } from './auth-client';
import { AuthService } from './auth.service';
import type { GoogleSignInInput, GoogleSignInResult } from './google-auth';
import {
  GOOGLE_SIGN_IN_NONCE_PARAM,
  GOOGLE_SIGN_IN_STARTED_KEY,
  GOOGLE_SIGN_IN_STARTED_LIMIT_MS,
} from './one-time-token';
import { FakeAuthClient, provideFakeAuthClient } from './testing/fake-auth-client';
import {
  recordedGoogleSignInStart,
  removeRandomUUID,
  storeGoogleSignInStart,
} from './testing/google-sign-in-start';

const GOOGLE_INPUT: GoogleSignInInput = {
  callbackURL: '/app',
  errorCallbackURL: '/sign-in?returnTo=%2Fapp',
  signUp: false,
};

const NONCE = '7b0f1c1e-58a4-4f6d-9d0a-3c2b6c1f4e11';
const ANOTHER_NONCE = 'c41d7a0b-2f39-4b8e-8a67-9e5d0f3a2b6c';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const A_TIME_ALONE = String(Date.now());

const answering = (result: GoogleSignInResult) => () => Promise.resolve(result);
const withNonce = (nonce: string) => `${GOOGLE_SIGN_IN_NONCE_PARAM}=${nonce}`;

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

  function startedGoogleSignIn(startedAt = Date.now()): void {
    storeGoogleSignInStart({ nonce: NONCE, startedAt });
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

  const currentUrl = () => `${location.pathname}${location.search}${location.hash}`;

  function configure(fake: FakeAuthClient | null = client) {
    TestBed.configureTestingModule({
      providers: [fake ? provideFakeAuthClient(fake) : { provide: AUTH_CLIENT, useValue: null }],
    });
    return TestBed.inject(AuthService);
  }

  it('exchanges the token once when the return carries the nonce this tab recorded, signs in, and removes the record', async () => {
    client.oneTimeTokens.add('ott-1');
    startedGoogleSignIn();
    arriveAt(`/leagues/sunset/register?${withNonce(NONCE)}&ott=ott-1`);
    const auth = configure();
    await expect(auth.isSignedIn()).resolves.toBe(true);
    expect(client.verifiedOneTimeTokens).toEqual(['ott-1']);
    expect(client.sessionListeners).toBe(1);
    expect(sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY)).toBeNull();
    expect(currentUrl()).toBe('/leagues/sunset/register');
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

  describe('while this tab has a fresh record', () => {
    it.each([
      ['no nonce', '/app?ott=someone-elses'],
      ['another nonce', `/app?${withNonce(ANOTHER_NONCE)}&ott=someone-elses`],
      ['an empty nonce', `/app?${withNonce('')}&ott=someone-elses`],
      ['the nonce in another case', `/app?${withNonce(NONCE.toUpperCase())}&ott=someone-elses`],
      ['the nonce with more after it', `/app?${withNonce(`${NONCE}0`)}&ott=someone-elses`],
      ['the start of the nonce', `/app?${withNonce(NONCE.slice(0, 8))}&ott=someone-elses`],
    ])(
      'a return with %s sends nothing, keeps the stored session, and leaves a clean URL',
      async (_, url) => {
        client.storedCookie = 'better-auth.session_token=mine';
        client.oneTimeTokens.add('someone-elses');
        startedGoogleSignIn();
        arriveAt(url);
        const auth = configure();
        await expect(auth.isSignedIn()).resolves.toBe(true);
        expect(client.verifiedOneTimeTokens).toEqual([]);
        expect(client.storedCookie).toBe('better-auth.session_token=mine');
        expect(currentUrl()).toBe('/app');
        expect(sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY)).toBeNull();
      },
    );

    it('with no stored session, stays signed out on a return with another nonce', async () => {
      client.oneTimeTokens.add('someone-elses');
      startedGoogleSignIn();
      arriveAt(`/app?${withNonce(ANOTHER_NONCE)}&ott=someone-elses`);
      await expect(configure().isSignedIn()).resolves.toBe(false);
      expect(client.verifiedOneTimeTokens).toEqual([]);
      expect(client.storedCookie).toBe('');
    });

    it('the record is spent by the start-up that read it, so a later return with its nonce sends nothing', async () => {
      client.oneTimeTokens.add('someone-elses');
      startedGoogleSignIn();
      arriveAt('/app');
      await configure().isSignedIn();
      TestBed.resetTestingModule();
      arriveAt(`/app?${withNonce(NONCE)}&ott=someone-elses`);
      await expect(configure().isSignedIn()).resolves.toBe(false);
      expect(client.verifiedOneTimeTokens).toEqual([]);
    });
  });

  it('does not exchange when this tab started Google sign-in longer ago than the OAuth state lives', async () => {
    client.oneTimeTokens.add('ott-1');
    startedGoogleSignIn(Date.now() - GOOGLE_SIGN_IN_STARTED_LIMIT_MS - 1);
    arriveAt(`/app?${withNonce(NONCE)}&ott=ott-1`);
    const auth = configure();
    await expect(auth.isSignedIn()).resolves.toBe(false);
    expect(client.verifiedOneTimeTokens).toEqual([]);
    expect(sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY)).toBeNull();
  });

  it.each([
    ['', ''],
    ['not-json', 'not-json'],
    ['null', 'null'],
    ['[]', ''],
    ['{}', 'undefined'],
    [A_TIME_ALONE, A_TIME_ALONE],
    [JSON.stringify(NONCE), NONCE],
    [JSON.stringify({ nonce: NONCE }), NONCE],
    [JSON.stringify({ nonce: NONCE, startedAt: String(Date.now()) }), NONCE],
    [JSON.stringify({ nonce: 7, startedAt: Date.now() }), '7'],
    [JSON.stringify({ nonce: '', startedAt: Date.now() }), ''],
    [JSON.stringify({ startedAt: Date.now() }), 'undefined'],
  ])(
    'does not exchange when the stored record is %j and the return carries %j',
    async (record, returned) => {
      client.oneTimeTokens.add('ott-1');
      sessionStorage.setItem(GOOGLE_SIGN_IN_STARTED_KEY, record);
      arriveAt(`/app?${withNonce(returned)}&ott=ott-1`);
      await expect(configure().isSignedIn()).resolves.toBe(false);
      expect(client.verifiedOneTimeTokens).toEqual([]);
      expect(sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY)).toBeNull();
      expect(currentUrl()).toBe('/app');
    },
  );

  it('does not exchange when the stored start is later than now', async () => {
    client.oneTimeTokens.add('ott-1');
    startedGoogleSignIn(Date.now() + 60_000);
    arriveAt(`/app?${withNonce(NONCE)}&ott=ott-1`);
    await expect(configure().isSignedIn()).resolves.toBe(false);
    expect(client.verifiedOneTimeTokens).toEqual([]);
    expect(location.search).toBe('');
  });

  it('with session storage blocked, removes the token and the nonce, sends nothing, and keeps the stored session', async () => {
    client.storedCookie = 'better-auth.session_token=mine';
    client.oneTimeTokens.add('ott-1');
    startedGoogleSignIn();
    arriveAt(`/app?${withNonce(NONCE)}&ott=ott-1`);
    const blocked = blockSessionStorage();
    const auth = configure();
    await expect(auth.isSignedIn()).resolves.toBe(true);
    blocked.mockRestore();
    expect(client.verifiedOneTimeTokens).toEqual([]);
    expect(client.storedCookie).toBe('better-auth.session_token=mine');
    expect(location.search).toBe('');
  });

  it('removes the token and the nonce from the URL in one replace of the entry, before the client loads, keeping the rest', () => {
    client.oneTimeTokens.add('ott-1');
    startedGoogleSignIn();
    const length = arriveAt(`/find?sport=soccer&${withNonce(NONCE)}&ott=ott-1#results`, {
      navigationId: 7,
    });
    const replace = vi.spyOn(history, 'replaceState');
    configure();
    expect(currentUrl()).toBe('/find?sport=soccer#results');
    expect(replace).toHaveBeenCalledTimes(1);
    expect(history.length).toBe(length);
    expect(history.state).toEqual({ navigationId: 7 });
    replace.mockRestore();
  });

  it.each([
    ['this tab’s record', true],
    ['no record', false],
  ])(
    'removes a nonce that comes with no token, with %s, in one replace, and exchanges nothing',
    async (_, recorded) => {
      if (recorded) startedGoogleSignIn();
      const length = arriveAt(`/find?sport=soccer&${withNonce(NONCE)}#results`, {
        navigationId: 7,
      });
      const replace = vi.spyOn(history, 'replaceState');
      const auth = configure();
      expect(currentUrl()).toBe('/find?sport=soccer#results');
      expect(replace).toHaveBeenCalledTimes(1);
      expect(history.length).toBe(length);
      expect(history.state).toEqual({ navigationId: 7 });
      replace.mockRestore();
      await expect(auth.isSignedIn()).resolves.toBe(false);
      expect(client.verifiedOneTimeTokens).toEqual([]);
      expect(sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY)).toBeNull();
    },
  );

  it('removes every copy of the token and the nonce', () => {
    arriveAt(`/app?ott=a&${withNonce('x')}&sport=soccer&ott=b&${withNonce('y')}`);
    configure();
    expect(currentUrl()).toBe('/app?sport=soccer');
  });

  it('does not exchange an empty token that comes with this tab’s nonce', async () => {
    startedGoogleSignIn();
    arriveAt(`/app?${withNonce(NONCE)}&ott=`);
    await expect(configure().isSignedIn()).resolves.toBe(false);
    expect(client.verifiedOneTimeTokens).toEqual([]);
    expect(currentUrl()).toBe('/app');
  });

  it('stays signed out on a token the server refuses, and leaves no token in the URL', async () => {
    startedGoogleSignIn();
    arriveAt(`/app?${withNonce(NONCE)}&ott=spent`);
    const auth = configure();
    await expect(auth.isSignedIn()).resolves.toBe(false);
    expect(client.verifiedOneTimeTokens).toEqual(['spent']);
    expect(location.search).toBe('');
  });

  it('stays signed out when the exchange throws', async () => {
    client.crossDomain.oneTimeToken.verify = () => Promise.reject(new TypeError('Failed to fetch'));
    startedGoogleSignIn();
    arriveAt(`/app?${withNonce(NONCE)}&ott=ott-1`);
    const auth = configure();
    await expect(auth.isSignedIn()).resolves.toBe(false);
  });

  it('exchanges nothing, leaves history alone, and removes the record with neither in the URL', async () => {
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
    arriveAt(`/app?${withNonce(NONCE)}&ott=ott-1`);
    await configure().isSignedIn();
    TestBed.resetTestingModule();
    await configure().isSignedIn();
    expect(client.verifiedOneTimeTokens).toEqual(['ott-1']);
  });

  describe('continueWithGoogle', () => {
    async function sentCallbackUrl(callbackURL: string): Promise<string> {
      let sent = '';
      await configure().continueWithGoogle(
        (_, input) => {
          sent = input.callbackURL;
          return Promise.resolve({ ok: true });
        },
        { ...GOOGLE_INPUT, callbackURL },
      );
      return sent;
    }

    it('records a new random nonce and the time in this tab before the request, and sends the nonce in callbackURL', async () => {
      const before = Date.now();
      let recordedAtRequest: string | null = null;
      let sent: GoogleSignInInput | null = null;
      const auth = configure();
      await auth.continueWithGoogle((_, input) => {
        recordedAtRequest = sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY);
        sent = input;
        return Promise.resolve({ ok: true });
      }, GOOGLE_INPUT);
      const recorded = recordedGoogleSignInStart();
      expect(recorded.nonce).toMatch(UUID);
      expect(recorded.startedAt).toBeGreaterThanOrEqual(before);
      expect(recorded.startedAt).toBeLessThanOrEqual(Date.now());
      expect(recordedAtRequest).toBe(sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY));
      expect(sent).toEqual({ ...GOOGLE_INPUT, callbackURL: `/app?${withNonce(recorded.nonce)}` });
    });

    it('records a different nonce on every press', async () => {
      const auth = configure();
      await auth.continueWithGoogle(answering({ ok: true }), GOOGLE_INPUT);
      const first = recordedGoogleSignInStart().nonce;
      await auth.continueWithGoogle(answering({ ok: true }), GOOGLE_INPUT);
      expect(recordedGoogleSignInStart().nonce).not.toBe(first);
    });

    it('adds the nonce after the callbackURL’s own query and before its fragment', async () => {
      const sent = await sentCallbackUrl('/find?sport=soccer&level=open#results');
      expect(sent).toBe(
        `/find?sport=soccer&level=open&${withNonce(recordedGoogleSignInStart().nonce)}#results`,
      );
    });

    it('replaces every nonce the callbackURL already names with this tab’s', async () => {
      const sent = await sentCallbackUrl(
        `/app?${withNonce(ANOTHER_NONCE)}&sport=soccer&${withNonce(NONCE)}`,
      );
      expect(sent).toBe(`/app?${withNonce(recordedGoogleSignInStart().nonce)}&sport=soccer`);
      expect(sent).not.toContain(ANOTHER_NONCE);
      expect(sent).not.toContain(NONCE);
    });

    it('the return to the callbackURL it sent, with the token the server adds, is exchanged once', async () => {
      client.oneTimeTokens.add('ott-1');
      const sent = new URL(await sentCallbackUrl('/find?sport=soccer#results'), location.origin);
      sent.searchParams.set('ott', 'ott-1');
      TestBed.resetTestingModule();
      arriveAt(`${sent.pathname}${sent.search}${sent.hash}`);
      await expect(configure().isSignedIn()).resolves.toBe(true);
      expect(client.verifiedOneTimeTokens).toEqual(['ott-1']);
      expect(currentUrl()).toBe('/find?sport=soccer#results');
    });

    it('removes the record when the request is refused', async () => {
      const auth = configure();
      await expect(
        auth.continueWithGoogle(answering({ ok: false, error: 'unexpected' }), GOOGLE_INPUT),
      ).resolves.toEqual({ ok: false, error: 'unexpected' });
      expect(sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY)).toBeNull();
    });

    describe('when the press throws', () => {
      it('without crypto.randomUUID, answers unexpected, sends nothing, and records nothing', async () => {
        const auth = configure();
        const request = vi.fn(answering({ ok: true }));
        const restore = removeRandomUUID();
        try {
          await expect(auth.continueWithGoogle(request, GOOGLE_INPUT)).resolves.toEqual({
            ok: false,
            error: 'unexpected',
          });
        } finally {
          restore();
        }
        expect(request).not.toHaveBeenCalled();
        expect(sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY)).toBeNull();
      });

      it.each([
        [
          'throws',
          () => {
            throw new Error('request threw');
          },
        ],
        ['rejects', () => Promise.reject(new Error('request rejected'))],
      ])(
        'when the request %s, answers unexpected and removes the record',
        async (_, request: () => Promise<GoogleSignInResult>) => {
          const auth = configure();
          let recordedAtRequest: string | null = null;
          await expect(
            auth.continueWithGoogle(() => {
              recordedAtRequest = sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY);
              return request();
            }, GOOGLE_INPUT),
          ).resolves.toEqual({ ok: false, error: 'unexpected' });
          expect(recordedAtRequest).not.toBeNull();
          expect(sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY)).toBeNull();
        },
      );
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
