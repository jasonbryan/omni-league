import type { Locator, Page, TestInfo } from '@playwright/test';
import { OFFLINE_SAVED_QUERIES } from '../src/app/core/data/convex/offline-saved-queries';
import { PAGE_LOAD_WAIT_MS } from '../src/app/public-layout/page-load-wait-ms';
import { axeScan, describeViolations, expectAccessible } from './support/a11y';
import { expectBadges, PUBLIC_BADGE_HEIGHT } from './support/badges';
import type { ConsoleGuard } from './support/console-guard';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { documentRequests, gotoUnhydrated, settle } from './support/early-submit';
import { gotoHydrated, hydrated } from './support/hydrated';
import { rawGet } from './support/raw-get';
import { RAW_HTTP } from './support/raw-http';
import { fetchRawHtml } from './support/raw-html';
import {
  FULL_LEAGUE,
  FULL_LEAGUE_SLUG,
  PACKED_LEAGUE,
  seedFullSeasonTenant,
} from './support/full-season';
import { answerWithClientShell } from './support/client-shell';
import { organizationHeaderSavedKey } from './support/saved-copies';
import { VIEWPORT_AGNOSTIC } from './support/viewport-agnostic';
import {
  dateFromToday,
  numberedLocations,
  seedSeasons,
  seedTenant,
  SPORT_NAMES,
  tallLocations,
  type Tenant,
} from './support/tenant';
import { holdQueries } from './support/hold-queries';
import { seedTenantWithCamps, type CampPageSeed } from './support/camp';
import { seedCampWaitlistEntry } from './support/camp-registrations';
import { newUser, seedUser } from './support/users';
import type { TournamentSeed } from './support/tournament';
import { screenshot } from './support/screenshot';
import { topBarFind } from './support/top-bar-find';

const PUBLIC_PAGE_CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';
const ORIGIN = new URL(baseURL).origin;

const NO_SEED = 'E2E_BASE_URL is set: no local Convex backend to seed a tenant';

const isDesktop = (testInfo: TestInfo) => testInfo.project.name === 'chromium-desktop';

function smallTenant(): Promise<Tenant> {
  return seedTenant({
    locations: [
      { name: 'Beta Courts', address: '2 Beta Street, Corpus Christi, TX 78402' },
      { name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' },
    ],
    leagues: [
      { name: 'Beta League', sport: 'beachVolleyball', locations: ['Beta Courts', 'Alpha Field'] },
      { name: 'Alpha League', sport: 'soccer', locations: ['Alpha Field'] },
    ],
  });
}

const GULF_COAST_LOCATIONS = [
  {
    name: 'Bayside Athletic Complex',
    address: '4410 Gullwing Commons Dr, Corpus Christi, TX 78412',
  },
  { name: 'Flour Bluff Softball Park', address: '2001 Bluff Diamond Rd, Corpus Christi, TX 78418' },
  { name: 'North Beach Sand Courts', address: '3500 Sandcourt Ln, Corpus Christi, TX 78402' },
];

// Named like the demo organization, so its mark reads "GC".
function gulfCoastTenant(): Promise<Tenant> {
  return seedTenant({
    name: 'Gulf Coast Sport & Social',
    locations: GULF_COAST_LOCATIONS,
    leagues: [
      {
        name: 'Men Over-30 11v11',
        sport: 'soccer',
        locations: ['Bayside Athletic Complex'],
        division: { gender: 'mens', playersPerSide: 11, level: 'rec', ageGroup: 'over30' },
      },
      {
        name: 'Sunday Reverse Coed 4s',
        sport: 'beachVolleyball',
        locations: ['North Beach Sand Courts'],
        division: { gender: 'coed', playersPerSide: 4, level: 'bb', ageGroup: 'adult' },
      },
      {
        name: 'Wednesday Coed Slow-Pitch',
        sport: 'softball',
        locations: ['Flour Bluff Softball Park', 'Bayside Athletic Complex'],
      },
    ],
  });
}

const GULF_COAST_LINE = 'Beach volleyball, soccer, and softball · 3 leagues at 3 locations';

function tallTenant(): Promise<Tenant> {
  return seedTenant({
    locations: tallLocations(),
    leagues: [
      { name: 'Alpha League', sport: 'soccer', locations: ['Location 01'] },
      { name: 'Beta League', sport: 'softball', locations: ['Location 02', 'Location 03'] },
    ],
  });
}

function metaContent(html: string, property: string): string | undefined {
  const tag = new RegExp(`<meta\\b[^>]*\\bproperty="${property}"[^>]*>`).exec(html)?.[0];
  return tag ? /\bcontent="([^"]*)"/.exec(tag)?.[1] : undefined;
}

function metaName(html: string, name: string): string | undefined {
  const tag = new RegExp(`<meta\\b[^>]*\\bname="${name}"[^>]*>`).exec(html)?.[0];
  return tag ? /\bcontent="([^"]*)"/.exec(tag)?.[1] : undefined;
}

function canonicalHrefs(html: string): string[] {
  return [...html.matchAll(/<link\b[^>]*\brel="canonical"[^>]*>/g)].map(
    ([tag]) => /\bhref="([^"]*)"/.exec(tag)?.[1] ?? '',
  );
}

async function plantSavedCopyAndRecordH1s(page: Page, key: string, saved: string): Promise<void> {
  await page.addInitScript(
    ([savedKey, savedValue]) => {
      localStorage.setItem(savedKey, savedValue);
      const seen: string[] = [];
      (window as Window & { e2eH1s?: string[] }).e2eH1s = seen;
      new MutationObserver(() => {
        for (const h1 of document.querySelectorAll('h1')) {
          const text = h1.textContent.trim();
          if (text && !seen.includes(text)) seen.push(text);
        }
      }).observe(document, { subtree: true, childList: true, characterData: true });
    },
    [key, saved] as const,
  );
}

test.describe('organization page: raw server HTML', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  test(
    'the description tags end with the City, state when the organization has one, and are as before without',
    RAW_HTTP,
    async ({ request }) => {
      const withCity = await seedTenant({ cityState: 'Corpus Christi, TX' });
      const without = await seedTenant();
      const { html } = await fetchRawHtml(request, withCity.path);
      const expected = `Leagues and locations of ${withCity.name} on Omni League in Corpus Christi, TX.`;
      expect(metaContent(html, 'og:description')).toBe(expected);
      expect(metaName(html, 'description')).toBe(expected);

      const { html: plain } = await fetchRawHtml(request, without.path);
      const plainExpected = `Leagues and locations of ${without.name} on Omni League.`;
      expect(metaContent(plain, 'og:description')).toBe(plainExpected);
      expect(metaName(plain, 'description')).toBe(plainExpected);
    },
  );

  test(
    'an organization with no published league links "Find another program" to /programs',
    RAW_HTTP,
    async ({ request }) => {
      const tenant = await seedTenant();
      const { status, html } = await fetchRawHtml(request, tenant.path);
      expect(status).toBe(200);
      const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
      expect(main).toMatch(
        /<a\b[^>]*\bhref="\/programs"[^>]*>(?:(?!<\/a>)[\s\S])*Find another program\s*<\/a>/,
      );
    },
  );

  test(
    '200 with the public Cache-Control, content, meta, row ids, and tiles; a query string changes nothing',
    RAW_HTTP,
    async ({ request }) => {
      const tenant = await smallTenant();
      const canonical = `${ORIGIN}${tenant.path}`;

      for (const query of ['', '?ott=x', '?utm_source=x']) {
        const path = `${tenant.path}${query}`;
        const { status, headers, html } = await fetchRawHtml(request, path);
        expect(status, path).toBe(200);
        // Netlify removes the spaces after the commas.
        expect(headers['cache-control']?.replace(/\s+/g, ''), path).toBe(
          PUBLIC_PAGE_CACHE.replace(/\s+/g, ''),
        );
        expect(headers['content-type'], path).toContain('text/html');

        expect(html.match(/<h1\b/g), path).toHaveLength(1);
        expect(html, path).toMatch(new RegExp(`<h1\\b[^>]*>\\s*${tenant.name}\\s*</h1>`));
        for (const location of tenant.locations) {
          expect(html, path).toContain(`>${location.name}</h3>`);
          expect(html, path).toMatch(new RegExp(`>\\s*${location.address}\\s*<`));
        }
        for (const league of tenant.leagues) {
          expect(html, path).toMatch(new RegExp(`<h3\\b[^>]*>\\s*<a\\b[^>]*>${league.name}</a>`));
          expect(html, path).toMatch(
            new RegExp(`>\\s*${SPORT_NAMES[league.sport]} · [^<]*\\s*</p>`),
          );
        }

        expect(html, path).toContain(`<title>${tenant.name} | Omni League</title>`);
        expect(metaContent(html, 'og:title'), path).toBe(tenant.name);
        expect(metaContent(html, 'og:description'), path).toBe(
          `Leagues and locations of ${tenant.name} on Omni League.`,
        );
        expect(metaContent(html, 'og:type'), path).toBe('website');
        expect(metaContent(html, 'og:url'), path).toBe(canonical);
        expect(canonicalHrefs(html), path).toEqual([canonical]);

        expect(html, path).not.toContain(`aria-label="${tenant.name}"`);
        for (const id of ['league-1', 'league-2', 'location-1', 'location-2']) {
          expect(html, `${path} #${id}`).toMatch(new RegExp(`\\sid="${id}"`));
        }

        expect(html, path).toMatch(
          />\s*Beach volleyball and soccer · 2 leagues at 2 locations\s*</,
        );
        expect(html, path).not.toContain('<dl');

        if (query) expect(html, path).not.toContain(query.slice(1));
      }
    },
  );
});

test.describe('organization page: more than 5 rows per list', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  test(
    'raw: 5 league rows, 5 location rows, and the totals in the hero line and the Leagues heading',
    RAW_HTTP,
    async ({ request }) => {
      const locations = numberedLocations(13);
      const tenant = await seedTenant({
        locations,
        leagues: Array.from({ length: 13 }, (_, i) => ({
          name: `League ${String(i + 1).padStart(2, '0')}`,
          sport: i % 2 ? ('soccer' as const) : ('softball' as const),
          locations: [locations[12 - i].name],
        })),
      });
      const { status, headers, html } = await fetchRawHtml(request, `${tenant.path}?utm_source=x`);
      expect(status).toBe(200);
      // Netlify removes the spaces after the commas.
      expect(headers['cache-control']?.replace(/\s+/g, '')).toBe(
        PUBLIC_PAGE_CACHE.replace(/\s+/g, ''),
      );

      const content = html;
      const shownLeagues = tenant.leagues.slice(0, 5);
      const shownLocations = tenant.locations.slice(0, 5);
      expect(
        [...content.matchAll(/\sid="(league|location)-(\d+)"/g)].map(
          ([, kind, n]) => `${kind}-${n}`,
        ),
      ).toEqual([
        ...[1, 2, 3, 4, 5].map((n) => `league-${n}`),
        ...[1, 2, 3, 4, 5].map((n) => `location-${n}`),
      ]);
      expect(
        [...content.matchAll(/<h3\b[^>]*>\s*(?:<a\b[^>]*>)?([^<]*)/g)].map(([, name]) =>
          name.trim(),
        ),
      ).toEqual([
        ...shownLeagues.map((league) => league.name),
        ...shownLocations.map((location) => location.name),
      ]);
      for (const hidden of [tenant.leagues[5], tenant.locations[5]]) {
        expect(content).not.toContain(`>${hidden.name}</h3>`);
        expect(content).not.toContain(`>${hidden.name}</a>`);
      }
      expect(content).toMatch(new RegExp(`${tenant.leagues[0].locations[0]}\\s*<`));

      expect(html).toMatch(/>\s*Soccer and softball · 13 leagues at 13 locations\s*</);
      expect(html).toMatch(/role="status"[^>]*>\s*<span\b[^>]*>13<\/span>\s*leagues\s*</);

      expect(html).not.toContain('utm_source');
    },
  );
});

