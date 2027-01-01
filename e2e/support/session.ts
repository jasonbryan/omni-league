import type { Browser, Page } from '@playwright/test';
import { tokensSettled } from './auth-tokens';
import { convexRun } from './convex';
import { baseURL, remoteBaseUrl } from './env';
import { expect } from './fixtures';
import type { TestUser } from './users';

interface OutboxRow {
  url: string;
}

export async function verificationLink(email: string): Promise<string> {
  const to = email.toLowerCase();
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const rows = (await convexRun('testing:readOutbox', {
          to,
          kind: 'verify-email',
        })) as OutboxRow[];
        link = rows[0]?.url;
        return link;
      },
      { timeout: 20_000 },
    )
    .toBeDefined();
  return link!;
}

async function openInDocument(page: Page, url: string): Promise<void> {
  const { pathname, search, hash } = new URL(url);
  await page.evaluate((path) => {
    history.replaceState(null, '', path);
    dispatchEvent(new PopStateEvent('popstate', { state: null }));
  }, `${pathname}${search}${hash}`);
}

export async function finishSignUp(page: Page, user: TestUser): Promise<void> {
  if (remoteBaseUrl) return;
  await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible({
    timeout: 20_000,
  });
  await openInDocument(page, await verificationLink(user.email));
  await page.locator('#password').fill(user.password);
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
}

export async function signUp(page: Page, user: TestUser): Promise<void> {
  const tokens = tokensSettled(page);
  await page.goto('/sign-up');
  await page.locator('#name').fill(user.name);
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill(user.password);
  await page.getByRole('checkbox', { name: 'I am 18 or older' }).click();
  await page.getByRole('button', { name: /Create account/ }).click();
  await finishSignUp(page, user);
  await expect(page).toHaveURL(`${baseURL}/app`, { timeout: 20_000 });
  await tokens;
}

export async function otherUser(browser: Browser, user: TestUser): Promise<Page> {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await signUp(page, user);
  return page;
}
