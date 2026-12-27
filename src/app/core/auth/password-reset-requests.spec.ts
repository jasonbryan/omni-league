import { TestBed } from '@angular/core/testing';
import { AUTH_BASE_URL } from './auth-client';
import { AUTH_FETCH } from './email-verification-requests';
import { PasswordResetRequests } from './password-reset-requests';

const BASE = 'https://example.convex.site';
const TOKEN = 'Ab3dEf6hIj9kLm2nOp5qRs8t';
const PASSWORD = 'harbor lights volley 2027';

describe('PasswordResetRequests', () => {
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
    return TestBed.inject(PasswordResetRequests);
  }

  const json = (status: number, body: unknown) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));

  beforeEach(() => {
    calls = [];
    answer = () => json(200, { status: true });
  });

  describe('request', () => {
    it('posts the email and redirectTo without credentials, and answers sent', async () => {
      await expect(requests().request('maya@example.com', '/invites/accept')).resolves.toBe('sent');
      expect(calls).toHaveLength(1);
      expect(calls[0]?.url).toBe(`${BASE}/api/auth/request-password-reset`);
      expect(calls[0]?.init).toMatchObject({ method: 'POST', credentials: 'omit' });
      expect(new Headers(calls[0]?.init?.headers).has('Better-Auth-Cookie')).toBe(false);
      expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({
        email: 'maya@example.com',
        redirectTo: '/invites/accept',
      });
    });

    it('sends no redirectTo when it has none', async () => {
      await requests().request('maya@example.com', undefined);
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
      [
        '400 RESET_PASSWORD_DISABLED',
        () => json(400, { code: 'RESET_PASSWORD_DISABLED' }),
        'unavailable',
      ],
      [
        'a validation error on email',
        () =>
          json(400, { code: 'VALIDATION_ERROR', message: '[body.email] Invalid email address' }),
        'invalid-email',
      ],
      ['a 500', () => json(500, {}), 'failed'],
      ['a network failure', () => Promise.reject(new TypeError('Failed to fetch')), 'failed'],
    ] as const)('answers %s as %s', async (_, response, expected) => {
      answer = response;
      await expect(requests().request('maya@example.com', undefined)).resolves.toBe(expected);
    });

    it('fails with no auth base URL and sends nothing', async () => {
      await expect(requests(null).request('maya@example.com', undefined)).resolves.toBe('failed');
      expect(calls).toEqual([]);
    });
  });

  describe('reset', () => {
    it('posts the token and new password in the body only, without credentials or Referer', async () => {
      await expect(requests().reset(TOKEN, PASSWORD)).resolves.toBe('changed');
      expect(calls[0]?.url).toBe(`${BASE}/api/auth/reset-password`);
      expect(calls[0]?.url).not.toContain(TOKEN);
      expect(calls[0]?.init).toMatchObject({
        method: 'POST',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({
        token: TOKEN,
        newPassword: PASSWORD,
      });
    });

    it.each([
      ['400 INVALID_TOKEN', () => json(400, { code: 'INVALID_TOKEN' }), 'unusable'],
      ['400 USER_NOT_FOUND', () => json(400, { code: 'USER_NOT_FOUND' }), 'unusable'],
      ['400 PASSWORD_COMPROMISED', () => json(400, { code: 'PASSWORD_COMPROMISED' }), 'breached'],
      ['400 PASSWORD_TOO_SHORT', () => json(400, { code: 'PASSWORD_TOO_SHORT' }), 'too-short'],
      ['400 PASSWORD_TOO_LONG', () => json(400, { code: 'PASSWORD_TOO_LONG' }), 'too-long'],
      [
        "the breached-password check's 500",
        () => json(500, { message: 'Failed to check password. Please try again later.' }),
        'check-unavailable',
      ],
      ['another 500', () => json(500, {}), 'failed'],
      ['a network failure', () => Promise.reject(new TypeError('Failed to fetch')), 'failed'],
    ] as const)('answers %s as %s', async (_, response, expected) => {
      answer = response;
      await expect(requests().reset(TOKEN, PASSWORD)).resolves.toBe(expected);
    });

    it('fails with no auth base URL and sends nothing', async () => {
      await expect(requests(null).reset(TOKEN, PASSWORD)).resolves.toBe('failed');
      expect(calls).toEqual([]);
    });
  });
});