test.describe('organization page in the browser', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  test('hydrates with no console error and passes the axe helper; no sidebar and no menu button', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    const tenant = await tallTenant();
    await page.goto(tenant.path);
    await expect(page.getByRole('heading', { level: 1, name: tenant.name })).toBeVisible();
    await hydrated(consoleGuard);
    await expect(page).toHaveTitle(`${tenant.name} | Omni League`);

    await expect(page.getByRole('button', { name: 'Open navigation' })).toHaveCount(0);
    await expect(page.getByRole('navigation')).toHaveCount(2);
    await expectAccessible(page, {
      expectedOrder: [
        'a[href$="#main"]',
        'header a[href="/"]',
        topBarFind(page),
        'header a[href^="/sign-in"]',
        'nav[aria-label="Sports"] li:nth-child(1) a',
        'nav[aria-label="Sports"] li:nth-child(2) a',
        'nav[aria-label="Sports"] li:nth-child(3) a',
        ...(isDesktop(testInfo)
          ? [
              '[data-filter-buttons] div button:nth-child(1)',
              '[data-filter-buttons] div button:nth-child(2)',
            ]
          : ['[data-filter-buttons] > button']),
        ...tenant.leagues.map(
          (league) =>
            `main a[href="${tenant.path}/leagues/${league.name.toLowerCase().replaceAll(' ', '-')}"]`,
        ),
        'footer a[href="/"]',
        'footer a[href="/programs"]',
        'footer a[href="/app"]',
        'footer a[href="/app/organizations/new"]',
        'footer a[href^="/sign-in"]',
      ],
    });
  });

  test.describe('with JavaScript disabled', () => {
    test.use({ javaScriptEnabled: false });

    test('360: every league and location is in the page content, with no menu button', async ({
      page,
    }, testInfo) => {
      test.skip(isDesktop(testInfo), 'the phone layout runs at 360px only');
      const tenant = await smallTenant();
      await page.goto(tenant.path);
      await expect(page.getByRole('button', { name: 'Open navigation' })).toHaveCount(0);
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { level: 3 })).toHaveText([
        ...tenant.leagues.map((league) => league.name),
        ...tenant.locations.map((location) => location.name),
      ]);
      for (const location of tenant.locations) {
        await expect(main.getByText(location.address)).toBeVisible();
      }
    });
  });

  test(
    'a league added after load appears without a reload in its list and the hero line',
    VIEWPORT_AGNOSTIC,
    async ({ page, consoleGuard }) => {
      const tenant = await smallTenant();
      await gotoHydrated(page, consoleGuard, tenant.path);
      await page.evaluate(() => {
        (window as Window & { e2eNoReload?: boolean }).e2eNoReload = true;
      });
      const main = page.getByRole('main');
      await expect(main.getByText('· 2 leagues at 2 locations')).toBeVisible();

      await convexRun('testing:addLeague', {
        organizationSlug: tenant.slug,
        name: 'Zulu League',
        sport: 'softball',
        locations: ['Beta Courts'],
      });

      await expect(main.locator('#league-3 h3')).toHaveText('Zulu League');
      await expect(main.locator('#league-3')).toContainText('Softball');
      await expect(main.locator('#league-3')).toContainText('Beta Courts');
      await expect(main.getByText('· 3 leagues at 2 locations')).toBeVisible();
      expect(
        await page.evaluate(() => (window as Window & { e2eNoReload?: boolean }).e2eNoReload),
      ).toBe(true);
    },
  );

  // A saved copy never takes part in hydration. The server-rendered first load carries a
  // TransferState entry, which wins over the saved copy, so the page hydrates the server HTML
  // unchanged, and the live result then replaces the saved copy in storage.
  test(
    'hydrates the transferred value over a saved copy with no console error, then saves the live result',
    VIEWPORT_AGNOSTIC,
    async ({ page, consoleGuard }) => {
      const tenant = await smallTenant();
      const key = organizationHeaderSavedKey(tenant.slug);
      const savedAt = Date.now() - 60_000;
      const saved = JSON.stringify({
        v: {
          name: 'Saved Copy Name',
          slug: tenant.slug,
          leagueCount: 0,
          locationCount: 0,
          sportCount: 0,
          sports: [],
        },
        savedAt,
        usedAt: savedAt,
        version: OFFLINE_SAVED_QUERIES[0].version,
      });
      await plantSavedCopyAndRecordH1s(page, key, saved);

      await page.goto(tenant.path);
      await expect(page.getByRole('heading', { level: 1, name: tenant.name })).toBeVisible();
      await hydrated(consoleGuard);
      await expect
        .poll(() =>
          page.evaluate(
            (savedKey) =>
              (JSON.parse(localStorage.getItem(savedKey) ?? 'null') as { v?: { name?: string } })?.v
                ?.name,
            key,
          ),
        )
        .toBe(tenant.name);
      expect(
        await page.evaluate(() => (window as Window & { e2eH1s?: string[] }).e2eH1s ?? []),
      ).not.toContain('Saved Copy Name');
      await expect(page.locator('[data-saved-copy-note]')).toHaveCount(0);
    },
  );

  test('an organization with no leagues shows the empty state and no Leagues or Locations section', async ({
    page,
    consoleGuard,
  }) => {
    const tenant = await seedTenant({ name: 'E2E Empty Org' });
    await gotoHydrated(page, consoleGuard, tenant.path);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 })).toHaveText(tenant.name);
    await expect(main.getByText('No leagues published yet')).toBeVisible();
    await expect(main.getByRole('heading', { level: 2, name: 'No leagues yet' })).toBeVisible();
    await expect(
      main.getByText(
        'Leagues this organization runs will be listed here, with their seasons and how to register.',
      ),
    ).toBeVisible();
    await expect(main.getByRole('heading', { name: /^(Leagues|Locations)$/ })).toHaveCount(0);
    await expect(main.locator('li')).toHaveCount(0);
    await expectAccessible(page);
  });
});

test.describe('organization page: hero, divisions, and sports', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  test(
    'raw: the hidden initials mark, the h1, the hero line, each league with its division, and each location with its sports',
    RAW_HTTP,
    async ({ request }) => {
      const tenant = await gulfCoastTenant();
      const { status, html: rendered } = await fetchRawHtml(request, tenant.path);
      expect(status).toBe(200);
      const html = rendered.replaceAll('&#39;', "'");

      expect(html).toMatch(
        /<app-organization-mark\b[^>]*\baria-hidden="true"[^>]*>\s*(?:<!--[^>]*-->\s*)*GC\s*(?:<!--[^>]*-->\s*)*<\/app-organization-mark>\s*<h1\b/,
      );
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      expect(html).toMatch(
        new RegExp(`<h1\\b[^>]*>\\s*${tenant.name.replace('&', '&amp;')}\\s*</h1>`),
      );
      expect(html).toMatch(new RegExp(`>\\s*${GULF_COAST_LINE}\\s*<`));

      expect(html).toMatch(
        />\s*Men · 11v11 · Rec · 30\+\s*<\/p>\s*(?:<!--[^>]*-->\s*)*<p[^>]*>\s*Soccer · Bayside/,
      );
      expect(html).toMatch(
        />\s*Coed · 4v4 · BB\s*<\/p>\s*(?:<!--[^>]*-->\s*)*<p[^>]*>\s*Beach volleyball · North/,
      );
      expect(html).toMatch(
        />\s*Softball · Flour Bluff Softball Park, Bayside Athletic Complex\s*<\/p>/,
      );

      expect(html).toMatch(
        /<h3\b[^>]*>\s*Bayside Athletic Complex\s*<\/h3>[\s\S]*?>\s*Soccer, softball\s*<\/p>/,
      );
      expect(html).toMatch(
        /<h3\b[^>]*>\s*North Beach Sand Courts\s*<\/h3>[\s\S]*?>\s*Beach volleyball\s*<\/p>/,
      );
      expect(html).not.toContain('Loading the organization.');
    },
  );

  test('browser: the mark is 32px on a phone and 48px from 768px, on the h1 line', async ({
    page,
    consoleGuard,
  }) => {
    const tenant = await gulfCoastTenant();
    await gotoHydrated(page, consoleGuard, tenant.path);
    const mark = page.locator('app-organization-mark');
    const h1 = page.getByRole('heading', { level: 1 });
    const size = (page.viewportSize()?.width ?? 0) >= 768 ? 48 : 32;
    const markBox = await mark.boundingBox();
    const h1Box = await h1.boundingBox();
    expect(markBox?.width).toBe(size);
    expect(markBox?.height).toBe(size);
    const markMiddle = (markBox?.y ?? 0) + size / 2;
    expect(markMiddle).toBeGreaterThan(h1Box?.y ?? Infinity);
    expect(markMiddle).toBeLessThan((h1Box?.y ?? 0) + (h1Box?.height ?? 0));
    expect(markBox?.x).toBeLessThan(h1Box?.x ?? 0);
    await expect(mark).toHaveAttribute('aria-hidden', 'true');
    await expectAccessible(page);
  });

  test('browser: the leagues sit beside the locations from 1024px and above them below', async ({
    page,
    consoleGuard,
  }) => {
    const tenant = await gulfCoastTenant();
    await gotoHydrated(page, consoleGuard, tenant.path);
    const leagues = await page.locator('#leagues').boundingBox();
    const locations = await page.locator('#locations').boundingBox();
    if ((page.viewportSize()?.width ?? 0) >= 1024) {
      expect(locations?.x).toBeGreaterThan((leagues?.x ?? 0) + (leagues?.width ?? 0) - 1);
      expect(locations?.y).toBeLessThan((leagues?.y ?? 0) + 100);
    } else {
      expect(locations?.y).toBeGreaterThan((leagues?.y ?? 0) + (leagues?.height ?? 0) - 1);
    }
  });

  test('browser: nothing scrolls sideways at 320px', async ({ page, consoleGuard }) => {
    const tenant = await gulfCoastTenant();
    await gotoHydrated(page, consoleGuard, tenant.path);
    await page.setViewportSize({ width: 320, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
  });
});

test.describe('organization page: first load', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  test('never shows the skeleton, keeps the server-rendered h1 element, and leaves focus where it was', async ({
    page,
    consoleGuard,
  }) => {
    const tenant = await smallTenant();
    await page.addInitScript(() => {
      const watch = window as Window & { e2eSkeletonSeen?: boolean; e2eFirstH1?: Element };
      watch.e2eSkeletonSeen = false;
      const check = () => {
        const first = document.querySelector('main h1');
        if (first && !watch.e2eFirstH1) watch.e2eFirstH1 = first;
        if (document.body.textContent.includes('Loading the organization.')) {
          watch.e2eSkeletonSeen = true;
        }
      };
      new MutationObserver(check).observe(document, {
        subtree: true,
        childList: true,
        characterData: true,
      });
    });
    await page.goto(tenant.path);
    await expect(page.getByRole('heading', { level: 1, name: tenant.name })).toBeVisible();
    await hydrated(consoleGuard);
    const watched = await page.evaluate(() => {
      const watch = window as Window & { e2eSkeletonSeen?: boolean; e2eFirstH1?: Element };
      return {
        skeletonSeen: watch.e2eSkeletonSeen,
        sameH1:
          watch.e2eFirstH1 !== undefined && watch.e2eFirstH1 === document.querySelector('main h1'),
        mainFocused: document.activeElement === document.querySelector('main#main'),
      };
    });
    expect(watched).toEqual({ skeletonSeen: false, sameH1: true, mainFocused: false });
  });
});

test.describe('organization page: after an in-app navigation', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  async function navigateToHeldOrganization(page: Page, consoleGuard: ConsoleGuard) {
    const tenant = await smallTenant();
    const leaguePath = `${tenant.path}/leagues/alpha-league`;
    const held = await holdQueries(page, [
      'organizations:getPublicPage',
      'organizations:listPublicLeagues',
      'organizations:listPublicLocations',
    ]);
    await page.goto(leaguePath);
    await expect(page.getByRole('heading', { level: 1, name: 'Alpha League' })).toBeVisible();
    await hydrated(consoleGuard);

    await page
      .getByRole('navigation', { name: 'Breadcrumb' })
      .getByRole('link', { name: tenant.name })
      .click();
    await expect.poll(() => held.isHolding()).toBe(true);
    await expect(page).toHaveURL(`${baseURL}${tenant.path}`);
    return { tenant, held };
  }

  test('pulses the skeleton only while the visitor allows motion', async ({
    page,
    consoleGuard,
  }) => {
    const { held } = await navigateToHeldOrganization(page, consoleGuard);
    const bar = page.getByTestId('organization-skeleton').locator('[data-slot="skeleton"]').first();
    const animationName = () => bar.evaluate((element) => getComputedStyle(element).animationName);

    await expect.poll(animationName).toBe('pulse');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(animationName).toBe('none');

    held.release();
    await expect(page.getByTestId('organization-skeleton')).toHaveCount(0);
  });

  test('shows the skeleton with its status while the data is on its way, then the page within 4px of it, with focus on main', async ({
    page,
    consoleGuard,
  }) => {
    const { tenant, held } = await navigateToHeldOrganization(page, consoleGuard);

    const skeleton = page.getByTestId('organization-skeleton');
    await expect(skeleton).toBeVisible();
    await expect(skeleton.getByRole('status')).toHaveText('Loading the organization.');
    await expect(skeleton.getByRole('status')).toHaveClass(/sr-only/);
    await expect(page.locator('main').getByRole('heading')).toHaveCount(0);
    await expect(page.locator('main[id="main"]')).toBeFocused();
    const skeletonScan = await axeScan(page);
    expect(describeViolations(skeletonScan.violations)).toEqual([]);
    const bar = await skeleton.locator('span').nth(1).boundingBox();
    const markBar = await skeleton.locator('span').first().boundingBox();

    held.release();
    const h1 = page.getByRole('heading', { level: 1, name: tenant.name });
    await expect(h1).toBeVisible();
    await expect(skeleton).toHaveCount(0);
    const heading = await h1.boundingBox();
    expect(Math.abs((heading?.y ?? Infinity) - (bar?.y ?? -Infinity))).toBeLessThanOrEqual(4);
    const mark = await page.locator('app-organization-mark').boundingBox();
    expect(Math.abs((mark?.y ?? Infinity) - (markBar?.y ?? -Infinity))).toBeLessThanOrEqual(4);
    expect(mark?.width).toBe(markBar?.width);
    await expect(page.locator('main[id="main"]')).toBeFocused();
  });
});

