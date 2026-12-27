import type { Page } from '@playwright/test';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { fetchRawHtml } from './support/raw-html';
import { seedBatch, type SeedBatch } from './support/seed-batch';
import { signUp } from './support/session';
import {
  dateFromToday,
  newTenant,
  seedTenant,
  type SeasonSeed,
  type Tenant,
} from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const PUBLIC_PAGE_CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';
/** Netlify removes the spaces after the commas. */
const noSpaces = (value: string | undefined) => value?.replace(/\s+/g, '');

const LEAGUE = 'Sunday Reverse Coed 4s';
const LEAGUE_SLUG = 'sunday-reverse-coed-4s';
const SUMMER: SeasonSeed = {
  name: 'Summer 2027',
  slug: 'summer-2027',
  startDate: '2027-06-06',
  endDate: '2027-08-29',
};
/** Dates that read as the day before when a date-only string is parsed as UTC west of UTC. */
const NEW_YEAR: SeasonSeed = {
  name: 'New Year 2027',
  slug: 'new-year-2027',
  startDate: '2027-01-01',
  endDate: '2027-03-01',
};
const CROSS_YEAR: SeasonSeed = {
  name: 'Winter 2027-28',
  slug: 'winter-2027-28',
  startDate: '2027-12-01',
  endDate: '2028-02-20',
};
const ONE_DAY: SeasonSeed = {
  name: 'One Day Cup',
  slug: 'one-day-cup',
  startDate: '2027-09-04',
  endDate: '2027-09-04',
};
/** Dates counted from the test's clock, so the season stays open however long the suite has run. */
const OPEN_SEASON: SeasonSeed = {
  name: 'Fall Open',
  slug: 'fall-open',
  startDate: dateFromToday(40),
  endDate: dateFromToday(100),
  registrationDeadline: dateFromToday(20),
};
const DRAFT_SEASON: SeasonSeed = {
  name: 'Draft Season',
  slug: 'draft-season',
  startDate: '2028-01-01',
  endDate: '2028-03-01',
  status: 'draft',
};

interface SeededSeason {
  tenant: Tenant;
  path: string;
  teamIds: string[];
}

