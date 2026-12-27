import { expectAccessible } from './support/a11y';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { gotoHydrated, hydrated } from './support/hydrated';
import { fetchRawHtml } from './support/raw-html';
import {
  dateFromToday,
  seedSeasons,
  seedTenant,
  SPORT_NAMES,
  tallLocations,
  type Tenant,
} from './support/tenant';
import { topBarFind } from './support/top-bar-find';

const PUBLIC_PAGE_CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';
const ORIGIN = new URL(baseURL).origin;

const NO_SEED = 'E2E_BASE_URL is set: no local Convex backend to seed a tenant';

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

// Named like the demo organization, so its mark reads "GC".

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

function canonicalHrefs(html: string): string[] {
  return [...html.matchAll(/<link\b[^>]*\brel="canonical"[^>]*>/g)].map(
    ([tag]) => /\bhref="([^"]*)"/.exec(tag)?.[1] ?? '',
  );
}

test.describe('organization page: raw server HTML', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  test('200 with the public Cache-Control, content, meta, row ids, and tiles; a query string changes nothing', async ({
    request,
  }) => {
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
        expect(html, path).toMatch(new RegExp(`>\\s*${SPORT_NAMES[league.sport]} · [^<]*\\s*</p>`));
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

      expect(html, path).toMatch(/>\s*Beach volleyball and soccer · 2 leagues at 2 locations\s*</);
      expect(html, path).not.toContain('<dl');

      if (query) expect(html, path).not.toContain(query.slice(1));
    }
  });
});

test.describe('organization page in the browser', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  test('hydrates with no console error and passes the axe helper; no sidebar and no menu button', async ({
    page,
    consoleGuard,
  }) => {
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
        '[data-filter-buttons] > button',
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
});

test.describe('organization page: unknown slug', () => {
  test.use({ expectedDocumentStatus: 404 });

  test('raw: 404 with the public Cache-Control and the not-found view, top bar only', async ({
    request,
  }) => {
    const { status, headers, html } = await fetchRawHtml(request, '/organizations/does-not-exist');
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
  });
});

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
});

// Wraps the title at 1280px beside the Register button and fits on one line without it.