test.describe('organization page: unknown slug', () => {
  test.use({ expectedDocumentStatus: 404 });

  test(
    'raw: 404 with the public Cache-Control and the not-found view, top bar only',
    RAW_HTTP,
    async ({ request }) => {
      const { status, headers, html } = await fetchRawHtml(
        request,
        '/organizations/does-not-exist',
      );
      expect(status).toBe(404);
      expect(headers['cache-control']?.replace(/\s+/g, '')).toBe(
        PUBLIC_PAGE_CACHE.replace(/\s+/g, ''),
      );
      expect(html).toMatch(/<h1\b[^>]*>\s*Page not found\s*<\/h1>/);
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      expect(html.match(/<nav\b[^>]*>/g)).toHaveLength(1);
      expect(html).toContain('aria-label="Footer"');
      expect(html).not.toContain('aria-label="Open navigation"');
      expect(html).not.toMatch(/<link\b[^>]*rel="canonical"|property="og:/);
    },
  );

  test(
    'browser: the same view, with no console error',
    VIEWPORT_AGNOSTIC,
    async ({ page, consoleGuard }) => {
      const response = await page.goto('/organizations/does-not-exist');
      expect(response?.status()).toBe(404);
      await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
      if (!remoteBaseUrl) await hydrated(consoleGuard);
      await expect(page.getByRole('navigation')).toHaveCount(1);
      await expect(page.getByRole('button')).toHaveCount(0);
      await expect(page).toHaveTitle('Page not found | Omni League');
    },
  );
});

// A query string the router cannot decode (`?ref=%`, a truncated tracking link) renders the page as
// if there were none. Not a redirect: Netlify copies the query string into a Location without one,
// so it would loop. Against a preview it uses the demo organization.
test.describe('organization page: undecodable query string', () => {
  test('raw: the same page, cacheable, with no query string in the HTML', RAW_HTTP, async () => {
    const path = remoteBaseUrl
      ? '/organizations/gulf-coast-sport-social'
      : (await smallTenant()).path;
    const h1 = (html: string) => /<h1\b[^>]*>[^<]*<\/h1>/.exec(html)?.[0];
    const bare = await rawGet(path);
    expect(bare.status).toBe(200);
    expect(h1(bare.body)).not.toMatch(/Omni League|Page not found/);

    for (const query of ['?ref=%', '?q=%E0%A4%A', '?utm_source=x&ref=%']) {
      const response = await rawGet(`${path}${query}`);
      expect(response.status, query).toBe(200);
      expect(response.location, query).toBeUndefined();
      // Netlify removes the spaces after the commas.
      expect(response.headers['cache-control']?.replace(/\s+/g, ''), query).toBe(
        PUBLIC_PAGE_CACHE.replace(/\s+/g, ''),
      );
      expect(response.headers['netlify-vary'], query).toBe('query');
      expect(h1(response.body), query).toBe(h1(bare.body));
      for (const echo of ['ref=%', 'utm_source', '%E0%A4%A']) {
        expect(response.body, query).not.toContain(echo);
      }
    }
  });

  // The browser's router parses the same URL after hydration. If it cannot decode the query string
  // it warns NG04018 and navigates to `/`, so the visitor ends on the home page.
  test(
    'browser: the organization page stays after hydration, at the same path',
    VIEWPORT_AGNOSTIC,
    async ({ page, consoleGuard }) => {
      const { path, name } = remoteBaseUrl
        ? { path: '/organizations/gulf-coast-sport-social', name: 'Gulf Coast Sport & Social' }
        : await smallTenant();

      const response = await page.goto(`${path}?ref=%`);
      expect(response?.status()).toBe(200);
      if (remoteBaseUrl) await page.waitForLoadState('networkidle');
      else await hydrated(consoleGuard);
      await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
      await expect(page).toHaveTitle(`${name} | Omni League`);
      expect(new URL(page.url()).pathname).toBe(path);
    },
  );
});

// A fragment the router cannot decode (`#%`) is read as no fragment, as an undecodable query string
// is. The server never sees a fragment, so only the browser's router can send the visitor to `/`
// (NG04018). The test collects the console messages itself: the console fixture fails only on
// NG05xx warnings. Against a preview it uses the demo organization.
test.describe('organization page: undecodable fragment', () => {
  test(
    'browser: the organization page stays after the first navigation, with no NG04018',
    VIEWPORT_AGNOSTIC,
    async ({ page, consoleGuard }) => {
      const { path, name } = remoteBaseUrl
        ? { path: '/organizations/gulf-coast-sport-social', name: 'Gulf Coast Sport & Social' }
        : await smallTenant();
      const messages: string[] = [];
      page.on('console', (message) => messages.push(`${message.type()}: ${message.text()}`));

      const response = await page.goto(`${path}#%`);
      expect(response?.status()).toBe(200);
      // The server-rendered HTML shows the page whatever the router does next, so wait until the
      // client router's first navigation has finished: the app is stable once it has hydrated.
      if (remoteBaseUrl) await page.waitForLoadState('networkidle');
      else await hydrated(consoleGuard);

      expect(messages.filter((message) => message.includes('NG04018'))).toEqual([]);
      expect(new URL(page.url()).pathname).toBe(path);
      await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
    },
  );
});

test.describe('tenant isolation', VIEWPORT_AGNOSTIC, () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  for (const label of ['first', 'second']) {
    test(`the ${label} tenant's page shows only its own leagues and locations`, async ({
      page,
    }) => {
      const tenant = await seedTenant({
        name: `E2E Isolation ${label}`,
        locations: [{ name: `Field ${label}`, address: `1 ${label} Road` }],
        leagues: [{ name: `League ${label}`, sport: 'soccer', locations: [`Field ${label}`] }],
      });
      await page.goto(tenant.path);
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { level: 1 })).toHaveText(tenant.name);
      await expect(main.getByRole('heading', { level: 3 })).toHaveText([
        `League ${label}`,
        `Field ${label}`,
      ]);
    });
  }
});

const plainText = (html: string): string =>
  html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const sectionOf = (html: string): string => {
  const at = html.indexOf('id="registration-open"');
  return html.slice(html.lastIndexOf('<section', at), html.indexOf('</section>', at));
};

async function openSeasonsTenant(): Promise<Tenant> {
  const tenant = await seedTenant({
    name: 'E2E Open Seasons',
    locations: [
      { name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' },
      { name: 'Beta Diamond', address: '2 Beta Road, Corpus Christi, TX 78412' },
    ],
    leagues: [
      {
        name: 'Open League',
        sport: 'soccer',
        locations: ['Alpha Field'],
        division: { gender: 'coed', playersPerSide: 7, level: 'rec', ageGroup: 'adult' },
      },
      { name: 'Diamond League', sport: 'softball', locations: ['Beta Diamond'] },
    ],
  });
  await seedSeasons(tenant, 'open-league', [
    {
      name: 'Later Season',
      slug: 'later-season',
      startDate: dateFromToday(40),
      endDate: dateFromToday(100),
      registrationDeadline: dateFromToday(15),
    },
    {
      name: 'Sooner Season',
      slug: 'sooner-season',
      startDate: dateFromToday(30),
      endDate: dateFromToday(90),
      registrationDeadline: dateFromToday(5),
    },
    {
      name: 'Closed Season',
      slug: 'closed-season',
      startDate: dateFromToday(10),
      endDate: dateFromToday(70),
      registrationDeadline: dateFromToday(-3),
    },
    {
      name: 'Current Season',
      slug: 'current-season',
      startDate: dateFromToday(-20),
      endDate: dateFromToday(40),
      registrationDeadline: dateFromToday(-40),
    },
  ]);
  return tenant;
}

test.describe('organization page: Registration open', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  test(
    'raw: the open seasons are cards, soonest deadline first, each with its Register link; the hero jumps to them',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const tenant = await openSeasonsTenant();
      const { html } = await fetchRawHtml(request, tenant.path);
      const section = sectionOf(html);

      expect(plainText(section)).toContain(
        'Registration open Register a team, or register as a free agent and an organizer places you on one.',
      );
      const sooner = section.indexOf('Sooner Season');
      const later = section.indexOf('Later Season');
      expect(sooner).toBeGreaterThan(-1);
      expect(later).toBeGreaterThan(sooner);
      expect(section).not.toContain('Closed Season');
      expect(section.match(/<h3\b/g)).toHaveLength(2);
      expect(plainText(section)).toContain('Coed · 7v7 · Rec, teams of at least 4');
      expect(plainText(section)).toContain('Alpha Field');

      for (const season of ['sooner-season', 'later-season']) {
        const href = `${tenant.path}/leagues/open-league/seasons/${season}`;
        expect(section, season).toMatch(
          new RegExp(`<a\\b[^>]*href="[^"]*${href}#registration"[^>]*>Register`),
        );
      }
      expect(plainText(section)).toContain('Register for Open League, Sooner Season');
      expect(html).toMatch(
        new RegExp(`<a\\b[^>]*href="${tenant.path}#registration-open"[^>]*>Register for a season`),
      );
    },
  );

  test(
    'raw: a league row leads with the season open for registration, with a Register link to its registration card; a league with no season says none',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const tenant = await openSeasonsTenant();
      const { html } = await fetchRawHtml(request, tenant.path);
      const rows = html.slice(html.indexOf('id="leagues"'));
      const row = (n: number) =>
        plainText(
          rows.slice(rows.indexOf(`id="league-${n}"`), rows.indexOf(`id="league-${n + 1}"`)),
        );
      expect(row(1)).toContain('Softball · Beta Diamond No upcoming season');
      expect(row(2)).toMatch(
        /Soccer · Alpha Field Registration open Sooner Season · closes [A-Z][a-z]{2} \d{1,2} Register for Open League, Sooner Season/,
      );
      expect(rows).toMatch(
        new RegExp(
          `<a\\b[^>]*href="${tenant.path}/leagues/open-league/seasons/sooner-season#registration"[^>]*>Register<span class="sr-only">`,
        ),
      );
    },
  );

  test(
    'raw: with no open season the section says so and the hero has no Register button; the softball view names softball',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const tenant = await smallTenant();
      const { html } = await fetchRawHtml(request, tenant.path);
      expect(plainText(sectionOf(html))).toBe(
        'Registration open No season is open for registration right now. Each league below shows its next season once it is published.',
      );
      expect(html).not.toContain('#registration-open"');

      const withOpen = await openSeasonsTenant();
      const softball = await fetchRawHtml(request, `${withOpen.path}/sports/softball`);
      expect(plainText(sectionOf(softball.html))).toBe(
        'Registration open No softball season is open for registration right now. Each league below shows its next season once it is published.',
      );
      expect(softball.html).not.toContain('#registration-open"');
      const soccer = await fetchRawHtml(request, `${withOpen.path}/sports/soccer`);
      expect(soccer.html).toContain('Sooner Season');
      expect(soccer.html).toContain(`href="${withOpen.path}/sports/soccer#registration-open"`);
    },
  );

  test('browser: Register for a season jumps to the section, and the page passes the axe helper', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    const tenant = await openSeasonsTenant();
    await gotoHydrated(page, consoleGuard, tenant.path);
    const section = page.locator('#registration-open');
    await expect(
      section.getByRole('heading', { level: 2, name: 'Registration open' }),
    ).toBeVisible();
    await expect(section.locator(':scope > ul > li')).toHaveCount(2);
    await page.getByRole('link', { name: 'Register for a season' }).click();
    await expect(page).toHaveURL(`${tenant.path}#registration-open`);
    await expect(section).toBeInViewport();
    await screenshot(page, testInfo, '243-registration-open');
    await expectAccessible(page);
  });

  test(
    'browser: Register for a season pressed before hydration jumps to the section, with no console error',
    VIEWPORT_AGNOSTIC,
    async ({ page, consoleGuard }) => {
      const tenant = await openSeasonsTenant();
      const unhydrated = await gotoUnhydrated(page, consoleGuard, tenant.path, 'OrganizationPage');
      const requests = documentRequests(page);

      await page.getByRole('link', { name: 'Register for a season' }).click();
      unhydrated.release();
      await hydrated(consoleGuard, { page });
      await settle(page);

      expect(page.url()).toBe(`${baseURL}${tenant.path}#registration-open`);
      expect(requests).toEqual([]);
    },
  );

  test('browser: a Register link opens the season page at its registration card', async ({
    page,
    consoleGuard,
  }) => {
    const tenant = await openSeasonsTenant();
    await gotoHydrated(page, consoleGuard, tenant.path);
    await page
      .locator('#registration-open')
      .getByRole('link', { name: 'Register for Open League, Sooner Season' })
      .click();
    await expect(page).toHaveURL(
      `${tenant.path}/leagues/open-league/seasons/sooner-season#registration`,
    );
    await expect(page.getByRole('heading', { level: 1, name: 'Sooner Season' })).toBeVisible();
    await expect(page.locator('#registration')).toBeVisible();
  });

  test('browser: the Register link in a league row opens the season page at its registration card, and the page passes the axe helper', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    const tenant = await openSeasonsTenant();
    await gotoHydrated(page, consoleGuard, tenant.path);
    const register = page
      .locator('#leagues')
      .getByRole('link', { name: 'Register for Open League, Sooner Season' });
    await expect(register).toHaveCount(1);
    await expectAccessible(page);
    if (testInfo.project.name.includes('mobile')) {
      expect((await register.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    } else {
      expect((await register.boundingBox())?.height).toBeGreaterThanOrEqual(24);
    }
    await page.setViewportSize({ width: 320, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
    await register.click();
    await expect(page).toHaveURL(
      `${tenant.path}/leagues/open-league/seasons/sooner-season#registration`,
    );
    await expect(page.locator('#registration')).toBeVisible();
  });

  const SKELETON_WIDTHS = [
    { name: 'the default width', width: undefined },
    { name: 'a touch screen 800px wide and a mouse 600px wide', width: { touch: 800, mouse: 600 } },
  ];
  for (const { name, width } of SKELETON_WIDTHS) {
    test(`browser: the Leagues heading stays where it is as the open seasons arrive at ${name}`, async ({
      page,
      consoleGuard,
    }, testInfo) => {
      test.skip(
        !['chromium-desktop', 'chromium-mobile'].includes(testInfo.project.name),
        'one Chromium project per pointer',
      );
      const touch = testInfo.project.name === 'chromium-mobile';
      const tenant = await openSeasonsTenant();
      await gotoHydrated(page, consoleGuard, tenant.path);
      await expect(page.locator('#registration-open > ul > li')).toHaveCount(2);
      // The client shell renders the saved lists at once, so dropping the open seasons' copy and holding their answer leaves only that section loading.
      await page.evaluate(() => {
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith('cvx-saved:seasons:listOpenForOrganization')) {
            localStorage.removeItem(key);
          }
        }
      });
      const held = await holdQueries(page, ['seasons:listOpenForOrganization']);
      await answerWithClientShell(page, tenant.path);
      if (width) {
        await page.setViewportSize({ width: touch ? width.touch : width.mouse, height: 900 });
      }
      await page.reload();
      await expect.poll(() => held.isHolding()).toBe(true);
      await expect(page.locator('#registration-open app-open-seasons-skeleton')).toBeVisible();
      if (touch && !width) await expectAccessible(page);
      const headingTop = () =>
        page
          .locator('#leagues-heading')
          .evaluate((heading) => heading.getBoundingClientRect().top + window.scrollY);
      const before = await headingTop();
      expect(before).toBeGreaterThan(0);

      held.release();
      await expect(page.locator('#registration-open > ul > li')).toHaveCount(2);
      expect(await headingTop()).toBe(before);
    });
  }

  test('browser: a screen reader hears the open seasons status in the held state and the intro once when they load', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'chromium-desktop',
      'the accessibility tree is the same on every screen',
    );
    const tenant = await openSeasonsTenant();
    await gotoHydrated(page, consoleGuard, tenant.path);
    await expect(page.locator('#registration-open > ul > li')).toHaveCount(2);
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('cvx-saved:seasons:listOpenForOrganization')) {
          localStorage.removeItem(key);
        }
      }
    });
    const held = await holdQueries(page, ['seasons:listOpenForOrganization']);
    await answerWithClientShell(page, tenant.path);
    await page.reload();
    await expect.poll(() => held.isHolding()).toBe(true);
    const section = page.locator('#registration-open');
    await expect(section.locator('app-open-seasons-skeleton')).toBeVisible();

    const intro =
      'Register a team, or register as a free agent and an organizer places you on one.';
    const loading = await section.ariaSnapshot();
    expect(loading).toContain('Loading the open seasons.');
    expect(loading).not.toContain(intro);

    held.release();
    await expect(section.locator('> ul > li')).toHaveCount(2);
    const loaded = await section.ariaSnapshot();
    expect(loaded.split(intro)).toHaveLength(2);
    expect(loaded).not.toContain('Loading the open seasons.');
  });
});

