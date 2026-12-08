import type { Page } from '@playwright/test';
import { expectAccessible, tabKey } from './support/a11y';
import { tokensSettled } from './support/auth-tokens';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { RAW_HTTP } from './support/raw-http';
import { fetchRawHtml } from './support/raw-html';
import { holdServiceWorkerRegistration } from './support/no-service-worker';
import { convexRun } from './support/convex';
import { finishSignUp } from './support/session';
import { accountByEmail, newUser, seedUser, type TestUser } from './support/users';
import { screenshot } from './support/screenshot';
import { VIEWPORT_AGNOSTIC } from './support/viewport-agnostic';
import { topBarFind } from './support/top-bar-find';
import { homeHeading } from './support/home';

const CLIENT_SHELL_CACHE = 'public, max-age=0, must-revalidate';
const LOCAL_ONLY = 'reads or seeds the local Convex backend';

const signUpOrder = (page: Page) => [
  'a[href$="#main"]',
  'header a[href="/"]',
  topBarFind(page),
  'header a[href^="/sign-in"]',
  '#name',
  '#email',
  '#password',
  'button[aria-controls="password"]',
  '#adult',
  'button[type="submit"]',
  'main p a[href^="/sign-in"]',
  'footer a[href="/"]',
  'footer a[href="/programs"]',
  'footer a[href="/app"]',
  'footer a[href="/app/organizations/new"]',
  'footer a[href^="/sign-in"]',
];

const password = (page: Page) => page.locator('#password');
const field = (page: Page, id: string) => page.locator(`#${id}`);
const fieldError = (page: Page, id: string) => page.locator(`#${id}-error`);
const adult = (page: Page) => page.getByRole('checkbox', { name: 'I am 18 or older' });
const createAccount = (page: Page) => page.getByRole('button', { name: /Create account/ });

async function fillForm(page: Page, user: TestUser, { confirm = true } = {}): Promise<void> {
  await field(page, 'name').fill(user.name);
  await field(page, 'email').fill(user.email);
  await password(page).fill(user.password);
  if (confirm) await adult(page).click();
}

async function signUp(page: Page, user: TestUser, path = '/sign-up'): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: 'Create your account' })).toBeVisible();
  await fillForm(page, user);
  await createAccount(page).click();
}

