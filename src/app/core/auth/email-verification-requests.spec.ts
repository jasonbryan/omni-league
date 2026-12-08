import { TestBed } from '@angular/core/testing';
import { AUTH_BASE_URL } from './auth-client';
import { AUTH_FETCH, EmailVerificationRequests } from './email-verification-requests';

const BASE = 'https://example.convex.site';

describe('EmailVerificationRequests', () => {
  let calls: { url: string; init: RequestInit | undefined }[];
  let answer: () => Promise<Response>;

  function requests(baseURL: string | null = BASE) {
    TestBed.configureTestingModule({
      providers: [
        { provide: AUTH_BASE_URL, useValue: baseURL },
        {
          provide: AUTH_FETCH,
          useValue: (url: string, init?: RequestInit) => {
            calls.push({ url, init });
            return answer();
          },
        },
      ],
    });
    return TestBed.inject(EmailVerificationRequests);
  }

  const json = (status: number, body: unknown) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));

  beforeEach(() => {
    calls = [];
    answer = () => json(200, { status: true });
  });

  describe('resend', () => {
    it('posts the email and callbackURL without credentials, and answers sent', async () => {
      await expect(requests().resend('maya@example.com', '/invites/accept')).resolves.toBe('sent');
      expect(calls).toHaveLength(1);
      expect(calls[0]?.url).toBe(`${BASE}/api/auth/send-verification-email`);
      expect(calls[0]?.init).toMatchObject({ method: 'POST', credentials: 'omit' });
      expect(new Headers(calls[0]?.init?.headers).has('Better-Auth-Cookie')).toBe(false);
      expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({
        email: 'maya@example.com',
        callbackURL: '/invites/accept',
      });
    });

    it('sends no callbackURL when it has none', async () => {
      await requests().resend('maya@example.com', undefined);
      expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({ email: 'maya@example.com' });
    });

    it.each([
      ['a code-less 429', () => json(429, { message: 'Too many requests' }), 'rate-limited'],
      [
        'a 429 with no body',
        () => Promise.resolve(new Response('', { status: 429 })),
        'rate-limited',
      ],
      ['a 429 with a code', () => json(429, { code: 'OTHER' }), 'failed'],
      ['400 EMAIL_MISMATCH', () => json(400, { code: 'EMAIL_MISMATCH' }), 'failed'],
      ['a 500', () => json(500, {}), 'failed'],
      ['a network failure', () => Promise.reject(new TypeError('Failed to fetch')), 'failed'],
    ] as const)('answers %s as %s', async (_, response, expected) => {
      answer = response;
      await expect(requests().resend('maya@example.com', undefined)).resolves.toBe(expected);
    });

    it('fails with no auth base URL and sends nothing', async () => {
      await expect(requests(null).resend('maya@example.com', undefined)).resolves.toBe('failed');
      expect(calls).toEqual([]);
    });
  });

  describe('verify', () => {
    it('gets verify-email with the token and no callbackURL, without credentials or Referer', async () => {
      await expect(requests().verify('a.b.c')).resolves.toBe('verified');
      expect(calls[0]?.url).toBe(`${BASE}/api/auth/verify-email?token=a.b.c`);
      expect(calls[0]?.url).not.toContain('callbackURL');
      expect(calls[0]?.init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
    });

    it.each([
      ['TOKEN_EXPIRED', 'expired'],
      ['INVALID_TOKEN', 'invalid'],
      ['USER_NOT_FOUND', 'invalid'],
      ['SOMETHING_ELSE', 'failed'],
    ] as const)('answers a 401 %s as %s', async (code, expected) => {
      answer = () => json(401, { code });
      await expect(requests().verify('a.b.c')).resolves.toBe(expected);
    });

    it('answers a network failure as failed', async () => {
      answer = () => Promise.reject(new TypeError('Failed to fetch'));
      await expect(requests().verify('a.b.c')).resolves.toBe('failed');
    });
  });
});