type SportChip = 'All sports' | 'Soccer' | 'Softball';

const HEADING_TOLERANCE_PX = 4;
const OPEN_SEASONS_QUERY = 'seasons:listOpenForOrganization';
const OPEN_SOCCER_SEASONS = 3;
const NO_OPEN_SOFTBALL_TEXT =
  'No softball season is open for registration right now. Each league below shows its next season once it is published.';

// Wraps the title at 1280px beside the Register button and fits on one line without it.
const LONG_ORGANIZATION_NAME = 'Lakeshore Sand League Club';
const BUTTON_WIDTH_TOLERANCE_PX = 1;

async function threeOpenSoccerSeasonsTenant(name = 'E2E Open Seasons'): Promise<Tenant> {
  const tenant = await seedTenant({
    // The default name stays short: with nothing seen yet the guess is two cards, so a longer name would still unwrap the title on a view with no open season.
    name,
    locations: [
      { name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' },
      { name: 'Beta Diamond', address: '2 Beta Road, Corpus Christi, TX 78412' },
    ],
    leagues: [
      { name: 'Open League', sport: 'soccer', locations: ['Alpha Field'] },
      { name: 'Diamond League', sport: 'softball', locations: ['Beta Diamond'] },
    ],
  });
  await seedSeasons(
    tenant,
    'open-league',
    [1, 2, 3].map((n) => ({
      name: `Season ${n}`,
      slug: `season-${n}`,
      startDate: dateFromToday(30 + n),
      endDate: dateFromToday(90 + n),
      registrationDeadline: dateFromToday(5 * n),
    })),
  );
  return tenant;
}

test.describe('organization page: the open-season skeleton follows the views already seen', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  const chipLink = (page: Page, chip: SportChip) =>
    page
      .getByRole('navigation', { name: 'Sports' })
      .getByRole('link', { name: new RegExp(`^${chip}`) });
  const headingTop = (page: Page) =>
    page
      .locator('#leagues-heading')
      .evaluate((heading) => heading.getBoundingClientRect().top + window.scrollY);
  const skeleton = (page: Page) => page.locator('#registration-open app-open-seasons-skeleton');
  const loadedCards = (page: Page) => page.locator('#registration-open > ul > li');
  const heroPlaceholder = (page: Page) =>
    page.locator('[data-hero-actions] > span[aria-hidden="true"]');
  const heroRegister = (page: Page) =>
    page.locator('[data-hero-actions] > a[href$="#registration-open"]');
  const titleLines = (page: Page) =>
    page
      .locator('main h1')
      .evaluate((h1) =>
        Math.round(h1.getBoundingClientRect().height / parseFloat(getComputedStyle(h1).lineHeight)),
      );
  const boxWidth = async (element: Locator) => (await element.boundingBox())?.width ?? 0;

  async function openChip(page: Page, chip: SportChip): Promise<void> {
    await chipLink(page, chip).click();
    await expect(chipLink(page, chip)).toHaveAttribute('aria-current', 'page');
  }

  async function expectLeaguesStaysAfter(
    page: Page,
    consoleGuard: ConsoleGuard,
    hops: readonly SportChip[],
    shown: {
      cards: number;
      noOpenText?: string;
      hero: 'no placeholder' | 'placeholder as wide as the button';
      longName?: boolean;
      /** Only where the actions sit beside the title. */
      titleWrapsBesideButton?: boolean;
    },
  ): Promise<void> {
    const tenant = await threeOpenSoccerSeasonsTenant(
      shown.longName ? LONG_ORGANIZATION_NAME : undefined,
    );
    const held = await holdQueries(page, [OPEN_SEASONS_QUERY], { holdFromStart: false });
    await gotoHydrated(page, consoleGuard, tenant.path);
    await expect(loadedCards(page)).toHaveCount(OPEN_SOCCER_SEASONS);
    if (shown.titleWrapsBesideButton) {
      expect(await titleLines(page), 'the title beside the Register button').toBe(2);
      await openChip(page, 'Softball');
      await expect(skeleton(page)).toHaveCount(0);
      await expect(heroRegister(page)).toHaveCount(0);
      expect(await titleLines(page), 'the title with no button').toBe(1);
      await openChip(page, 'All sports');
      await expect(loadedCards(page)).toHaveCount(OPEN_SOCCER_SEASONS);
    }
    for (const chip of hops.slice(0, -1)) {
      await openChip(page, chip);
      await expect(skeleton(page)).toHaveCount(0);
    }
    // A saved copy of the view would fill the section at once and leave nothing to hold.
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('cvx-saved:seasons:listOpenForOrganization')) {
          localStorage.removeItem(key);
        }
      }
    });
    held.holdNextAnswer();
    await openChip(page, hops[hops.length - 1]);
    await expect.poll(() => held.isHolding()).toBe(true);
    await expect(skeleton(page)).toBeVisible();
    await expect(skeleton(page).locator(':scope > div > div')).toHaveCount(shown.cards);
    if (shown.noOpenText !== undefined) {
      await expect(skeleton(page)).toHaveText(shown.noOpenText);
    }
    const placeholders = await heroPlaceholder(page).count();
    const placeholderWidth = placeholders === 1 ? await boxWidth(heroPlaceholder(page)) : 0;
    const before = await headingTop(page);
    expect(before).toBeGreaterThan(0);

    held.release();
    await expect(skeleton(page)).toHaveCount(0);
    expect(Math.abs((await headingTop(page)) - before)).toBeLessThanOrEqual(HEADING_TOLERANCE_PX);
    if (shown.hero === 'no placeholder') {
      expect(placeholders, 'placeholders in the hero while the answer is held').toBe(0);
    } else {
      expect(placeholders, 'placeholders in the hero while the answer is held').toBe(1);
      await expect(heroRegister(page)).toBeVisible();
      expect(Math.abs((await boxWidth(heroRegister(page))) - placeholderWidth)).toBeLessThanOrEqual(
        BUTTON_WIDTH_TOLERANCE_PX,
      );
    }
  }

  test('browser: from All sports to a sport with no open season, the skeleton is the no-open line and Leagues stays', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    test.skip(
      !['chromium-desktop', 'chromium-mobile'].includes(testInfo.project.name),
      'one Chromium project per pointer',
    );
    await expectLeaguesStaysAfter(page, consoleGuard, ['Softball'], {
      cards: 0,
      noOpenText: NO_OPEN_SOFTBALL_TEXT,
      hero: 'no placeholder',
    });
  });

  test('browser: with a long name, from All sports to a sport with no open season, the hero shows no placeholder and Leagues stays', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    test.skip(
      !['chromium-desktop', 'chromium-mobile'].includes(testInfo.project.name),
      'one Chromium project per pointer',
    );
    await expectLeaguesStaysAfter(page, consoleGuard, ['Softball'], {
      cards: 0,
      noOpenText: NO_OPEN_SOFTBALL_TEXT,
      hero: 'no placeholder',
      longName: true,
      titleWrapsBesideButton: isDesktop(testInfo),
    });
  });

  test('browser: at 1280px, from All sports to Softball and on to Soccer, the placeholder is as wide as the Register button', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    test.skip(!isDesktop(testInfo), 'the 360px case is the Soccer paths below');
    await expectLeaguesStaysAfter(page, consoleGuard, ['Softball', 'Soccer'], {
      cards: OPEN_SOCCER_SEASONS,
      hero: 'placeholder as wide as the button',
    });
  });

  const PATHS: { name: string; hops: SportChip[] }[] = [
    { name: 'from All sports to Soccer', hops: ['Soccer'] },
    { name: 'from All sports to Softball and on to Soccer', hops: ['Softball', 'Soccer'] },
    { name: 'from All sports to Soccer and back to All sports', hops: ['Soccer', 'All sports'] },
  ];
  for (const { name, hops } of PATHS) {
    test(`browser: ${name}, the skeleton has the 3 cards the open soccer seasons fill and Leagues stays`, async ({
      page,
      consoleGuard,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium-mobile', 'the case is measured at 360px touch');
      await expectLeaguesStaysAfter(page, consoleGuard, hops, {
        cards: OPEN_SOCCER_SEASONS,
        hero: 'placeholder as wide as the button',
      });
    });
  }
});