async function seed(...extra: SeedBatch[]): Promise<SeededSeason> {
  const { tenant, args } = newTenant({
    name: 'E2E Season Page',
    locations: [
      { name: 'Beta Courts', address: '2 Beta Street, Corpus Christi, TX 78402' },
      { name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' },
    ],
    leagues: [
      {
        name: LEAGUE,
        sport: 'beachVolleyball',
        locations: ['Beta Courts', 'Alpha Field'],
        division: { gender: 'coed', playersPerSide: 4, level: 'bb', ageGroup: 'adult' },
      },
      {
        name: 'Draft League',
        sport: 'beachVolleyball',
        locations: ['Alpha Field'],
        status: 'draft',
      },
      { name: 'Other League', sport: 'beachVolleyball', locations: ['Alpha Field'] },
    ],
  });
  const seasons = [
    ...[SUMMER, NEW_YEAR, CROSS_YEAR, ONE_DAY, OPEN_SEASON, DRAFT_SEASON].map((season) => ({
      leagueSlug: LEAGUE_SLUG,
      ...season,
    })),
    { leagueSlug: 'draft-league', ...SUMMER },
    {
      leagueSlug: 'other-league',
      name: 'Other Season',
      slug: 'other-season',
      startDate: '2027-02-01',
      endDate: '2027-04-01',
    },
  ];
  const { teamIds } = await seedBatch({ tenant: args, seasons }, ...extra);
  return { tenant, path: `${tenant.path}/leagues/${LEAGUE_SLUG}/seasons/summer-2027`, teamIds };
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

function textOf(fragment: string | undefined): string {
  return (fragment ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&ndash;/g, '–')
    .replace(/\s+/g, ' ')
    .trim();
}

function spacedText(fragment: string | undefined): string {
  return (fragment ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function registrationCard(html: string): string | undefined {
  return /<section\b[^>]*id="registration"[^>]*>[\s\S]*?<\/section>/.exec(html)?.[0];
}

function definition(html: string, term: string): string | undefined {
  const rows = [...html.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/g)];
  return rows.find(([, dt]) => textOf(dt) === term)?.[2];
}

test.describe('public season page: raw server HTML', () => {
  test('a published season of a published league: 200, the public Cache-Control, h1, breadcrumb, both dates as stored, format, team size, locations, canonical, and og:description', async ({
    request,
  }) => {
    const { tenant, path } = await seed();
    for (const query of ['', '?ott=SECRETtoken&page=2']) {
      const { status, headers, html } = await fetchRawHtml(request, `${path}${query}`);
      expect(status, query).toBe(200);
      expect(noSpaces(headers['cache-control']), query).toBe(noSpaces(PUBLIC_PAGE_CACHE));
      expect(headers['content-type'], query).toContain('text/html');
      expect(headers['netlify-vary'], query).toBe('query');

      expect(html.match(/<h1\b/g), query).toHaveLength(1);
      expect(textOf(/<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1]), query).toBe(
        `${LEAGUE} · Summer 2027`,
      );
      const breadcrumb = /<nav\b[^>]*aria-label="Breadcrumb"[^>]*>[\s\S]*?<\/nav>/.exec(html)?.[0];
      expect(breadcrumb, query).toBeDefined();
      expect(breadcrumb, query).toContain(`href="${tenant.path}"`);
      expect(breadcrumb, query).toContain(`>${tenant.name}</a>`);
      expect(breadcrumb, query).toContain(`href="${tenant.path}/leagues/${LEAGUE_SLUG}"`);
      expect(breadcrumb, query).toContain(`>${LEAGUE}</a>`);
      expect(breadcrumb, query).toMatch(
        new RegExp(`<a\\b[^>]*aria-current="page"[^>]*>Summer 2027</a>`),
      );

      const dates = definition(html, 'Dates');
      expect(dates, query).toContain('datetime="2027-06-06"');
      expect(dates, query).toContain('datetime="2027-08-29"');
      expect(textOf(dates), query).toBe('Jun 6 – Aug 29, 2027');
      expect(html, query).not.toContain('4 v 4');

      expect(html, query).not.toContain('/sports/');
      expect(html, query).not.toContain('aria-label="Open navigation"');
      expect(html, query).not.toContain(`aria-label="${tenant.name}"`);

      expect(html, query).not.toMatch(/\$\d/);

      expect(html, query).toContain(
        `<title>${LEAGUE} · Summer 2027 | ${tenant.name} | Omni League</title>`,
      );
      expect(canonicalHrefs(html), query).toHaveLength(1);
      expect(canonicalHrefs(html)[0].endsWith(path), query).toBe(true);
      expect(canonicalHrefs(html)[0], query).not.toContain('?');
      expect(metaContent(html, 'og:url')?.endsWith(path), query).toBe(true);
      expect(metaContent(html, 'og:title'), query).toBe(
        `${LEAGUE} · Summer 2027 | ${tenant.name} | Omni League`,
      );
      expect(metaContent(html, 'og:type'), query).toBe('website');
      expect(metaContent(html, 'og:description'), query).toBe(
        'Jun 6 – Aug 29, 2027. 4v4, teams need at least 4 players.',
      );
      expect(html, query).not.toContain('SECRETtoken');
      expect(html, query).not.toContain('Draft Season');
    }
  });

  test('a draft season, a published season of a draft league, an unknown season, a season slug of another league, an unknown league, and an unknown organization answer 404 with the not-found view', async ({
    request,
  }) => {
    const { tenant } = await seed();
    const other = await seedTenant({ name: 'E2E Other Org' });
    const league = `${tenant.path}/leagues/${LEAGUE_SLUG}`;
    for (const path of [
      `${league}/seasons/draft-season`,
      `${tenant.path}/leagues/draft-league/seasons/summer-2027`,
      `${league}/seasons/no-such-season`,
      `${league}/seasons/other-season`,
      `${tenant.path}/leagues/other-league/seasons/summer-2027`,
      `${tenant.path}/leagues/no-such-league/seasons/summer-2027`,
      `/organizations/no-such-org-${tenant.slug}/leagues/${LEAGUE_SLUG}/seasons/summer-2027`,
      `${other.path}/leagues/${LEAGUE_SLUG}/seasons/summer-2027`,
    ]) {
      const { status, headers, html } = await fetchRawHtml(request, path);
      expect(status, path).toBe(404);
      expect(noSpaces(headers['cache-control']), path).toBe(noSpaces(PUBLIC_PAGE_CACHE));
      expect(html, path).toMatch(/<h1\b[^>]*>\s*Page not found\s*<\/h1>/);
      expect(html.match(/<h1\b/g), path).toHaveLength(1);
      expect(html.match(/<nav\b/g), path).toHaveLength(1);
      expect(html, path).toContain('<nav aria-label="Footer"');
      expect(html, path).not.toMatch(/<link\b[^>]*rel="canonical"|property="og:/);
      expect(html, path).not.toContain('Draft Season');
      expect(html, path).not.toContain('Other Season');
    }
  });
});

// Below the test timeout, so a hung step fails while the page is still open to dump.

test.describe('public season page: signed in and on a team', () => {
  const OPEN_PATH = (tenant: Tenant) => `${tenant.path}/leagues/${LEAGUE_SLUG}/seasons/fall-open`;

  /** Signed up in the page, so the page holds the captain's session. */
  async function captainOfSandSharks(page: Page): Promise<SeedBatch> {
    const captain = newUser('Captain');
    await signUp(page, captain);
    const players = [newUser('Player'), newUser('Player')];
    return {
      accounts: players,
      teams: [
        {
          leagueSlug: LEAGUE_SLUG,
          seasonSlug: OPEN_SEASON.slug,
          name: 'Sand Sharks',
          captainEmail: captain.email,
          playerEmails: players.map((player) => player.email),
        },
      ],
    };
  }

  test('the document a signed-in captain loads holds no team card and has the anonymous caching headers', async ({
    page,
    request,
  }) => {
    const {
      tenant,
      teamIds: [teamId],
    } = await seed(await captainOfSandSharks(page));
    const anonymous = await fetchRawHtml(request, OPEN_PATH(tenant));
    const response = await page.goto(OPEN_PATH(tenant));
    await expect(page.locator('#registration')).toContainText("You're registered");
    const html = (await response?.text()) ?? '';
    expect(spacedText(registrationCard(html))).toContain('Register a team');
    for (const text of ['You&#39;re registered', "You're registered", 'Open your team', teamId]) {
      expect(html).not.toContain(text);
    }
    const headers = response?.headers() ?? {};
    expect(headers['cache-control']).toBe(anonymous.headers['cache-control']);
    expect(headers['set-cookie']).toBeUndefined();
  });
});

test('a signed-out visitor sees the price on a season’s Registration open card and on the season page it opens', async ({
  page,
}) => {
  const { tenant, args } = newTenant({
    name: 'E2E Season Price',
    locations: [{ name: 'Beta Courts', address: '2 Beta Street, Corpus Christi, TX 78402' }],
    leagues: [{ name: LEAGUE, sport: 'beachVolleyball', locations: ['Beta Courts'] }],
  });
  await seedBatch({
    tenant: args,
    seasons: [{ leagueSlug: LEAGUE_SLUG, ...OPEN_SEASON, teamPriceCents: 40000 }],
  });
  await page.goto(tenant.path);
  const card = page
    .locator('#registration-open')
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: LEAGUE }) });
  await expect(card.getByText('Team $400.00', { exact: true })).toBeVisible();

  await card.getByRole('link', { name: LEAGUE, exact: true }).click();
  await expect(page).toHaveURL(`${tenant.path}/leagues/${LEAGUE_SLUG}/seasons/${OPEN_SEASON.slug}`);
  const details = page.getByRole('region', { name: 'Season details' });
  await expect(details.getByText('Team $400.00', { exact: true })).toBeVisible();
});
