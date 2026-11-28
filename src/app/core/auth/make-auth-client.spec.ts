import { keysHoldingPersonalData } from './testing/stored-personal-data';

const SITE = 'https://happy-otter-123.convex.site';
const COOKIE_KEY = 'better-auth_cookie';
const SESSION_DATA_KEY = 'better-auth_session_data';
const MESSAGE_KEY = 'better-auth.message';
const TOKEN = 'better-auth.session_token';
const TOKEN_VALUE = 'tok-123.signature';
const HOUR = 60 * 60 * 1000;

const MAYA = { name: 'Maya Okafor', email: 'maya.okafor@example.com' };

const base64Url = (value: unknown) =>
  btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const JWT = `${base64Url({ alg: 'RS256' })}.${base64Url({
  ...MAYA,
  emailVerified: false,
  sub: 'u1',
})}.c2lnbmF0dXJl`;

const SESSION_ANSWER = {
  session: {
    id: 's1',
    token: TOKEN_VALUE,
    ipAddress: '203.0.113.7',
    userAgent: 'Mozilla/5.0',
    expiresAt: new Date(Date.now() + HOUR).toISOString(),
  },
  user: { id: 'u1', ...MAYA, emailVerified: false },
};

// The server's own `Set-Better-Auth-Cookie` headers.
const SESSION_COOKIES = `${TOKEN}=${TOKEN_VALUE}; Max-Age=604800, better-auth.convex_jwt=${JWT}; Max-Age=900`;
const SIGN_OUT_COOKIES = `${TOKEN}=; Max-Age=0, better-auth.convex_jwt=; Max-Age=0`;
// The server also expires the session cache and the remember-me cookies, which the client stores as emptied entries.
const SERVER_SIGN_OUT_COOKIES = `${SIGN_OUT_COOKIES}, better-auth.session_data=; Max-Age=0, better-auth.dont_remember=; Max-Age=0`;

const answer = (body: unknown, cookies?: string) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      'content-type': 'application/json',
      ...(cookies ? { 'set-better-auth-cookie': cookies } : {}),
    },
  });

const urlOf = (input: Parameters<typeof fetch>[0]) =>
  input instanceof Request ? input.url : String(input);