test.describe('organization page: a full season with registration open', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  const DATE = '[A-Z][a-z]{2} \\d{1,2}';

  test(
    'raw: the league row reads Full and the waitlist with its Register link, and the section lists every open card, soonest deadline first, the full ones marked Full',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const { tenant } = await seedFullSeasonTenant();
      const { html } = await fetchRawHtml(request, tenant.path);
      const rows = html.slice(html.indexOf('id="leagues"'));
      const row = plainText(
        rows.slice(rows.indexOf('id="league-1"'), rows.indexOf('id="league-2"')),
      );
      expect(row).toContain(
        'Soccer · Alpha Field Full Full Season · waitlist open Register for Full League, Full Season',
      );
      expect(rows).toMatch(
        new RegExp(
          `<a\\b[^>]*href="${tenant.path}/leagues/${FULL_LEAGUE_SLUG}/seasons/full-season#registration"[^>]*>Register<span class="sr-only">`,
        ),
      );

      const section = plainText(sectionOf(html));
      expect(section).toMatch(
        new RegExp(
          `Soccer Full ${FULL_LEAGUE} Full Season .* Waitlist open · closes ${DATE} Register for ${FULL_LEAGUE}, Full Season ` +
            `Softball Full ${PACKED_LEAGUE} Packed Season .* Waitlist open · closes ${DATE} Register for ${PACKED_LEAGUE}, Packed Season ` +
            `Soccer ${FULL_LEAGUE} Room Season .* Closes ${DATE} Register for ${FULL_LEAGUE}, Room Season$`,
        ),
      );
      expect(html).toMatch(
        new RegExp(`<a\\b[^>]*href="${tenant.path}#registration-open"[^>]*>Register for a season`),
      );
    },
  );

  test('browser: the row and the cards show Full, the row’s Register link opens the season page at its registration card, nothing scrolls sideways at 320px, and the page passes the axe helper', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    const { tenant } = await seedFullSeasonTenant();
    await gotoHydrated(page, consoleGuard, tenant.path);
    const row = page.locator('#league-1');
    await expect(row.locator('[data-slot="badge"]')).toHaveText('Full');
    await expect(row).toContainText('Full Season · waitlist open');
    const section = page.locator('#registration-open');
    await expect(section.locator(':scope > ul > li h3 + p')).toHaveText([
      'Full Season',
      'Packed Season',
      'Room Season',
    ]);
    const cards = section.locator(':scope > ul > li');
    await expect(cards.nth(0).locator('[data-slot="badge"]')).toHaveText(['Soccer', 'Full']);
    await expect(cards.nth(0)).toContainText('Waitlist open · closes');
    await expect(cards.nth(2).locator('[data-slot="badge"]')).toHaveText(['Soccer']);
    await expectBadges(page.locator('main [data-slot="badge"]'), PUBLIC_BADGE_HEIGHT);
    await expect(cards.nth(2)).not.toContainText('Waitlist open');
    await screenshot(page, testInfo, '530-organization-full-season');
    await expectAccessible(page);

    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 320, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
    if (viewport) await page.setViewportSize(viewport);

    await row.getByRole('link', { name: `Register for ${FULL_LEAGUE}, Full Season` }).click();
    await expect(page).toHaveURL(
      `${tenant.path}/leagues/${FULL_LEAGUE_SLUG}/seasons/full-season#registration`,
    );
    await expect(page.locator('#registration')).toContainText('This season is full');
  });

  test('browser: on a sport view whose only open season is full, the row reads Full, the section keeps its card, and Register for a season jumps to it', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    const { tenant } = await seedFullSeasonTenant();
    await gotoHydrated(page, consoleGuard, `${tenant.path}/sports/softball`);
    const row = page.locator('#league-1');
    await expect(row.locator('h3')).toHaveText(PACKED_LEAGUE);
    await expect(row.locator('[data-slot="badge"]')).toHaveText('Full');
    await expect(row).toContainText('Packed Season · waitlist open');
    await expect(
      row.getByRole('link', { name: `Register for ${PACKED_LEAGUE}, Packed Season` }),
    ).toHaveCount(1);
    const section = page.locator('#registration-open');
    await expect(section.locator(':scope > ul > li h3 + p')).toHaveText(['Packed Season']);
    await expect(section.locator('[data-slot="badge"]')).toHaveText(['Softball', 'Full']);
    await screenshot(page, testInfo, '530-sport-view-full-season');
    await expectAccessible(page);
    await page.getByRole('link', { name: 'Register for a season' }).click();
    await expect(page).toHaveURL(`${tenant.path}/sports/softball#registration-open`);
    await expect(section).toBeInViewport();
  });
});

const twoDigits = (n: number) => String(n).padStart(2, '0');

/** 26 leagues and 14 locations by default, as Confluence Sport & Social in `seed:demo`. */
function pagedTenant(leagueCount = 26, locationCount = 14): Promise<Tenant> {
  const locations = numberedLocations(locationCount);
  const sports = ['beachVolleyball', 'soccer', 'softball'] as const;
  return seedTenant({
    name: 'E2E Pages',
    locations,
    leagues: Array.from({ length: leagueCount }, (_, i) => ({
      name: `League ${twoDigits(i + 1)}`,
      sport: sports[i % sports.length],
      locations: [locations[i % locations.length].name],
    })),
  });
}

const decoded = (value: string) => value.replaceAll('&amp;', '&');

const textOfHtml = (html: string) =>
  decoded(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

function rowIdsOf(html: string, kind: 'league' | 'location' | 'tournament' | 'camp'): string[] {
  return [...html.matchAll(new RegExp(`\\sid="(${kind}-\\d+)"`, 'g'))].map(([, id]) => id);
}

function controlOf(html: string, label: string): string | undefined {
  return new RegExp(`<nav\\b[^>]*aria-label="${label}"[^>]*>([\\s\\S]*?)</nav>`).exec(html)?.[1];
}

interface ControlLink {
  text: string;
  href: string | undefined;
  current: boolean;
}

function linksOf(nav: string | undefined): ControlLink[] {
  return [...(nav ?? '').matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs, inner]) => {
    const href = /\bhref="([^"]*)"/.exec(attrs)?.[1];
    const url = href === undefined ? undefined : new URL(decoded(href), ORIGIN);
    return {
      text: textOfHtml(inner),
      href: url && `${url.pathname}${url.search}${url.hash}`,
      current: /\baria-current="page"/.test(attrs),
    };
  });
}

function disabledOf(nav: string | undefined): string[] {
  return (nav ?? '')
    .split('aria-disabled="true"')
    .slice(1)
    .map((part) => textOfHtml(part.slice(part.indexOf('>') + 1).split('</li>')[0]));
}

const rangeOf = (nav: string | undefined) =>
  textOfHtml(/<p\b[^>]*>([\s\S]*?)<\/p>/.exec(nav ?? '')?.[1] ?? '');

const rowIds = (kind: 'league' | 'location' | 'tournament' | 'camp', from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `${kind}-${from + i}`);

const rowNames = (noun: string, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `${noun} ${twoDigits(from + i)}`);

test.describe('organization page: numbered pages, raw server HTML', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  test(
    '?leagues=3: leagues 11 to 15, locations 1 to 5, the range, page 3 current, its links, and its canonical',
    RAW_HTTP,
    async ({ request }) => {
      const tenant = await pagedTenant();
      const { status, headers, html } = await fetchRawHtml(request, `${tenant.path}?leagues=3`);
      expect(status).toBe(200);
      expect(headers['cache-control']?.replace(/\s+/g, '')).toBe(
        PUBLIC_PAGE_CACHE.replace(/\s+/g, ''),
      );
      expect(headers['location']).toBeUndefined();
      expect(rowIdsOf(html, 'league')).toEqual(rowIds('league', 11, 15));
      expect(rowIdsOf(html, 'location')).toEqual(rowIds('location', 1, 5));

      const leagues = controlOf(html, 'Leagues pages');
      expect(rangeOf(leagues)).toBe('11–15 of 26 leagues');
      const links = linksOf(leagues);
      expect(links.filter((link) => link.current).map((link) => link.text)).toEqual(['Page 3']);
      const hrefOf = (name: string) => links.find((link) => link.text === name)?.href;
      expect(hrefOf('Previous page')).toBe(`${tenant.path}?leagues=2#leagues`);
      expect(hrefOf('Next page')).toBe(`${tenant.path}?leagues=4#leagues`);
      expect(hrefOf('Page 1')).toBe(`${tenant.path}#leagues`);

      const canonical = `${ORIGIN}${tenant.path}?leagues=3`;
      expect(canonicalHrefs(html).map(decoded)).toEqual([canonical]);
      expect(decoded(metaContent(html, 'og:url') ?? '')).toBe(canonical);
    },
  );

  test(
    '?leagues=6&locations=3: the last page of each list, Next not a link, and locations links that keep leagues=6',
    RAW_HTTP,
    async ({ request }) => {
      const tenant = await pagedTenant();
      const { status, html } = await fetchRawHtml(request, `${tenant.path}?leagues=6&locations=3`);
      expect(status).toBe(200);
      expect(rowIdsOf(html, 'league')).toEqual(['league-26']);
      expect(rowIdsOf(html, 'location')).toEqual(rowIds('location', 11, 14));
      for (const label of ['Leagues pages', 'Locations pages']) {
        const nav = controlOf(html, label);
        expect(disabledOf(nav), label).toEqual(['Next page']);
        expect(
          linksOf(nav).map((link) => link.text),
          label,
        ).not.toContain('Next page');
      }
      const locations = linksOf(controlOf(html, 'Locations pages'));
      expect(locations.find((link) => link.text === 'Previous page')?.href).toBe(
        `${tenant.path}?leagues=6&locations=2#locations`,
      );
      for (const link of locations) expect(link.href, link.text).toContain('leagues=6');

      const reordered = await fetchRawHtml(
        request,
        `${tenant.path}?locations=3&leagues=6&utm_source=x`,
      );
      expect(canonicalHrefs(reordered.html).map(decoded)).toEqual([
        `${ORIGIN}${tenant.path}?leagues=6&locations=3`,
      ]);
      expect(reordered.html).not.toContain('utm_source');
    },
  );

  test(
    'no control for 5 leagues and 5 locations; 2 pages each for 6',
    RAW_HTTP,
    async ({ request }) => {
      const five = await pagedTenant(5, 5);
      const { html: fiveHtml } = await fetchRawHtml(request, five.path);
      expect(rowIdsOf(fiveHtml, 'league')).toHaveLength(5);
      expect(rowIdsOf(fiveHtml, 'location')).toHaveLength(5);
      expect(controlOf(fiveHtml, 'Leagues pages')).toBeUndefined();
      expect(controlOf(fiveHtml, 'Locations pages')).toBeUndefined();

      const six = await pagedTenant(6, 6);
      const { html: sixHtml } = await fetchRawHtml(request, six.path);
      for (const label of ['Leagues pages', 'Locations pages']) {
        const pages = linksOf(controlOf(sixHtml, label))
          .map((link) => link.text)
          .filter((text) => text.startsWith('Page '));
        expect(pages, label).toEqual(['Page 1', 'Page 2']);
      }
    },
  );
});

