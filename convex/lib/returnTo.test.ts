import { describe, expect, test } from 'vitest';
import {
  MAX_LINK_RETURN_TO_LENGTH,
  linkReturnTo,
  resetPasswordLink,
  verificationLink,
} from './returnTo';

const SITE = 'http://localhost:4000';
const TOKEN = 'aaa.bbb.ccc';

function betterAuthUrl(callbackURL?: string): string {
  const query = callbackURL === undefined ? '' : `&callbackURL=${encodeURIComponent(callbackURL)}`;
  return `http://127.0.0.1:3211/api/auth/verify-email?token=${TOKEN}${query}`;
}

describe('linkReturnTo', () => {
  test.each([
    [`${SITE}/invites/accept`, '/invites/accept'],
    [`${SITE}/teams/join`, '/teams/join'],
    [`${SITE}/app/account?tab=x#top`, '/app/account?tab=x#top'],
    [
      `${SITE}/organizations/gulf-coast/leagues/x/register`,
      '/organizations/gulf-coast/leagues/x/register',
    ],
  ])('keeps the path, query, and fragment of %j', (callbackURL, expected) => {
    expect(linkReturnTo(callbackURL, SITE)).toBe(expected);
  });

  test.each([
    ['another origin', 'https://evil.example/app'],
    ['another port', 'http://localhost:4001/app'],
    ['a path that parses to another host', `${SITE}//evil.example`],
    ['the public home', `${SITE}/`],
    ['the public home with a query', `${SITE}/?x=1`],
    ['a relative value', '/app'],
    ['no value', null],
    ['an unparsable value', 'http://['],
  ])('leaves out %s', (_, callbackURL) => {
    expect(linkReturnTo(callbackURL, SITE)).toBeNull();
  });

  test('leaves out a path longer than the cap', () => {
    const path = `/app/${'a'.repeat(MAX_LINK_RETURN_TO_LENGTH)}`;
    expect(linkReturnTo(`${SITE}${path}`, SITE)).toBeNull();
    const fits = `/app/${'a'.repeat(MAX_LINK_RETURN_TO_LENGTH - 5)}`;
    expect(linkReturnTo(`${SITE}${fits}`, SITE)).toBe(fits);
  });
});

describe('verificationLink', () => {
  test('opens the app page with the token in the fragment and returnTo in the query', () => {
    expect(
      verificationLink({
        siteUrl: SITE,
        token: TOKEN,
        url: betterAuthUrl(`${SITE}/invites/accept`),
      }),
    ).toBe(`${SITE}/verify-email?returnTo=%2Finvites%2Faccept#${TOKEN}`);
  });

  test('has no returnTo when the callback is the site root or missing', () => {
    expect(verificationLink({ siteUrl: SITE, token: TOKEN, url: betterAuthUrl(SITE) })).toBe(
      `${SITE}/verify-email#${TOKEN}`,
    );
    expect(verificationLink({ siteUrl: SITE, token: TOKEN, url: betterAuthUrl() })).toBe(
      `${SITE}/verify-email#${TOKEN}`,
    );
  });

  test("never copies Better Auth's url or its token into the query", () => {
    const link = verificationLink({
      siteUrl: `${SITE}/`,
      token: TOKEN,
      url: betterAuthUrl(`${SITE}/app`),
    });
    const parsed = new URL(link);
    expect(parsed.origin).toBe(SITE);
    expect(parsed.pathname).toBe('/verify-email');
    expect(parsed.search).toBe('?returnTo=%2Fapp');
    expect(parsed.search).not.toContain(TOKEN);
  });
});

describe('resetPasswordLink', () => {
  const RESET_TOKEN = 'Ab3dEf6hIj9kLm2nOp5qRs8t';

  function resetUrl(redirectTo?: string): string {
    const callbackURL = redirectTo === undefined ? '' : encodeURIComponent(redirectTo);
    return `http://127.0.0.1:3211/api/auth/reset-password/${RESET_TOKEN}?callbackURL=${callbackURL}`;
  }

  test.each([
    ['a relative path', '/app/account', '?returnTo=%2Fapp%2Faccount'],
    ['an absolute path on the site', `${SITE}/invites/accept`, '?returnTo=%2Finvites%2Faccept'],
    ['the public home', '/', ''],
    ['no redirectTo', undefined, ''],
    ['another origin', 'https://evil.example/app', ''],
    ['a protocol-relative value', '//evil.example/app', ''],
    ['a path that parses to another host', '/..//evil.example', ''],
  ])('keeps %s as returnTo only when it passes the rule', (_, redirectTo, search) => {
    const link = new URL(
      resetPasswordLink({ siteUrl: SITE, token: RESET_TOKEN, url: resetUrl(redirectTo) }),
    );
    expect(link.origin).toBe(SITE);
    expect(link.pathname).toBe('/reset-password');
    expect(link.search).toBe(search);
    expect(link.hash).toBe(`#${RESET_TOKEN}`);
  });

  test("puts the token only in the fragment, never Better Auth's url", () => {
    const link = resetPasswordLink({
      siteUrl: `${SITE}/`,
      token: RESET_TOKEN,
      url: resetUrl('/app'),
    });
    const [beforeHash] = link.split('#');
    expect(beforeHash).not.toContain(RESET_TOKEN);
    expect(link).not.toContain('127.0.0.1:3211');
  });
});
