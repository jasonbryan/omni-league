import { expectAccessible, tabKey } from './support/a11y';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { hydrated } from './support/hydrated';
import { fetchRawHtml } from './support/raw-html';
import { topBarFind } from './support/top-bar-find';

const UNKNOWN = '/this-page-does-not-exist';
const PUBLIC_PAGE_CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';
const NOT_FOUND_H1 = /<h1\b[^>]*>\s*Page not found\s*<\/h1>/g;
const HOME_H1 = /<h1\b[^>]*>\s*Find your next game\s*<\/h1>/;
const FIND_LINK_BEFORE_HOME =
  /<main\b[\s\S]*<a\b[^>]*\bhref="\/programs"[^>]*>(?:(?!<\/a>)[\s\S])*Find a program\s*<\/a>[\s\S]*Go to the home page/;
// The home link's text is "Go to the home page"; Angular may leave comment nodes beside it.
const HOME_LINK = /<a\b[^>]*\bhref="\/"[^>]*>(?:(?!<\/a>)[\s\S])*Go to the home page\s*<\/a>/;

test.describe('not-found page', () => {
  test.use({ expectedDocumentStatus: 404 });

  test('raw server HTML: 404 with the public Cache-Control for unknown paths, 200 for /', async ({
    request,
  }) => {
    // `/application/x` is not under /app, so the server renders it.
    for (const path of [UNKNOWN, '/application/x']) {
      const { status, headers, html } = await fetchRawHtml(request, path);
      expect(status, path).toBe(404);
      // Netlify removes the spaces after the commas.
      expect(headers['cache-control']?.replace(/\s+/g, ''), path).toBe(
        PUBLIC_PAGE_CACHE.replace(/\s+/g, ''),
      );
      expect(headers['content-type'], path).toContain('text/html');
      expect(html.match(NOT_FOUND_H1), path).toHaveLength(1);
      expect(html.match(/<h1\b/g), path).toHaveLength(1);
      expect(html, path).toMatch(HOME_LINK);
      expect(html, path).toMatch(FIND_LINK_BEFORE_HOME);
      expect(html, path).toMatch(/<title>[^<]*Page not found[^<]*<\/title>/);
      expect(html, path).not.toContain('aria-label="Open navigation"');
      expect(html.match(/<nav\b/g), path).toHaveLength(1);
      expect(html, path).toMatch(/<footer\b[\s\S]*<nav\b[^>]*aria-label="Footer"/);
      expect(html.slice(html.indexOf('<header'), html.indexOf('</header>')), path).toMatch(
        />Sign in<\/a>/,
      );
    }

    const home = await fetchRawHtml(request, '/');
    expect(home.status).toBe(200);
    expect(home.html).toMatch(HOME_H1);
  });

  test('hydrates; keyboard: skip link, home link focus ring, Enter goes home; axe and landmarks', async ({
    page,
    consoleGuard,
  }) => {
    const response = await page.goto(UNKNOWN);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    const home = page.getByRole('main').getByRole('link', { name: 'Go to the home page' });
    await expect(home).toBeVisible();
    const find = page.getByRole('main').getByRole('link', { name: 'Find a program' });
    await expect(find).toBeVisible();
    await expect(page).toHaveTitle(/Page not found/);
    if (!remoteBaseUrl) {
      await hydrated(consoleGuard);
    }

    const tab = tabKey(page);
    const skipLink = page.getByRole('link', { name: 'Skip to main content' });
    await page.keyboard.press(tab);
    await expect(skipLink).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('main#main')).toBeFocused();
    expect(new URL(page.url()).pathname).toBe(UNKNOWN);

    await page.keyboard.press(tab);
    await expect(find).toBeFocused();
    // Polled, because the button's `transition-all` animates the width from the unfocused `medium`
    // (3px) over 150ms.
    await page.keyboard.press(tab);
    await expect(home).toBeFocused();
    await expect
      .poll(() =>
        home.evaluate((el) => {
          const style = getComputedStyle(el);
          return { style: style.outlineStyle, width: style.outlineWidth };
        }),
      )
      .toEqual({ style: 'solid', width: '2px' });

    await expect(page.getByRole('banner')).toHaveCount(1);
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.getByRole('navigation')).toHaveCount(1);
    await expect(page.getByRole('button')).toHaveCount(0);

    await expectAccessible(page, {
      expectedOrder: [
        'a[href$="#main"]',
        'header a[href="/"]',
        topBarFind(page),
        'header a[href^="/sign-in"]',
        'main a[href="/programs"]',
        'main a[href="/"]',
        'footer a[href="/"]',
        'footer a[href="/programs"]',
        'footer a[href="/app"]',
        'footer a[href="/app/organizations/new"]',
        'footer a[href^="/sign-in"]',
      ],
    });

    await expect(home).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${baseURL}/`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Find your next game' }),
    ).toBeVisible();
    await expect(page).toHaveTitle('Omni League');
  });
});