test.describe('organization page: numbered pages in the browser', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  test('Next by keyboard changes one list, keeps the other, and focuses its heading; Back restores page 1', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    test.skip(!isDesktop(testInfo), 'browser flows run in chromium-desktop only');
    const tenant = await pagedTenant();
    await gotoHydrated(page, consoleGuard, tenant.path);
    await page.evaluate(() => {
      (window as Window & { e2eNoReload?: boolean }).e2eNoReload = true;
    });
    const hero = page.getByRole('main').getByText('· 26 leagues at 14 locations');
    await expect(hero).toBeVisible();
    const leagues = page.locator('#leagues li[id] h3');
    const locations = page.locator('#locations li[id] h3');
    const next = (label: string) =>
      page.getByRole('navigation', { name: label }).getByRole('link', { name: 'Next page' });

    await next('Leagues pages').focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${baseURL}${tenant.path}?leagues=2#leagues`);
    await expect(leagues).toHaveText(rowNames('League', 6, 10));
    await expect(page.locator('#leagues-heading')).toBeFocused();
    await expect(locations).toHaveText(rowNames('Location', 1, 5));
    await expect(hero).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(`${baseURL}${tenant.path}`);
    await expect(leagues).toHaveText(rowNames('League', 1, 5));

    await page.goForward();
    await expect(page).toHaveURL(`${baseURL}${tenant.path}?leagues=2#leagues`);
    await expect(leagues).toHaveText(rowNames('League', 6, 10));
    await next('Locations pages').focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${baseURL}${tenant.path}?leagues=2&locations=2#locations`);
    await expect(locations).toHaveText(rowNames('Location', 6, 10));
    await expect(leagues).toHaveText(rowNames('League', 6, 10));
    await expect(page.locator('#locations-heading')).toBeFocused();
    expect(
      await page.evaluate(() => (window as Window & { e2eNoReload?: boolean }).e2eNoReload),
    ).toBe(true);
  });

  test('a league added into page 1 shifts page 2 in place, and pages 1 to 6 then show all 27 leagues once', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    test.skip(!isDesktop(testInfo), 'browser flows run in chromium-desktop only');
    const tenant = await pagedTenant();
    await gotoHydrated(page, consoleGuard, `${tenant.path}?leagues=2`);
    const leagues = page.locator('#leagues li[id] h3');
    await expect(leagues).toHaveText(rowNames('League', 6, 10));
    await page.evaluate(() => {
      const watch = window as Window & { e2eNoReload?: boolean; e2eFocused?: Element | null };
      watch.e2eNoReload = true;
      watch.e2eFocused = document.activeElement;
    });

    await convexRun('testing:addLeague', {
      organizationSlug: tenant.slug,
      name: 'Aardvark League',
      sport: 'soccer',
      locations: ['Location 01'],
    });

    await expect(leagues).toHaveText(rowNames('League', 5, 9));
    await expect(
      page.getByRole('navigation', { name: 'Leagues pages' }).getByText('6–10 of 27'),
    ).toBeVisible();
    await expect(page.getByRole('main').getByText('· 27 leagues at 14 locations')).toBeVisible();
    expect(
      await page.evaluate(() => {
        const watch = window as Window & { e2eNoReload?: boolean; e2eFocused?: Element | null };
        return watch.e2eNoReload === true && watch.e2eFocused === document.activeElement;
      }),
    ).toBe(true);

    const seen: string[] = [];
    for (let n = 1; n <= 6; n++) {
      await page.goto(`${tenant.path}?leagues=${n}`);
      seen.push(...(await leagues.allTextContents()).map((name) => name.trim()));
    }
    expect(seen).toHaveLength(27);
    expect(new Set(seen).size).toBe(27);
    expect(seen).toContain('Aardvark League');
  });

  test('nothing scrolls sideways at 320px on ?leagues=3&locations=2', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    test.skip(isDesktop(testInfo), 'the phone layout runs in chromium-mobile');
    const tenant = await pagedTenant();
    await gotoHydrated(page, consoleGuard, `${tenant.path}?leagues=3&locations=2`);
    await page.setViewportSize({ width: 320, height: 800 });
    await expect(page.getByRole('navigation', { name: 'Leagues pages' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
  });

  for (const [label, query] of [
    ['page 1', ''],
    ['a middle page', '?leagues=3&locations=2'],
    ['the last pages', '?leagues=6&locations=3'],
  ]) {
    test(`passes the axe helper on ${label} of both lists`, async ({ page, consoleGuard }) => {
      const tenant = await pagedTenant();
      await page.goto(`${tenant.path}${query}`);
      await expect(page.getByRole('navigation', { name: 'Leagues pages' })).toBeVisible();
      await hydrated(consoleGuard);
      await expectAccessible(page);
    });
  }
});

const LIST_OF_CONTROL = {
  'Leagues pages': { query: 'organizations:listPublicLeagues', section: 'leagues' },
  'Locations pages': { query: 'organizations:listPublicLocations', section: 'locations' },
} as const;

test.describe('organization page offline', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  for (const label of ['Leagues pages', 'Locations pages'] as const) {
    test(`Next in ${label} pressed by keyboard to a page never viewed moves focus to the not-saved view h1`, async ({
      page,
      context,
      consoleGuard,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== 'chromium-mobile',
        'the offline flows run in chromium-mobile',
      );
      const tenant = await pagedTenant();
      await page.goto(tenant.path);
      const control = page.getByRole('navigation', { name: label });
      await expect(control).toBeVisible();
      await hydrated(consoleGuard);

      await context.setOffline(true);
      await expect(page.locator('header + [role="status"] [data-offline-note]')).toBeVisible();
      await control.getByRole('link', { name: 'Next page' }).focus();
      await page.keyboard.press('Enter');
      const notSaved = page.locator('app-not-saved-view');
      await expect(notSaved).toBeVisible({ timeout: 3_000 });
      await expect(notSaved.getByRole('heading', { level: 1 })).toBeFocused();
      await context.setOffline(false);
    });
  }
});

test.describe('organization page: a page change that never answers', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  const unavailable = (page: Page) =>
    page.getByRole('heading', { level: 1, name: 'This page is temporarily unavailable' });

  // The wait's timer starts in the render that marks the list busy, which can come after the held answer.
  const busyList = (page: Page, label: keyof typeof LIST_OF_CONTROL) =>
    page.locator(`#${LIST_OF_CONTROL[label].section} ul[aria-busy="true"]`);

  async function holdNextPage(page: Page, label: keyof typeof LIST_OF_CONTROL) {
    const tenant = await pagedTenant();
    const held = await holdQueries(page, [LIST_OF_CONTROL[label].query], {
      watchFromStart: false,
    });
    await page.clock.install();
    await page.goto(tenant.path);
    await expect(page.getByRole('navigation', { name: label })).toBeVisible();
    return held;
  }

  for (const label of ['Leagues pages', 'Locations pages'] as const) {
    test(`Next in ${label} pressed by keyboard moves focus to the server-error view h1 after the wait, then to main when the page arrives`, async ({
      page,
      consoleGuard,
    }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'browser flows run in chromium-desktop only');
      const held = await holdNextPage(page, label);
      await hydrated(consoleGuard);
      held.watchNewSubscriptions();
      await page
        .getByRole('navigation', { name: label })
        .getByRole('link', { name: 'Next page' })
        .focus();
      await page.keyboard.press('Enter');
      await expect.poll(() => held.isHolding()).toBe(true);
      await expect(busyList(page, label)).toBeVisible();

      await page.clock.fastForward(PAGE_LOAD_WAIT_MS);
      await expect(unavailable(page)).toBeFocused();
      await expect(page.locator('main app-page-load-status [role="status"]')).toHaveText(
        'This page is temporarily unavailable.',
      );
      if (label === 'Leagues pages') {
        await screenshot(page, testInfo, '422-server-error-heading-focused');
        await expectAccessible(page);
        await unavailable(page).focus();
      }

      held.release();
      const { section } = LIST_OF_CONTROL[label];
      await expect(page.locator(`#${section} li[id]`).first()).toHaveId(
        `${section.slice(0, -1)}-6`,
      );
      await expect(unavailable(page)).toHaveCount(0);
      await expect(page.locator('main[id="main"]')).toBeFocused();
    });
  }

  test('a mouse click on Next moves focus to the server-error view h1 after the wait', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    test.skip(!isDesktop(testInfo), 'browser flows run in chromium-desktop only');
    const held = await holdNextPage(page, 'Leagues pages');
    await hydrated(consoleGuard);
    held.watchNewSubscriptions();
    await page
      .getByRole('navigation', { name: 'Leagues pages' })
      .getByRole('link', { name: 'Next page' })
      .click();
    await expect.poll(() => held.isHolding()).toBe(true);
    await expect(busyList(page, 'Leagues pages')).toBeVisible();

    await page.clock.fastForward(PAGE_LOAD_WAIT_MS);
    await expect(unavailable(page)).toBeFocused();
    held.release();
  });
});

const SAND_COURTS = {
  name: 'North Beach Sand Courts',
  address: '3500 Sandcourt Ln, Corpus Christi, TX 78402',
};
const COED_2S = { gender: 'coed', playersPerSide: 2, level: 'open', ageGroup: 'adult' } as const;
const WOMENS_2S = {
  gender: 'womens',
  playersPerSide: 2,
  level: 'open',
  ageGroup: 'adult',
} as const;
const MENS_4S = { gender: 'mens', playersPerSide: 4, level: 'a', ageGroup: 'over30' } as const;

function sandTournament(
  name: string,
  endsInDays: number,
  extra: Partial<TournamentSeed> = {},
): TournamentSeed {
  return {
    name,
    slug: name.toLowerCase().replace(/ /g, '-'),
    locations: [SAND_COURTS.name],
    division: COED_2S,
    startDate: dateFromToday(endsInDays - 1),
    endDate: dateFromToday(endsInDays),
    registrationDeadline: dateFromToday(endsInDays - 8),
    ...extra,
  };
}

const GULF_COAST_BEACH_OPEN = sandTournament('Gulf Coast Beach Open', 31);

function tournamentTenant(
  tournaments: TournamentSeed[],
  name = 'E2E Tournaments',
): Promise<Tenant> {
  return seedTenant({
    name,
    locations: [
      SAND_COURTS,
      { name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' },
    ],
    leagues: [
      { name: 'Open League', sport: 'soccer', locations: ['Alpha Field'] },
      {
        name: 'Women Sand 2s',
        sport: 'beachVolleyball',
        locations: [SAND_COURTS.name],
        division: WOMENS_2S,
      },
    ],
    tournaments,
  });
}

const sectionWithId = (html: string, id: string): string => {
  const at = html.indexOf(`id="${id}"`);
  return at === -1
    ? ''
    : html.slice(html.lastIndexOf('<section', at), html.indexOf('</section>', at));
};

const titlesIn = (section: string): string[] =>
  [...section.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/g)].map(([, inner]) => plainText(inner));

