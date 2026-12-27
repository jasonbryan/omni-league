import { googleReturnError, requestGoogleSignIn } from './google-auth';
import { googleCallbackUrls } from './return-to';
import { FakeAuthClient } from './testing/fake-auth-client';
import type { AuthClientLike } from './auth-client';

const asClient = (fake: FakeAuthClient) => fake as unknown as AuthClientLike;

describe('googleCallbackUrls', () => {
  it('returns to the validated returnTo as a relative path, and errors to sign-in with the same returnTo', () => {
    expect(googleCallbackUrls('/leagues/sunset/register?season=fall')).toEqual({
      callbackURL: '/leagues/sunset/register?season=fall',
      errorCallbackURL: '/sign-in?returnTo=%2Fleagues%2Fsunset%2Fregister%3Fseason%3Dfall',
    });
  });

  it.each([
    ['no returnTo', null],
    ['another host', '//evil.example/steal'],
    ['an absolute URL', 'https://evil.example/'],
    ['the public home', '/'],
    ['a path Better Auth refuses', '/a%2Fb'],
  ])('falls back to /app for %s', (_, returnTo) => {
    expect(googleCallbackUrls(returnTo)).toEqual({
      callbackURL: '/app',
      errorCallbackURL: '/sign-in?returnTo=%2Fapp',
    });
  });
});

describe('requestGoogleSignIn', () => {
  const urls = { callbackURL: '/app', errorCallbackURL: '/sign-in?returnTo=%2Fapp' };

  it('from sign-in, asks for Google with the URLs and no sign-up request', async () => {
    const fake = new FakeAuthClient();
    await expect(requestGoogleSignIn(asClient(fake), { ...urls, signUp: false })).resolves.toEqual({
      ok: true,
    });
    expect(fake.socialSignIns).toEqual([{ provider: 'google', ...urls }]);
  });

  it('from sign-up, asks for a sign-up with the 18+ confirmation', async () => {
    const fake = new FakeAuthClient();
    await requestGoogleSignIn(asClient(fake), { ...urls, signUp: true });
    expect(fake.socialSignIns).toEqual([
      {
        provider: 'google',
        ...urls,
        requestSignUp: true,
        additionalData: { adultConfirmed: true },
      },
    ]);
  });

  it('maps the per-IP limit to rate-limited, and any other refusal or a throw to unexpected', async () => {
    const fake = new FakeAuthClient();
    fake.nextSocialError = { status: 429 };
    await expect(requestGoogleSignIn(asClient(fake), { ...urls, signUp: false })).resolves.toEqual({
      ok: false,
      error: 'rate-limited',
    });
    fake.nextSocialError = { status: 404, code: 'PROVIDER_NOT_FOUND' };
    await expect(requestGoogleSignIn(asClient(fake), { ...urls, signUp: false })).resolves.toEqual({
      ok: false,
      error: 'unexpected',
    });
    fake.nextSocialError = null;
    fake.socialThrows = new TypeError('Failed to fetch');
    await expect(requestGoogleSignIn(asClient(fake), { ...urls, signUp: false })).resolves.toEqual({
      ok: false,
      error: 'unexpected',
    });
  });
});

describe('googleReturnError', () => {
  it.each([
    [null, null],
    ['signup_disabled', 'no-account'],
    ['account_not_linked', 'password-account'],
    ['GOOGLE_EMAIL_NOT_VERIFIED', 'google-email-not-verified'],
    ['ADULT_CONFIRMATION_REQUIRED', 'failed'],
    ['access_denied', 'failed'],
    ['', 'failed'],
  ] as const)('reads %j as %j', (error, expected) => {
    expect(googleReturnError(error)).toBe(expected);
  });
});