describe('makeAuthClient', () => {
  let signedIn: boolean;
  let signOutCookies: string;
  let fetchStub: ReturnType<typeof vi.fn<typeof fetch>>;

  async function create() {
    const { makeAuthClient } = await import('./make-auth-client');
    return makeAuthClient(SITE);
  }

  type StoredEntry = { value: string; expires: string | null } | null;
  const storedJson = <T>(key: string) => JSON.parse(localStorage.getItem(key) ?? '{}') as T;
  const storedCookie = () => storedJson<Record<string, StoredEntry>>(COOKIE_KEY);
  const personalDataKeys = () => keysHoldingPersonalData(localStorage, MAYA);
  const cookieSentWith = (call: Parameters<typeof fetch>) => {
    const [input, init] = call;
    const headers = input instanceof Request ? input.headers : new Headers(init?.headers);
    return headers.get('better-auth-cookie');
  };

  beforeEach(() => {
    localStorage.clear();
    signedIn = true;
    signOutCookies = SIGN_OUT_COOKIES;
    fetchStub = vi.fn<typeof fetch>((input) => {
      const url = urlOf(input);
      if (url.endsWith('/sign-out')) {
        signedIn = false;
        return Promise.resolve(answer({ success: true }, signOutCookies));
      }
      return Promise.resolve(signedIn ? answer(SESSION_ANSWER, SESSION_COOKIES) : answer(null));
    });
    vi.stubGlobal('fetch', fetchStub);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  describe('storing a session answer', () => {
    it('emits the user and stores no name or email, and no session data key', async () => {
      const client = await create();
      let user: unknown;
      const unsubscribe = client.useSession.subscribe((value) => (user = value.data?.user));
      await vi.waitFor(() => expect(user).toMatchObject(MAYA));
      await vi.waitFor(() => expect(localStorage.getItem(COOKIE_KEY)).not.toBeNull());
      unsubscribe();

      expect(localStorage.getItem(SESSION_DATA_KEY)).toBeNull();
      expect(personalDataKeys()).toEqual([]);
    });

    it('keeps the session token with its expiry and no convex_jwt entry, and sends no JWT afterwards', async () => {
      const client = await create();
      await client.getSession();
      await vi.waitFor(() => expect(Object.keys(storedCookie())).toEqual([TOKEN]));

      expect(storedCookie()[TOKEN]).toEqual({
        value: TOKEN_VALUE,
        expires: expect.stringMatching(/^\d{4}-/) as string,
      });
      expect(client.getCookie()).toBe(`${TOKEN}=${TOKEN_VALUE}`);

      await client.getSession();
      const sent = cookieSentWith(fetchStub.mock.calls.at(-1)!);
      expect(sent).toBe(`${TOKEN}=${TOKEN_VALUE}`);
      expect(sent).not.toContain('convex_jwt');
    });

    it('does not write the cookie again when the stored one has no convex_jwt entry', async () => {
      const stored = JSON.stringify({ [TOKEN]: { value: 't', expires: null } });
      localStorage.setItem(COOKIE_KEY, stored);
      const setItem = vi.spyOn(Storage.prototype, 'setItem');
      await create();
      const cookieWrites = setItem.mock.calls.filter(([key]) => key === COOKIE_KEY);
      expect(cookieWrites).toEqual([]);
      expect(localStorage.getItem(COOKIE_KEY)).toBe(stored);
    });
  });

  describe('entries left by an earlier version', () => {
    const expires = new Date(Date.now() + HOUR).toISOString();
    const tokenEntry = { value: 't', expires };

    it('removes the session data and the convex_jwt entry, and keeps the token entry as it was', async () => {
      localStorage.setItem(SESSION_DATA_KEY, JSON.stringify(SESSION_ANSWER));
      localStorage.setItem(
        COOKIE_KEY,
        JSON.stringify({
          [TOKEN]: tokenEntry,
          'better-auth.convex_jwt': { value: JWT, expires },
        }),
      );
      await create();
      expect(localStorage.getItem(SESSION_DATA_KEY)).toBeNull();
      expect(storedCookie()).toEqual({ [TOKEN]: tokenEntry });
      expect(personalDataKeys()).toEqual([]);
    });

    it.each(['not json', 'null', '[]'])('leaves the cookie value %s as it is', async (value) => {
      localStorage.setItem(COOKIE_KEY, value);
      const setItem = vi.spyOn(Storage.prototype, 'setItem');
      await expect(create()).resolves.toBeDefined();
      expect(localStorage.getItem(COOKIE_KEY)).toBe(value);
      expect(setItem.mock.calls.filter(([key]) => key === COOKIE_KEY)).toEqual([]);
    });

    it('leaves a null entry and the token entry when it removes the convex_jwt entry', async () => {
      localStorage.setItem(
        COOKIE_KEY,
        JSON.stringify({
          other: null,
          [TOKEN]: tokenEntry,
          'better-auth.convex_jwt': { value: JWT, expires },
        }),
      );
      await expect(create()).resolves.toBeDefined();
      expect(storedCookie()).toEqual({ other: null, [TOKEN]: tokenEntry });
    });

    it('returns a client when the storage refuses removeItem and setItem', async () => {
      localStorage.setItem(SESSION_DATA_KEY, '{}');
      localStorage.setItem(
        COOKIE_KEY,
        JSON.stringify({ 'better-auth.convex_jwt': { value: JWT, expires } }),
      );
      vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError');
      });
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError');
      });
      await expect(create()).resolves.toBeDefined();
    });

    it('fails to create the client when reading localStorage throws, as before', async () => {
      vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError');
      });
      await expect(create()).rejects.toThrow('denied');
    });
  });

  describe('signing out', () => {
    it('empties the cookie, broadcasts the sign-out, and stores no session data or personal data', async () => {
      const client = await create();
      let user: unknown;
      const unsubscribe = client.useSession.subscribe((value) => (user = value.data?.user));
      await vi.waitFor(() => expect(user).toMatchObject(MAYA));

      await client.signOut();
      // `signOut` makes the session store ask again, and a `null` answer removes what the response left.
      await vi.waitFor(() => expect(storedCookie()).toEqual({}));

      expect(storedJson<{ data: { trigger: string } }>(MESSAGE_KEY).data.trigger).toBe('signout');
      expect(localStorage.getItem(SESSION_DATA_KEY)).toBeNull();
      expect(personalDataKeys()).toEqual([]);
      unsubscribe();
    });
  });

  describe('signing out with no session check afterwards', () => {
    it('leaves only emptied entries and no personal data, with the cookies the server expires', async () => {
      signOutCookies = SERVER_SIGN_OUT_COOKIES;
      const client = await create();
      await client.getSession();
      await vi.waitFor(() => expect(Object.keys(storedCookie())).toEqual([TOKEN]));

      await client.signOut();

      expect(Object.values(storedCookie()).map((entry) => entry?.value)).toEqual(['', '', '']);
      expect(client.getCookie()).not.toContain(TOKEN_VALUE);
      expect(localStorage.getItem(SESSION_DATA_KEY)).toBeNull();
      expect(personalDataKeys()).toEqual([]);
    });
  });

  describe('a null session answer', () => {
    it('removes the stored token', async () => {
      localStorage.setItem(
        COOKIE_KEY,
        JSON.stringify({
          [TOKEN]: { value: 't', expires: new Date(Date.now() + HOUR).toISOString() },
        }),
      );
      signedIn = false;
      const client = await create();
      await client.getSession();
      await vi.waitFor(() => expect(storedCookie()).toEqual({}));
      expect(client.getCookie()).toBe('');
    });
  });
});