test.describe('organization page: Tournaments, raw server HTML', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  test(
    'a published tournament with registration open is in Tournaments with its badge and a Register link, and in Registration open ordered by deadline with the seasons',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const tenant = await tournamentTenant([GULF_COAST_BEACH_OPEN]);
      await seedSeasons(tenant, 'open-league', [
        {
          name: 'Soon Season',
          slug: 'soon-season',
          startDate: dateFromToday(20),
          endDate: dateFromToday(80),
          registrationDeadline: dateFromToday(10),
        },
        {
          name: 'Far Season',
          slug: 'far-season',
          startDate: dateFromToday(60),
          endDate: dateFromToday(120),
          registrationDeadline: dateFromToday(40),
        },
      ]);
      const { status, html } = await fetchRawHtml(request, tenant.path);
      expect(status).toBe(200);

      const tournaments = sectionWithId(html, 'tournaments');
      expect(plainText(tournaments)).toMatch(
        /^Tournaments Gulf Coast Beach Open Coed · 2v2 · Open Beach volleyball · North Beach Sand Courts Registration open [A-Z][a-z]{2} \d{1,2}(?:, \d{4})? – [A-Z][a-z]{2} \d{1,2}, \d{4} · closes [A-Z][a-z]{2} \d{1,2} Register for Gulf Coast Beach Open$/,
      );
      const path = `${tenant.path}/tournaments/gulf-coast-beach-open`;
      expect(tournaments).toMatch(
        new RegExp(`<a\\b[^>]*href="${path}"[^>]*>Gulf Coast Beach Open`),
      );
      expect(tournaments).toMatch(
        new RegExp(
          `<a\\b[^>]*href="${path}#registration"[^>]*>Register<span class="sr-only"> for Gulf Coast Beach Open`,
        ),
      );
      expect(html.indexOf('id="leagues"')).toBeLessThan(html.indexOf('id="tournaments"'));
      expect(html.indexOf('id="tournaments"')).toBeLessThan(html.indexOf('id="locations"'));

      const open = sectionOf(html);
      expect(titlesIn(open)).toEqual(['Open League', 'Gulf Coast Beach Open', 'Open League']);
      expect(
        [...open.matchAll(/<h3\b[\s\S]*?<\/h3>\s*<p\b[^>]*>([\s\S]*?)<\/p>/g)].map(([, p]) =>
          plainText(p),
        ),
      ).toEqual(['Soon Season', 'Tournament', 'Far Season']);
      expect(plainText(open)).toContain(
        'Registration open Register a team for a season or a tournament.',
      );
      expect(plainText(open)).toContain('Coed · 2v2 · Open, teams of at least 2');
      expect(open).toMatch(
        new RegExp(
          `<a\\b[^>]*href="${path}#registration"[^>]*>Register<span class="sr-only"> for Gulf Coast Beach Open`,
        ),
      );
    },
  );

  test(
    'tournaments whose registration is closed say so with no Register link, and a draft or ended tournament is in neither list',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const tenant = await tournamentTenant([
        sandTournament('Closed Cup', 20, {
          registrationDeadline: dateFromToday(-3),
          startDate: dateFromToday(2),
        }),
        sandTournament('Draft Cup', 25, { status: 'draft' }),
        sandTournament('Ended Cup', -2),
        sandTournament('Open Cup', 30),
      ]);
      const { html } = await fetchRawHtml(request, tenant.path);
      const tournaments = sectionWithId(html, 'tournaments');
      expect(titlesIn(tournaments)).toEqual(['Closed Cup', 'Open Cup']);
      const closed = tournaments.slice(0, tournaments.indexOf('id="tournament-2"'));
      expect(plainText(closed)).toContain('Registration closed');
      expect(closed).not.toContain('#registration"');
      expect(titlesIn(sectionOf(html))).toEqual(['Open Cup']);
      expect(html).not.toContain('Draft Cup');
      expect(html).not.toContain('Ended Cup');
    },
  );

  test(
    '7 upcoming tournaments: page 1 holds 5, page 2 the last 2 with its range, links, and canonical, and a page past the last shows page 1',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const tenant = await tournamentTenant([
        ...Array.from({ length: 7 }, (_, i) => sandTournament(`Open ${i + 1}`, 20 + i)),
        sandTournament('Draft Cup', 22, { status: 'draft' }),
        sandTournament('Ended Cup', -2),
      ]);
      const first = await fetchRawHtml(request, tenant.path);
      expect(rowIdsOf(first.html, 'tournament')).toEqual(rowIds('tournament', 1, 5));
      expect(titlesIn(sectionWithId(first.html, 'tournaments'))).toEqual([
        'Open 1',
        'Open 2',
        'Open 3',
        'Open 4',
        'Open 5',
      ]);
      const firstControl = controlOf(first.html, 'Tournaments pages');
      expect(rangeOf(firstControl)).toBe('1–5 of 7 tournaments');
      expect(linksOf(firstControl).find((link) => link.text === 'Next page')?.href).toBe(
        `${tenant.path}?tournamentsPage=2#tournaments`,
      );

      const second = await fetchRawHtml(request, `${tenant.path}?tournamentsPage=2`);
      expect(second.status).toBe(200);
      expect(rowIdsOf(second.html, 'tournament')).toEqual(['tournament-6', 'tournament-7']);
      expect(titlesIn(sectionWithId(second.html, 'tournaments'))).toEqual(['Open 6', 'Open 7']);
      const control = controlOf(second.html, 'Tournaments pages');
      expect(rangeOf(control)).toBe('6–7 of 7 tournaments');
      const links = linksOf(control);
      expect(links.filter((link) => link.current).map((link) => link.text)).toEqual(['Page 2']);
      expect(links.find((link) => link.text === 'Previous page')?.href).toBe(
        `${tenant.path}#tournaments`,
      );
      expect(disabledOf(control)).toEqual(['Next page']);
      expect(canonicalHrefs(second.html).map(decoded)).toEqual([
        `${ORIGIN}${tenant.path}?tournamentsPage=2`,
      ]);
      expect(second.html).not.toContain('Draft Cup');
      expect(second.html).not.toContain('Ended Cup');

      for (const query of ['3', '0', 'abc']) {
        const past = await fetchRawHtml(request, `${tenant.path}?tournamentsPage=${query}`);
        expect(rowIdsOf(past.html, 'tournament'), query).toEqual(rowIds('tournament', 1, 5));
        expect(canonicalHrefs(past.html).map(decoded), query).toEqual([`${ORIGIN}${tenant.path}`]);
      }
    },
  );

  test(
    'a division filter hides the tournaments it does not match from Tournaments and from Registration open',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const tenant = await tournamentTenant([
        sandTournament('Coed Open', 30),
        sandTournament('Women Open', 31, { division: WOMENS_2S }),
        sandTournament('Men Fours', 32, { division: MENS_4S }),
      ]);
      const all = await fetchRawHtml(request, tenant.path);
      expect(titlesIn(sectionWithId(all.html, 'tournaments'))).toEqual([
        'Coed Open',
        'Women Open',
        'Men Fours',
      ]);

      const womens = await fetchRawHtml(request, `${tenant.path}?gender=womens`);
      expect(titlesIn(sectionWithId(womens.html, 'tournaments'))).toEqual(['Women Open']);
      expect(titlesIn(sectionOf(womens.html))).toEqual(['Women Open']);
      expect(womens.html).not.toContain('Coed Open');
      expect(womens.html).not.toContain('Men Fours');

      const sport = await fetchRawHtml(
        request,
        `${tenant.path}/sports/beach-volleyball?format=2v2&gender=coed&gender=womens`,
      );
      expect(titlesIn(sectionWithId(sport.html, 'tournaments'))).toEqual([
        'Coed Open',
        'Women Open',
      ]);
    },
  );

  test(
    'an organization with no league lists its open tournament under Registration open, with the hero button',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const tenant = await seedTenant({
        name: 'E2E Tournaments Only',
        locations: [SAND_COURTS],
        tournaments: [GULF_COAST_BEACH_OPEN],
      });
      const { html } = await fetchRawHtml(request, tenant.path);
      expect(titlesIn(sectionOf(html))).toEqual(['Gulf Coast Beach Open']);
      expect(plainText(sectionOf(html))).toContain('Register a team for a tournament.');
      expect(html).toMatch(
        new RegExp(
          `<a\\b[^>]*href="${tenant.path}#registration-open"[^>]*>Register for a tournament`,
        ),
      );
      expect(titlesIn(sectionWithId(html, 'tournaments'))).toEqual(['Gulf Coast Beach Open']);
    },
  );

  test(
    'an organization with no upcoming tournament has no Tournaments section',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const tenant = await tournamentTenant([
        sandTournament('Draft Cup', 25, { status: 'draft' }),
        sandTournament('Ended Cup', -2),
      ]);
      const { html } = await fetchRawHtml(request, tenant.path);
      expect(html).not.toContain('id="tournaments"');
      expect(html).not.toContain('tournamentsPage');
      expect(html).toContain('id="leagues"');
      expect(titlesIn(sectionOf(html))).toEqual([]);

      const none = await smallTenant();
      expect((await fetchRawHtml(request, none.path)).html).not.toContain('id="tournaments"');
    },
  );
});

test.describe('organization page: Tournaments in the browser', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  test('Register opens the tournament page at its registration card, and Next by keyboard moves to page 2 and focuses the heading', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    test.skip(!isDesktop(testInfo), 'browser flows run in chromium-desktop only');
    const tenant = await tournamentTenant([
      GULF_COAST_BEACH_OPEN,
      ...Array.from({ length: 6 }, (_, i) => sandTournament(`Open ${i + 1}`, 40 + i)),
    ]);
    await gotoHydrated(page, consoleGuard, tenant.path);
    const section = page.locator('#tournaments');
    await expect(section.getByRole('heading', { level: 2, name: 'Tournaments' })).toBeVisible();
    await expect(section.locator(':scope > ul > li h3')).toHaveText([
      'Gulf Coast Beach Open',
      'Open 1',
      'Open 2',
      'Open 3',
      'Open 4',
    ]);

    await section
      .getByRole('navigation', { name: 'Tournaments pages' })
      .getByRole('link', { name: 'Next page' })
      .focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${tenant.path}?tournamentsPage=2#tournaments`);
    await expect(section.locator(':scope > ul > li h3')).toHaveText(['Open 5', 'Open 6']);
    await expect(section.getByRole('heading', { level: 2, name: 'Tournaments' })).toBeFocused();

    await page.goBack();
    await expect(section.locator(':scope > ul > li h3').first()).toHaveText(
      'Gulf Coast Beach Open',
    );
    await section.getByRole('link', { name: 'Register for Gulf Coast Beach Open' }).click();
    await expect(page).toHaveURL(`${tenant.path}/tournaments/gulf-coast-beach-open#registration`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Gulf Coast Beach Open' }),
    ).toBeVisible();
  });

  const STATES = [
    ['upcoming tournaments on page 1', '', 7],
    ['the last page of the tournaments', '?tournamentsPage=2', 7],
    ['a division filter', '?gender=womens', 7],
    ['one tournament and no page control', '', 1],
    ['no upcoming tournament', '', 0],
  ] as const;

  for (const [label, query, count] of STATES) {
    test(`${label}: passes the axe helper at 360px and 1280px, and nothing scrolls sideways at 320px`, async ({
      page,
      consoleGuard,
    }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'the widths are set by the test');
      const tenant = await tournamentTenant(
        Array.from({ length: count }, (_, i) =>
          sandTournament(`Tournament ${i + 1} with a long name that wraps on a phone`, 20 + i, {
            division: i === 1 ? WOMENS_2S : COED_2S,
          }),
        ),
      );
      await gotoHydrated(page, consoleGuard, `${tenant.path}${query}`);
      if (count > 0) await expect(page.locator('#tournaments')).toBeVisible();
      for (const width of [360, 1280]) {
        await page.setViewportSize({ width, height: width === 360 ? 800 : 720 });
        await expectAccessible(page);
        await screenshot(page, testInfo, `337-tournaments-${count}-${width}`);
      }
      await page.setViewportSize({ width: 320, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      );
    });
  }
});

interface CampWeek {
  name?: string;
  startsInDays: number;
  endsInDays?: number;
  deadlineInDays?: number;
}

function sandCamp(
  name: string,
  weeks: CampWeek[],
  extra: Partial<CampPageSeed> = {},
): CampPageSeed {
  return {
    name,
    slug: name.toLowerCase().replace(/ /g, '-'),
    locations: [SAND_COURTS.name],
    minimumAge: 9,
    maximumAge: 14,
    sessions: weeks.map((week, i) => ({
      name: week.name ?? `Week ${i + 1}`,
      startDate: dateFromToday(week.startsInDays),
      endDate: dateFromToday(week.endsInDays ?? week.startsInDays + 4),
      places: 20,
      registrationDeadline: dateFromToday(week.deadlineInDays ?? week.startsInDays - 3),
    })),
    ...extra,
  };
}

const JUNIOR_CAMP = sandCamp('Junior Beach Volleyball Camp', [
  { startsInDays: 14 },
  { startsInDays: 21 },
]);

function monthDay(daysFromToday: number): string {
  const date = new Date(`${dateFromToday(daysFromToday)}T00:00:00Z`);
  const month = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(date);
  return `${month} ${date.getUTCDate()}`;
}

/** Matches the whole day, so `Dec 1` does not match inside `Dec 16`. */
function monthDayPattern(daysFromToday: number): RegExp {
  return new RegExp(`${monthDay(daysFromToday)}(?!\\d)`);
}

/** The start carries its year when the range crosses a year, as in `Dec 30, 2026 – Jan 3, 2027`. */
function monthDayRangePattern(startDays: number, endDays: number): RegExp {
  return new RegExp(`${monthDay(startDays)}(?:, \\d{4})? – ${monthDay(endDays)}(?!\\d)`);
}