test.describe('sign-up', () => {
  // Remote runs: the production build's service worker would hide the auth requests these tests
  // intercept and count.
  test.beforeEach(async ({ context }) => {
    if (remoteBaseUrl) await holdServiceWorkerRegistration(context);
  });

  test(
    'raw /sign-up, /app, and /app/x: 200 with the empty client shell, kept by no shared cache',
    RAW_HTTP,
    async ({ request }) => {
      for (const path of ['/sign-up', '/sign-up?returnTo=%2Fapp', '/app', '/app/x', '/app/x/y']) {
        const { status, headers, html } = await fetchRawHtml(request, path);
        expect(status, path).toBe(200);
        expect(headers['cache-control']?.replace(/\s+/g, ''), path).toBe(
          CLIENT_SHELL_CACHE.replace(/\s+/g, ''),
        );
        expect(headers['content-type'], path).toContain('text/html');
        expect(html, path).toMatch(/<app-root><\/app-root>/);
        expect(html, path).not.toMatch(/<h1\b/);
        expect(html, path).not.toContain('Create your account');
        expect(html, path).not.toContain('Page not found');
        expect(html, path).not.toContain('returnTo');
      }
    },
  );

  test(
    'a signed-out visitor opening /app goes to /sign-in?returnTo=/app',
    VIEWPORT_AGNOSTIC,
    async ({ page }) => {
      await page.goto('/app');
      await expect(page).toHaveURL(/\/sign-in\?/);
      expect(new URL(page.url()).pathname).toBe('/sign-in');
      expect(new URL(page.url()).searchParams.get('returnTo')).toBe('/app');
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
      await expect(page).toHaveTitle('Sign in | Omni League');
    },
  );

  test('the empty form: fields, policy text, Show password, axe, and Tab order', async ({
    page,
    hasTouch,
  }, testInfo) => {
    await page.goto('/sign-up');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create your account' }),
    ).toBeVisible();
    await expect(page.getByText('All fields are required.')).toBeVisible();
    await expect(field(page, 'name')).toHaveAttribute('autocomplete', 'name');
    await expect(field(page, 'email')).toHaveAttribute('autocomplete', 'email');
    await expect(password(page)).toHaveAttribute('autocomplete', 'new-password');
    await expect(password(page)).toHaveAttribute('aria-describedby', 'password-description');
    await expect(page.locator('#password-description')).toHaveText(
      'At least 15 characters; a phrase of several words works.',
    );
    for (const absent of [/Forgot password/i, /Google/, /verif/i]) {
      await expect(page.getByText(absent)).toHaveCount(0);
    }
    await expect(page.locator('header').getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/sign-in?returnTo=%2Fapp',
    );
    await expect(
      page.getByText('Already have an account?').locator('a', { hasText: 'Sign in' }),
    ).toHaveAttribute('href', '/sign-in?returnTo=%2Fapp');
    // Phones use 16px input text so iOS does not zoom.
    const show = page.getByRole('button', { name: 'Show password' });
    for (const control of [field(page, 'name'), password(page), show, createAccount(page)]) {
      expect((await control.boundingBox())?.height).toBe(hasTouch ? 44 : 36);
    }
    const phone = (page.viewportSize()?.width ?? 0) < 768;
    for (const id of ['name', 'email', 'password']) {
      await expect(field(page, id)).toHaveCSS('font-size', phone ? '16px' : '14px');
    }
    await screenshot(page, testInfo, '62-sign-up-empty');

    await show.click();
    await expect(password(page)).toHaveAttribute('type', 'text');
    await expect(page.getByRole('button', { name: 'Hide password' })).toBeVisible();
    await expect(
      page.getByRole('status').filter({ hasText: 'Your password is shown.' }),
    ).toHaveCount(1);
    await page.getByRole('button', { name: 'Hide password' }).click();
    await expect(password(page)).toHaveAttribute('type', 'password');

    await expectAccessible(page, { expectedOrder: signUpOrder(page) });
  });

  test('field errors: next to each field with aria-invalid and aria-describedby; nothing is created', async ({
    page,
  }, testInfo) => {
    const user = newUser('Invalid');
    await page.goto('/sign-up');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create your account' }),
    ).toBeVisible();

    await createAccount(page).click();
    const empty: [string, string][] = [
      ['name', 'Enter your name.'],
      ['email', 'Enter your email address.'],
      ['password', 'Enter a password.'],
      ['adult', 'Confirm that you are 18 or older to create an account.'],
    ];
    for (const [id, message] of empty) {
      await expect(fieldError(page, id)).toHaveText(message);
      await expect(field(page, id)).toHaveAttribute('aria-invalid', 'true');
      await expect(field(page, id)).toHaveAttribute(
        'aria-describedby',
        new RegExp(`\\b${id}-error\\b`),
      );
    }
    await expect(field(page, 'name')).toBeFocused();
    await screenshot(page, testInfo, '62-sign-up-errors-required');
    await expectAccessible(page, { expectedOrder: signUpOrder(page) });

    await fillForm(
      page,
      { ...user, email: 'maya.okafor.example.com', password: 'tenletters' },
      {
        confirm: false,
      },
    );
    await createAccount(page).click();
    await expect(fieldError(page, 'name')).toHaveCount(0);
    await expect(field(page, 'name')).not.toHaveAttribute('aria-invalid', 'true');
    await expect(fieldError(page, 'email')).toHaveText(
      'Enter an email address like name@example.com.',
    );
    await expect(fieldError(page, 'password')).toHaveText(
      'Use at least 15 characters. This password has 10.',
    );
    await expect(fieldError(page, 'adult')).toHaveText(
      'Confirm that you are 18 or older to create an account.',
    );
    await expect(field(page, 'email')).toBeFocused();
    await screenshot(page, testInfo, '62-sign-up-errors-format');
    await expectAccessible(page, { expectedOrder: signUpOrder(page) });

    await field(page, 'email').fill(user.email);
    await password(page).fill(user.password);
    await createAccount(page).click();
    await expect(fieldError(page, 'email')).toHaveCount(0);
    await expect(fieldError(page, 'password')).toHaveCount(0);
    await expect(adult(page)).toBeFocused();
    await expect(adult(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(page).toHaveURL(`${baseURL}/sign-up`);

    if (!remoteBaseUrl) expect(await accountByEmail(user.email)).toBeNull();
  });

  test('a field is checked when the user leaves it, and the error clears as they fix it', async ({
    page,
  }) => {
    await page.goto('/sign-up');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create your account' }),
    ).toBeVisible();

    await field(page, 'name').focus();
    await page.keyboard.press('Tab');
    await expect(field(page, 'email')).toBeFocused();
    await expect(fieldError(page, 'name')).toHaveCount(0);
    await page.keyboard.type('maya.okafor.example.com');
    await expect(fieldError(page, 'email')).toHaveCount(0);

    await page.keyboard.press('Tab');
    await expect(fieldError(page, 'email')).toHaveText(
      'Enter an email address like name@example.com.',
    );
    await expect(field(page, 'email')).toHaveAttribute('aria-invalid', 'true');
    await expect(field(page, 'email')).toHaveAttribute('aria-describedby', 'email-error');
    await expect(fieldError(page, 'name')).toHaveCount(0);
    await expectAccessible(page, { expectedOrder: signUpOrder(page) });

    await field(page, 'email').fill('maya.okafor@example.com');
    await expect(fieldError(page, 'email')).toHaveCount(0);
    await expect(field(page, 'email')).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page).toHaveURL(`${baseURL}/sign-up`);
  });

  test('Password is checked once focus leaves it and its Show button, by keyboard and by mouse', async ({
    page,
  }) => {
    const short = 'Use at least 15 characters. This password has 10.';
    await page.goto('/sign-up');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create your account' }),
    ).toBeVisible();

    await field(page, 'password').focus();
    await page.keyboard.type('tenletters');
    await page.keyboard.press(tabKey(page));
    await expect(page.getByRole('button', { name: /Show password/ })).toBeFocused();
    await expect(fieldError(page, 'password')).toHaveCount(0);
    await page.keyboard.press(tabKey(page));
    await expect(adult(page)).toBeFocused();
    await expect(fieldError(page, 'password')).toHaveText(short);
    await expect(field(page, 'password')).toHaveAttribute('aria-invalid', 'true');

    await page.reload();
    await field(page, 'password').fill('tenletters');
    await page.getByRole('button', { name: /Show password/ }).click();
    await expect(field(page, 'password')).toHaveAttribute('type', 'text');
    await expect(fieldError(page, 'password')).toHaveCount(0);
    await field(page, 'name').click();
    await expect(fieldError(page, 'password')).toHaveText(short);
  });

  test('Password is checked once focus leaves it and its Show button, by tap', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'a tap needs the touch project');
    const short = 'Use at least 15 characters. This password has 10.';
    const showHide = page.locator('button[aria-controls="password"]');
    await page.goto('/sign-up');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create your account' }),
    ).toBeVisible();

    await field(page, 'password').fill('tenletters');
    await showHide.tap();
    await expect(field(page, 'password')).toHaveAttribute('type', 'text');
    await expect(fieldError(page, 'password')).toHaveCount(0);
    await expect(showHide).toBeFocused();
    await field(page, 'name').tap();
    await expect(fieldError(page, 'password')).toHaveText(short);
    await expect(field(page, 'password')).toHaveAttribute('aria-invalid', 'true');

    await page.reload();
    await field(page, 'password').fill('tenletters');
    await showHide.tap();
    await expect(field(page, 'password')).toHaveAttribute('type', 'text');
    await showHide.tap();
    await expect(field(page, 'password')).toHaveAttribute('type', 'password');
    await expect(fieldError(page, 'password')).toHaveCount(0);
    await expect(showHide).toBeFocused();
  });

  test('the Password error is announced as an alert, linked to the field, and passes axe', async ({
    page,
  }) => {
    await page.goto('/sign-up');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create your account' }),
    ).toBeVisible();

    await field(page, 'password').focus();
    await page.keyboard.type('tenletters');
    await page.keyboard.press(tabKey(page));
    await expect(page.getByRole('button', { name: /Show password/ })).toBeFocused();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.keyboard.press(tabKey(page));
    await expect(adult(page)).toBeFocused();
    const alert = page.getByRole('alert');
    await expect(alert).toHaveCount(1);
    await expect(alert).toHaveText('Use at least 15 characters. This password has 10.');
    await expect(alert).toHaveAttribute('id', 'password-error');
    await expect(field(page, 'password')).toHaveAttribute('aria-invalid', 'true');
    await expect(field(page, 'password')).toHaveAttribute(
      'aria-describedby',
      /(^|\s)password-error(\s|$)/,
    );
    await expectAccessible(page, { expectedOrder: signUpOrder(page) });
  });

  test('signs up, lands on /app, and Sign out on Account settings goes to /', async ({
    page,
  }, testInfo) => {
    // The mockup's name, so the screenshot compares with the mockup; the email is unique.
    const user = { ...newUser(), name: 'Maya Okafor' };
    const before = Date.now();
    await signUp(page, user);
    await finishSignUp(page, user);

    await expect(page).toHaveURL(`${baseURL}/app`);
    await expect(page).toHaveTitle('Home | Omni League');
    await expect(homeHeading(page)).toBeVisible();
    await expect(page.getByRole('link', { name: `Account settings: ${user.name}` })).toBeVisible();
    if (!remoteBaseUrl) {
      const account = await accountByEmail(user.email);
      expect(account).toMatchObject({ name: user.name, sessions: 1 });
      expect(account?.adultConfirmedAt).toBeGreaterThanOrEqual(before - 60_000);
    }
    await screenshot(page, testInfo, '62-app-signed-in');
    await expectAccessible(page, {
      expectedOrder: [
        'a[href$="#main"]',
        ...(test.info().project.use.isMobile
          ? ['button[aria-label="Open navigation"]', 'header a[href="/app/account"]']
          : [
              'a[href="/"]',
              'nav[aria-label="Your account"] a[href="/app"]',
              'nav[aria-label="Your account"] a[href="/programs"]',
              'a[href="/app/account"]',
            ]),
        'main a[href="/programs"]',
        'main a[href="/app/organizations/new"]',
        'main a[href="/app/notifications"]',
      ],
    });

    await page.goto('/sign-up');
    await expect(page).toHaveURL(`${baseURL}/app`);

    await page.getByRole('link', { name: `Account settings: ${user.name}` }).click();
    const panel = page.getByRole('region', { name: 'Your details' });
    await expect(page).toHaveURL(`${baseURL}/app/account`);
    await expect(panel).toContainText(user.name);
    await expect(panel).toContainText(user.email);

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(`${baseURL}/`);
    await expect(page.getByRole('heading', { level: 1, name: 'Omni League' })).toBeVisible();
    if (!remoteBaseUrl)
      await expect.poll(async () => (await accountByEmail(user.email))?.sessions).toBe(0);

    await page.goto('/app');
    await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fapp$/);
  });

  test('returnTo=//evil.example/x lands on /app', VIEWPORT_AGNOSTIC, async ({ page }) => {
    const user = newUser('Return');
    await signUp(page, user, '/sign-up?returnTo=%2F%2Fevil.example%2Fx');
    await finishSignUp(page, user);
    await expect(page).toHaveURL(`${baseURL}/app`);
    await expect(homeHeading(page)).toBeVisible();
  });

  for (const raw of [
    'https://evil.example/x',
    '/\\evil.example/x',
    '%2F%2Fevil.example%2Fx',
    '/..//evil.example/x',
    '/.//evil.example/x',
    '/%2e%2e//evil.example/x',
  ]) {
    test(
      `returnTo=${JSON.stringify(raw)} lands on /app after sign-up and when signed in`,
      VIEWPORT_AGNOSTIC,
      async ({ page }) => {
        const query = `?returnTo=${encodeURIComponent(raw)}`;
        const tokens = tokensSettled(page);
        const user = newUser('Variant');
        await signUp(page, user, `/sign-up${query}`);
        await finishSignUp(page, user);
        await expect(page).toHaveURL(`${baseURL}/app`);
        await expect(homeHeading(page)).toBeVisible();
        await tokens;

        await page.goto(`/sign-up${query}`);
        await expect(page).toHaveURL(`${baseURL}/app`);
        await expect(homeHeading(page)).toBeVisible();
      },
    );
  }

  test(
    'every returnTo keeps a signed-in visitor on this site',
    VIEWPORT_AGNOSTIC,
    async ({ page, context }) => {
      test.setTimeout(120_000);
      const offSite: string[] = [];
      context.on('request', (request) => {
        if (new URL(request.url()).hostname.includes('evil')) offSite.push(request.url());
      });
      const first = tokensSettled(page);
      const user = newUser('Fuzz');
      await signUp(page, user);
      await finishSignUp(page, user);
      await expect(page).toHaveURL(`${baseURL}/app`);
      await first;
      const cases: [raw: string, landing: string | null][] = [
        ['/..//evil.example/x', '/app'],
        ['/%2e%2e%2f%2fevil.example', null],
        ['/%2e%2e%5c%5cevil.example', null],
        ['/..\\\\evil.example', '/app'],
        ['/.\\/evil.example', '/app'],
        ['/\t/evil.example', '/app'],
        ['/.\n.//evil.example', '/app'],
        ['/%2F%2Fevil.example', null],
        ['/%5Cevil.example', null],
        ['/／／evil.example', null],
        ['/．．//evil.example', null],
        ['/x#//evil.example', null],
        ['/app?next=//evil.example', null],
        ['/@evil.example', null],
        ['javascript:alert(1)', '/app'],
        ['data:text/html,<script>alert(1)</script>', '/app'],
        ['//evil.example', '/app'],
        ['https://evil.example/app', '/app'],
        [`${baseURL}/app`, '/app'],
        [`/${'a'.repeat(4_000)}`, null],
      ];
      for (const [raw, landing] of cases) {
        const tokens = tokensSettled(page);
        await page.goto(`/sign-up?returnTo=${encodeURIComponent(raw)}`);
        await page.waitForURL((url) => url.pathname !== '/sign-up');
        await tokens;
        const url = new URL(page.url());
        expect(url.origin, raw).toBe(new URL(baseURL).origin);
        expect(url.pathname.startsWith('//'), `${raw} -> ${url.pathname}`).toBe(false);
        if (landing) expect(url.pathname, raw).toBe(landing);
      }
      expect(offSite).toEqual([]);
    },
  );

  test.describe('a name over 100 characters', () => {
    // The mockup's pasted email signature: 105 characters.
    const LONG_NAME =
      'Maya Okafor, Captain, Thursday Night Coed 2s, North Beach Sand Courts, Corpus Christi, TX, (361) 555-0142';
    const NAME_LONG = 'Use 100 characters or fewer.';

    async function expectNameTooLong(page: Page): Promise<void> {
      await expect(fieldError(page, 'name')).toHaveText(NAME_LONG);
      await expect(field(page, 'name')).toHaveAttribute('aria-invalid', 'true');
      await expect(field(page, 'name')).toHaveAttribute(
        'aria-describedby',
        'name-description name-error',
      );
      await expect(field(page, 'name')).toBeFocused();
      await expect(
        page.getByRole('alert').filter({ hasText: 'Sign-up could not be completed.' }),
      ).toHaveCount(0);
      await expect(page).toHaveURL(`${baseURL}/sign-up`);
    }

    test('is refused on the page: nothing is sent, the message is on Name, which takes focus', async ({
      page,
    }, testInfo) => {
      expect(LONG_NAME).toHaveLength(105);
      const sent: string[] = [];
      page.on('request', (request) => {
        if (request.url().includes('/api/auth/sign-up/')) sent.push(request.url());
      });
      await page.goto('/sign-up');
      await fillForm(page, { ...newUser('Long'), name: LONG_NAME });
      await createAccount(page).click();
      await expectNameTooLong(page);
      expect(sent).toEqual([]);
      await screenshot(page, testInfo, '117-sign-up-name-too-long');
      await expectAccessible(page, { expectedOrder: signUpOrder(page) });

      await field(page, 'name').fill(LONG_NAME.slice(0, 100));
      await expect(fieldError(page, 'name')).toHaveCount(0);
      await expect(field(page, 'name')).not.toHaveAttribute('aria-invalid', 'true');
    });

    test('refuses exactly 101 characters after trimming on the page, and sends nothing', async ({
      page,
    }) => {
      const sent: string[] = [];
      page.on('request', (request) => {
        if (request.url().includes('/api/auth/sign-up/')) sent.push(request.url());
      });
      await page.goto('/sign-up');
      await fillForm(page, { ...newUser('Long'), name: `  ${'x'.repeat(101)}  ` });
      await createAccount(page).click();
      await expectNameTooLong(page);
      expect(sent).toEqual([]);
    });

    test('a name of 50 emoji, 100 characters as the page and server count, signs up', async ({
      page,
    }) => {
      const user = { ...newUser(), name: ` ${'\u{1F3D0}'.repeat(50)} ` };
      await signUp(page, user);
      await finishSignUp(page, user);
      await expect(page).toHaveURL(`${baseURL}/app`);
      if (!remoteBaseUrl) {
        expect((await accountByEmail(user.email))?.name).toBe('\u{1F3D0}'.repeat(50));
      }
    });

    test.describe('refused by the server with NAME_INVALID', () => {
      test.use({ expectedFailedRequests: [{ status: 400, path: '/api/auth/sign-up/email' }] });

      test('shows the same message on Name instead of the generic alert', async ({ page }) => {
        await page.route('**/api/auth/sign-up/email', (route) =>
          route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'NAME_INVALID',
              message: 'Enter a name of 1 to 100 characters.',
            }),
          }),
        );
        await signUp(page, newUser('Server long'));
        await expectNameTooLong(page);
        await expectAccessible(page, { expectedOrder: signUpOrder(page) });
      });

      test("shows the message on Name for the backend's own NAME_INVALID answer", async ({
        page,
      }) => {
        const user = newUser('Server long');
        // The page refuses this name itself, so the request is rewritten to reach the backend's rule.
        await page.route('**/api/auth/sign-up/email', (route) =>
          route.continue({
            postData: JSON.stringify({ ...route.request().postDataJSON(), name: 'x'.repeat(101) }),
          }),
        );
        await signUp(page, user);
        await expectNameTooLong(page);
        if (!remoteBaseUrl) expect(await accountByEmail(user.email)).toBeNull();
      });
    });
  });

  // Better Auth refuses a malformed email with 400 VALIDATION_ERROR (convex/auth.test.ts pins
  // the message). The page cannot send one today, so the response is replaced: an email-only
  // refusal shows on Email; one that also names another field is the generic alert.
  test.describe('a VALIDATION_ERROR refusal', VIEWPORT_AGNOSTIC, () => {
    test.use({ expectedFailedRequests: [{ status: 400, path: '/api/auth/sign-up/email' }] });

    for (const [message, onEmail] of [
      ['[body.email] Invalid email address', true],
      [
        '[body.name] Invalid input: expected string, received number; [body.email] Invalid email address',
        false,
      ],
    ] as const) {
      test(`${onEmail ? 'on email only shows on Email' : 'on two fields is the generic alert'}`, async ({
        page,
      }) => {
        await page.route('**/api/auth/sign-up/email', (route) =>
          route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({ code: 'VALIDATION_ERROR', message }),
          }),
        );
        await signUp(page, newUser('Validation'));
        if (onEmail) {
          await expect(fieldError(page, 'email')).toHaveText(
            'Enter an email address like name@example.com.',
          );
          await expect(field(page, 'email')).toHaveAttribute('aria-invalid', 'true');
          await expect(
            page.getByRole('alert').filter({ hasText: 'Sign-up could not be completed.' }),
          ).toHaveCount(0);
        } else {
          await expect(
            page.getByRole('alert').filter({ hasText: 'Sign-up could not be completed.' }),
          ).toBeVisible();
          await expect(fieldError(page, 'email')).toHaveCount(0);
        }
        await expect(page).toHaveURL(`${baseURL}/sign-up`);
      });
    }
  });

  test.describe('the per-IP limit', () => {
    test.use({ expectedFailedRequests: [{ status: 429, path: '/api/auth/sign-up/email' }] });

    // The e2e backend runs under IS_TEST, where the limit is off, so its answer is replayed here.
    test('a 429 shows the network alert, keeps the form, and retries nothing', async ({
      page,
    }, testInfo) => {
      let requests = 0;
      await page.route('**/api/auth/sign-up/email', (route) => {
        requests += 1;
        return route.fulfill({
          status: 429,
          contentType: 'application/json',
          headers: { 'X-Retry-After': '7' },
          body: JSON.stringify({ message: 'Too many requests. Please try again later.' }),
        });
      });
      const user = newUser('Limited');
      await signUp(page, user);
      const alert = page.locator('#form-error');
      await expect(alert).toHaveAttribute('role', 'alert');
      // A deployed preview has sending off, so the 10-second rule answers there; locally the hourly one does.
      const [title, description] = remoteBaseUrl
        ? [
            'Too many attempts. Try again in 10 seconds.',
            'Several sign-ups came from this network in a short time. No account was created.',
          ]
        : ['Too many sign-ups from this network. Try again in an hour.', 'No account was created.'];
      await expect(alert).toContainText(title);
      await expect(alert).toContainText(description);
      await expect(alert).toBeFocused();
      await expect(field(page, 'name')).toHaveValue(user.name);
      await expect(field(page, 'email')).toHaveValue(user.email);
      await expect(password(page)).toHaveValue(user.password);
      await expect(adult(page)).toBeChecked();
      for (const id of ['name', 'email', 'password', 'adult']) {
        await expect(field(page, id)).not.toHaveAttribute('aria-invalid', 'true');
        await expect(fieldError(page, id)).toHaveCount(0);
      }
      await expect(createAccount(page)).toHaveText('Create account');
      await expect(page).toHaveURL(`${baseURL}/sign-up`);
      await screenshot(page, testInfo, '481-sign-up-rate-limited');
      await expectAccessible(page, { expectedOrder: signUpOrder(page) });
      expect(requests).toBe(1);
    });
  });

  // Sending is on in local runs, so a duplicate answers as a new address does; with sending off
  // the 422 message is covered by the page's unit tests.
  test('an email that already has an account gets Check your email, and nothing is sent', async ({
    page,
  }, testInfo) => {
    test.skip(!!remoteBaseUrl, LOCAL_ONLY);
    const existing = await seedUser(newUser('Existing'));
    await page.goto('/sign-up');
    await fillForm(page, { ...newUser('Again'), email: existing.email });
    await createAccount(page).click();
    const checkEmail = page.getByRole('heading', { level: 1, name: 'Check your email' });
    await expect(checkEmail).toBeVisible();
    await expect(checkEmail).toBeFocused();
    await expect(page.getByText(`We sent a link to ${existing.email}.`)).toBeVisible();
    await expect(page).toHaveURL(`${baseURL}/sign-up`);
    expect(await convexRun('testing:readOutbox', { to: existing.email.toLowerCase() })).toEqual([]);
    expect((await accountByEmail(existing.email))?.name).toBe(existing.name);
    await screenshot(page, testInfo, '62-sign-up-exists');
    await expectAccessible(page);
  });
});