function campTenant(camps: CampPageSeed[], name = 'E2E Camps'): Promise<Tenant> {
  return seedTenantWithCamps(
    {
      name,
      locations: [
        SAND_COURTS,
        { name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' },
      ],
      leagues: [{ name: 'Open League', sport: 'soccer', locations: ['Alpha Field'] }],
    },
    camps,
  );
}

test.describe('organization page: Camps, raw server HTML', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  test(
    'a published camp is in Camps with its ages, next session, and Register link, and its open sessions are in Registration open ordered by deadline with the seasons',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const tenant = await campTenant([JUNIOR_CAMP]);
      await seedSeasons(tenant, 'open-league', [
        {
          name: 'Soon Season',
          slug: 'soon-season',
          startDate: dateFromToday(20),
          endDate: dateFromToday(80),
          registrationDeadline: dateFromToday(15),
        },
      ]);
      const { status, html } = await fetchRawHtml(request, tenant.path);
      expect(status).toBe(200);

      const camps = sectionWithId(html, 'camps');
      expect(plainText(camps)).toMatch(
        /^Camps Junior Beach Volleyball Camp Ages 9 to 14 Beach volleyball · North Beach Sand Courts Registration open [A-Z][a-z]{2} \d{1,2}(?:, \d{4})? – [A-Z][a-z]{2} \d{1,2}, \d{4} · closes [A-Z][a-z]{2} \d{1,2} Register for Junior Beach Volleyball Camp$/,
      );
      const path = `${tenant.path}/camps/junior-beach-volleyball-camp`;
      expect(camps).toMatch(
        new RegExp(`<a\\b[^>]*href="${path}"[^>]*>Junior Beach Volleyball Camp`),
      );
      expect(camps).toMatch(
        new RegExp(`<a\\b[^>]*href="${path}#sessions"[^>]*>Register<span class="sr-only"> for `),
      );
      expect(html.indexOf('id="leagues"')).toBeLessThan(html.indexOf('id="camps"'));
      expect(html.indexOf('id="camps"')).toBeLessThan(html.indexOf('id="locations"'));

      const open = sectionOf(html);
      expect(titlesIn(open)).toEqual([
        'Junior Beach Volleyball Camp',
        'Open League',
        'Junior Beach Volleyball Camp',
      ]);
      expect(
        [...open.matchAll(/<h3\b[\s\S]*?<\/h3>\s*<p\b[^>]*>([\s\S]*?)<\/p>/g)].map(([, p]) =>
          plainText(p),
        ),
      ).toEqual(['Week 1', 'Soon Season', 'Week 2']);
      expect(plainText(open)).toContain(
        'Registration open Register a team for a season, or yourself or a child for a camp session.',
      );
      expect(plainText(open)).toContain('Ages 9 to 14, 20 places left');
      expect(open).toMatch(
        new RegExp(
          `<a\\b[^>]*href="${path}#sessions"[^>]*>Register<span class="sr-only"> for Junior Beach Volleyball Camp, Week 1`,
        ),
      );
    },
  );

  test(
    'a draft camp and a camp whose sessions have all ended are listed nowhere, and a camp past its first week shows the next open session',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const tenant = await campTenant([
        sandCamp('Draft Camp', [{ startsInDays: 20 }], { status: 'draft' }),
        sandCamp('Ended Camp', [{ startsInDays: -9, endsInDays: -5 }]),
        sandCamp('Midway Camp', [
          { name: 'Week 1', startsInDays: -3, endsInDays: 1 },
          { name: 'Week 2', startsInDays: 8 },
        ]),
      ]);
      const { html } = await fetchRawHtml(request, tenant.path);
      const camps = sectionWithId(html, 'camps');
      expect(titlesIn(camps)).toEqual(['Midway Camp']);
      expect(plainText(camps)).toContain('Registration open');
      expect(plainText(camps)).not.toContain('In progress');
      expect(html).not.toContain('Draft Camp');
      expect(html).not.toContain('Ended Camp');
      expect(titlesIn(sectionOf(html))).toEqual(['Midway Camp']);
    },
  );

  test(
    'a camp whose next session is closed shows the earliest session still open, with its dates and Register link, and one with none open keeps the next session’s status',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const tenant = await campTenant([
        sandCamp('Later Week Camp', [
          { name: 'Week 1', startsInDays: 3, endsInDays: 7, deadlineInDays: -2 },
          { name: 'Week 2', startsInDays: 20 },
        ]),
        sandCamp('Closed Camp', [
          { name: 'Week 1', startsInDays: 3, endsInDays: 7, deadlineInDays: -2 },
          { name: 'Week 2', startsInDays: 20, endsInDays: 24, deadlineInDays: -1 },
        ]),
      ]);
      const { html } = await fetchRawHtml(request, tenant.path);
      const rows = sectionWithId(html, 'camps').split('<li').slice(1);
      const later = plainText(rows.find((row) => row.includes('Later Week Camp')) ?? '');
      expect(later).toContain('Registration open');
      expect(later).toMatch(monthDayPattern(20));
      expect(later).toContain('Register for Later Week Camp');
      const closed = plainText(rows.find((row) => row.includes('Closed Camp')) ?? '');
      expect(closed).toContain('Registration closed');
      expect(closed).not.toContain('Register for Closed Camp');
    },
  );

  test(
    'a camp whose next session is full shows the later open session with its Register link, not Full',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const camp = sandCamp('Crowded Week Camp', [
        { name: 'Week 1', startsInDays: 5 },
        { name: 'Week 2', startsInDays: 20 },
      ]);
      camp.sessions[0] = { ...camp.sessions[0], places: 5, registeredCount: 5 };
      const tenant = await campTenant([camp]);
      const { html } = await fetchRawHtml(request, tenant.path);
      const row = plainText(sectionWithId(html, 'camps'));
      expect(row).toContain('Registration open');
      expect(row).toMatch(monthDayPattern(20));
      expect(row).not.toMatch(monthDayPattern(5));
      expect(row).not.toContain('Full');
      expect(row).toContain('Register for Crowded Week Camp');
    },
  );

  test(
    'a camp whose only session has a place free but someone waiting reads Full and waitlist open with its Register link, and one with a later open session shows that session',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const waiting = sandCamp('Waiting Week Camp', [{ name: 'Week 1', startsInDays: 5 }]);
      const later = sandCamp('Later After Waiting Camp', [
        { name: 'Week 1', startsInDays: 5 },
        { name: 'Week 2', startsInDays: 20 },
      ]);
      const tenant = await campTenant([waiting, later]);
      const guardian = await seedUser(newUser('Guardian'));
      const maya = { kind: 'minor', minorName: 'Maya R.' } as const;
      await seedCampWaitlistEntry(tenant, waiting.slug, 'Week 1', guardian, maya);
      await seedCampWaitlistEntry(tenant, later.slug, 'Week 1', guardian, maya);
      const { html } = await fetchRawHtml(request, tenant.path);
      const rows = sectionWithId(html, 'camps').split('<li').slice(1);
      const waitingRow = plainText(rows.find((row) => row.includes('Waiting Week Camp')) ?? '');
      expect(waitingRow).toContain('Full');
      expect(waitingRow).toContain('waitlist open');
      expect(waitingRow).toContain('Register for Waiting Week Camp');
      const laterRow = plainText(
        rows.find((row) => row.includes('Later After Waiting Camp')) ?? '',
      );
      expect(laterRow).toMatch(monthDayPattern(20));
      expect(laterRow).not.toContain('Full');
      expect(laterRow).toContain('Register for Later After Waiting Camp');
      expect(titlesIn(sectionOf(html))).toEqual([
        'Later After Waiting Camp',
        'Waiting Week Camp',
        'Later After Waiting Camp',
      ]);
    },
  );

  test(
    '7 upcoming camps: page 1 holds 5, page 2 the last 2 with its range, links, and canonical, and a page past the last shows page 1',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const tenant = await campTenant(
        Array.from({ length: 7 }, (_, i) => sandCamp(`Camp ${i + 1}`, [{ startsInDays: 20 + i }])),
      );
      const first = await fetchRawHtml(request, tenant.path);
      expect(rowIdsOf(first.html, 'camp')).toEqual(rowIds('camp', 1, 5));
      expect(titlesIn(sectionWithId(first.html, 'camps'))).toEqual([
        'Camp 1',
        'Camp 2',
        'Camp 3',
        'Camp 4',
        'Camp 5',
      ]);
      const firstControl = controlOf(first.html, 'Camps pages');
      expect(rangeOf(firstControl)).toBe('1–5 of 7 camps');
      expect(linksOf(firstControl).find((link) => link.text === 'Next page')?.href).toBe(
        `${tenant.path}?campsPage=2#camps`,
      );

      const second = await fetchRawHtml(request, `${tenant.path}?campsPage=2`);
      expect(second.status).toBe(200);
      expect(rowIdsOf(second.html, 'camp')).toEqual(['camp-6', 'camp-7']);
      expect(titlesIn(sectionWithId(second.html, 'camps'))).toEqual(['Camp 6', 'Camp 7']);
      const control = controlOf(second.html, 'Camps pages');
      expect(rangeOf(control)).toBe('6–7 of 7 camps');
      const links = linksOf(control);
      expect(links.filter((link) => link.current).map((link) => link.text)).toEqual(['Page 2']);
      expect(links.find((link) => link.text === 'Previous page')?.href).toBe(
        `${tenant.path}#camps`,
      );
      expect(disabledOf(control)).toEqual(['Next page']);
      expect(canonicalHrefs(second.html).map(decoded)).toEqual([
        `${ORIGIN}${tenant.path}?campsPage=2`,
      ]);

      for (const query of ['3', '0', 'abc']) {
        const past = await fetchRawHtml(request, `${tenant.path}?campsPage=${query}`);
        expect(rowIdsOf(past.html, 'camp'), query).toEqual(rowIds('camp', 1, 5));
        expect(canonicalHrefs(past.html).map(decoded), query).toEqual([`${ORIGIN}${tenant.path}`]);
      }
    },
  );

  test(
    'a division filter leaves the camps in place, because a camp has no division',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const tenant = await campTenant([JUNIOR_CAMP]);
      const { html } = await fetchRawHtml(request, `${tenant.path}?gender=womens`);
      expect(titlesIn(sectionWithId(html, 'camps'))).toEqual(['Junior Beach Volleyball Camp']);
    },
  );

  test(
    'an organization with no upcoming camp has no Camps section',
    RAW_HTTP,
    async ({ request }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'raw HTML does not depend on the viewport');
      const tenant = await campTenant([
        sandCamp('Draft Camp', [{ startsInDays: 20 }], { status: 'draft' }),
        sandCamp('Ended Camp', [{ startsInDays: -9, endsInDays: -5 }]),
      ]);
      const { html } = await fetchRawHtml(request, tenant.path);
      expect(html).not.toContain('id="camps"');
      expect(html).not.toContain('campsPage');
      expect(html).toContain('id="leagues"');
      expect((await fetchRawHtml(request, (await smallTenant()).path)).html).not.toContain(
        'id="camps"',
      );
    },
  );
});

test.describe('organization page: Camps in the browser', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  test('Register opens the camp page at its sessions, and Next by keyboard moves to page 2 and focuses the heading', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    test.skip(!isDesktop(testInfo), 'browser flows run in chromium-desktop only');
    const tenant = await campTenant([
      JUNIOR_CAMP,
      ...Array.from({ length: 6 }, (_, i) => sandCamp(`Camp ${i + 1}`, [{ startsInDays: 40 + i }])),
    ]);
    await gotoHydrated(page, consoleGuard, tenant.path);
    const section = page.locator('#camps');
    await expect(section.getByRole('heading', { level: 2, name: 'Camps' })).toBeVisible();
    await expect(section.locator(':scope > ul > li h3')).toHaveText([
      'Junior Beach Volleyball Camp',
      'Camp 1',
      'Camp 2',
      'Camp 3',
      'Camp 4',
    ]);

    await section
      .getByRole('navigation', { name: 'Camps pages' })
      .getByRole('link', { name: 'Next page' })
      .focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${tenant.path}?campsPage=2#camps`);
    await expect(section.locator(':scope > ul > li h3')).toHaveText(['Camp 5', 'Camp 6']);
    await expect(section.getByRole('heading', { level: 2, name: 'Camps' })).toBeFocused();

    await page.goBack();
    await section.getByRole('link', { name: 'Register for Junior Beach Volleyball Camp' }).click();
    await expect(page).toHaveURL(`${tenant.path}/camps/junior-beach-volleyball-camp#sessions`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Junior Beach Volleyball Camp' }),
    ).toBeVisible();
  });

  test('a row keeps the status of the next session while none is open, and moves to the following session when the page clock passes the next one’s end, with the same query answer', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    test.skip(!isDesktop(testInfo), 'browser flows run in chromium-desktop only');
    const tenant = await campTenant([
      sandCamp('Clock Camp', [
        { name: 'Week 1', startsInDays: 2, endsInDays: 6, deadlineInDays: -2 },
        { name: 'Week 2', startsInDays: 20, endsInDays: 24, deadlineInDays: -1 },
      ]),
    ]);
    await page.clock.install();
    await gotoHydrated(page, consoleGuard, tenant.path);
    const row = page.locator('#camps li', { hasText: 'Clock Camp' });
    await expect(row).toContainText('Registration closed');
    await expect(row).toContainText(monthDayRangePattern(2, 6));
    await expect(row.getByRole('link', { name: /^Register/ })).toHaveCount(0);

    await page.clock.fastForward(8 * 24 * 60 * 60 * 1000);
    await expect(row).toContainText(monthDayRangePattern(20, 24));
    await expect(row).not.toContainText(monthDayPattern(2));
    await expect(row).toContainText('Registration closed');
  });

  const STATES = [
    ['upcoming camps on page 1', '', 7],
    ['the last page of the camps', '?campsPage=2', 7],
    ['one camp and no page control', '', 1],
    ['no upcoming camp', '', 0],
  ] as const;

  for (const [label, query, count] of STATES) {
    test(`${label}: passes the axe helper at 360px and 1280px, and nothing scrolls sideways at 320px`, async ({
      page,
      consoleGuard,
    }, testInfo) => {
      test.skip(!isDesktop(testInfo), 'the widths are set by the test');
      const tenant = await campTenant(
        Array.from({ length: count }, (_, i) =>
          sandCamp(`Camp ${i + 1} with a long name that wraps on a phone`, [
            { startsInDays: 20 + i },
          ]),
        ),
      );
      await gotoHydrated(page, consoleGuard, `${tenant.path}${query}`);
      if (count > 0) await expect(page.locator('#camps')).toBeVisible();
      for (const width of [360, 1280]) {
        await page.setViewportSize({ width, height: width === 360 ? 800 : 720 });
        await expectAccessible(page);
        await screenshot(page, testInfo, `372-camps-${count}-${width}`);
      }
      await page.setViewportSize({ width: 320, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      );
    });
  }
});
