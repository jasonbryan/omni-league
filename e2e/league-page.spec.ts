import { formatCalendarDate } from '../convex/lib/seasonInput';
import { expectAccessible } from './support/a11y';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { hydrated } from './support/hydrated';
import { fetchRawHtml } from './support/raw-html';
import {
  dateFromToday,
  numberedSeasons,
  seedSeasons,
  seedTenant,
  type SeasonSeed,
  type Tenant,
} from './support/tenant';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const PUBLIC_PAGE_CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';
/** Netlify removes the spaces after the commas. */
const noSpaces = (value: string | undefined) => value?.replace(/\s+/g, '');

const LEAGUE = 'Sunday Reverse Coed 4s';
const LEAGUE_SLUG = 'sunday-reverse-coed-4s';
const DRAFT_SEASON: SeasonSeed = {
  name: 'Draft Season',
  slug: 'draft-season',
  // Later than every published season, so a draft taking a place would show on page 1.
  startDate: '2030-01-01',
  endDate: '2030-03-01',
  status: 'draft',
};

const DIVISION = { gender: 'coed', playersPerSide: 4, level: 'bb', ageGroup: 'adult' } as const;

/** Dated from today, so each keeps its phase however long the suite runs. */
const OPEN_SEASON: SeasonSeed = {
  name: 'Open Season',
  slug: 'open-season',
  startDate: dateFromToday(30),
  endDate: dateFromToday(100),
  registrationDeadline: dateFromToday(10),
};
const CURRENT_SEASON: SeasonSeed = {
  name: 'Current Season',
  slug: 'current-season',
  startDate: dateFromToday(-20),
  endDate: dateFromToday(60),
  registrationDeadline: dateFromToday(-30),
};
const PAST_SEASON: SeasonSeed = {
  name: 'Past Season',
  slug: 'past-season',
  startDate: dateFromToday(-200),
  endDate: dateFromToday(-120),
  registrationDeadline: dateFromToday(-210),
};
const CLOSED_SEASON: SeasonSeed = {
  name: 'Closed Season',
  slug: 'closed-season',
  startDate: dateFromToday(10),
  endDate: dateFromToday(80),
  registrationDeadline: dateFromToday(-2),
};

interface SeededLeague {
  tenant: Tenant;
  path: string;
}

async function seed(): Promise<SeededLeague> {
  const tenant = await seedTenant({
    name: 'E2E League Page',
    locations: [
      { name: 'Beta Courts', address: '2 Beta Street, Corpus Christi, TX 78402' },
      { name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' },
    ],
    leagues: [
      { name: LEAGUE, sport: 'beachVolleyball', locations: ['Beta Courts', 'Alpha Field'] },
      {
        name: 'Zeta Open',
        sport: 'beachVolleyball',
        locations: ['Beta Courts'],
        division: DIVISION,
      },
      { name: 'Zeta Closed', sport: 'beachVolleyball', locations: ['Alpha Field'] },
      { name: 'Zeta Pages', sport: 'beachVolleyball', locations: ['Alpha Field'] },
      { name: 'Only Drafts', sport: 'beachVolleyball', locations: ['Alpha Field'] },
      { name: 'Quiet League', sport: 'beachVolleyball', locations: ['Alpha Field'] },
      {
        name: 'Draft League',
        sport: 'beachVolleyball',
        locations: ['Alpha Field'],
        status: 'draft',
      },
      { name: 'Five League', sport: 'beachVolleyball', locations: ['Alpha Field'] },
      { name: 'Six League', sport: 'beachVolleyball', locations: ['Alpha Field'] },
    ],
  });
  await Promise.all([
    seedSeasons(tenant, LEAGUE_SLUG, [...numberedSeasons(7), DRAFT_SEASON]),
    seedSeasons(tenant, 'only-drafts', [DRAFT_SEASON]),
    seedSeasons(tenant, 'five-league', numberedSeasons(5)),
    seedSeasons(tenant, 'six-league', numberedSeasons(6)),
    seedSeasons(tenant, 'zeta-open', [PAST_SEASON, CURRENT_SEASON, OPEN_SEASON]),
    seedSeasons(tenant, 'zeta-closed', [CLOSED_SEASON]),
    seedSeasons(tenant, 'zeta-pages', [...numberedSeasons(6), OPEN_SEASON]),
  ]);
  return { tenant, path: `${tenant.path}/leagues/${LEAGUE_SLUG}` };
}

function sectionById(html: string, id: string): string {
  return (
    new RegExp(`<section\\b[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)</section>`).exec(html)?.[1] ?? ''
  );
}

/** The names in the Seasons section, which leaves out the open season card and the locations. */
function seasonNames(html: string): string[] {
  return [...sectionById(html, 'seasons').matchAll(/<h3\b[^>]*>\s*(?:<a\b[^>]*>)?([^<]*)/g)].map(
    ([, name]) => name.trim(),
  );
}

function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

test.describe('public league page: raw server HTML', () => {
  test('an open season shows as a card first with its Register link, and every season as a row with its status, where it is played, and who runs it', async ({
    request,
  }) => {
    const { tenant } = await seed();
    const path = `${tenant.path}/leagues/zeta-open`;
    const { status, html } = await fetchRawHtml(request, path);
    expect(status).toBe(200);

    const breadcrumb = /<nav\b[^>]*aria-label="Breadcrumb"[^>]*>[\s\S]*?<\/nav>/.exec(html)?.[0];
    expect(breadcrumb).toContain(`href="${tenant.path}"`);
    expect(breadcrumb).toContain(`href="${tenant.path}/sports/beach-volleyball"`);
    expect(html).toMatch(/<h1\b[^>]*>\s*Zeta Open\s*<\/h1>/);
    expect(html).toContain('Coed · 4v4 · BB');

    const card = sectionById(html, 'registration-open');
    expect(plainText(card)).toContain('Registration open Open Season');
    expect(plainText(card)).toContain('Coed · 4v4 · BB, teams of at least 4');
    expect(plainText(card)).toContain(
      `Closes ${formatCalendarDate(OPEN_SEASON.registrationDeadline!)}`,
    );
    expect(card).toMatch(
      new RegExp(
        `<a\\b[^>]*data-slot="button"[^>]*href="${path}/seasons/open-season#registration"[^>]*>`,
      ),
    );
    expect(plainText(card)).toContain('Register for Open Season');
    expect(html.indexOf('id="registration-open"')).toBeLessThan(html.indexOf('id="seasons"'));

    expect(seasonNames(html)).toEqual(['Open Season', 'Current Season', 'Past Season']);
    const rows = [...sectionById(html, 'seasons').matchAll(/<li\b[\s\S]*?<\/li>/g)].map(([row]) =>
      plainText(row),
    );
    expect(rows[0]).toContain('Registration open');
    expect(rows[0]).toContain(`closes ${formatCalendarDate(OPEN_SEASON.registrationDeadline!)}`);
    expect(rows[1]).toContain('In progress');
    expect(rows[2]).toContain('Ended');
    expect(plainText(sectionById(html, 'seasons'))).toContain('3 seasons');
    expect(plainText(sectionById(html, 'seasons'))).toContain(
      'Each season is one run of Zeta Open, with its own dates, registration, teams, and schedule.',
    );
    expect(plainText(card)).toMatch(/^Registration open /);

    const where = plainText(sectionById(html, 'where'));
    expect(where).toContain(
      'Where it’s played Beta Courts 2 Beta Street, Corpus Christi, TX 78402',
    );
    expect(where).toContain(`Run by ${tenant.name}`);
  });

  test('a draft league, an unknown league, and an unknown organization answer 404 with the not-found view', async ({
    request,
  }) => {
    const { tenant } = await seed();
    const other = await seedTenant({ name: 'E2E Other Org' });
    for (const path of [
      `${tenant.path}/leagues/draft-league`,
      `${tenant.path}/leagues/no-such-league`,
      `/organizations/no-such-org-${tenant.slug}/leagues/${LEAGUE_SLUG}`,
      `${other.path}/leagues/${LEAGUE_SLUG}`,
    ]) {
      const { status, headers, html } = await fetchRawHtml(request, path);
      expect(status, path).toBe(404);
      expect(noSpaces(headers['cache-control']), path).toBe(noSpaces(PUBLIC_PAGE_CACHE));
      expect(html, path).toMatch(/<h1\b[^>]*>\s*Page not found\s*<\/h1>/);
      expect(html.match(/<h1\b/g), path).toHaveLength(1);
      expect(html.match(/<nav\b/g), path).toHaveLength(1);
      expect(html, path).toContain('<nav aria-label="Footer"');
      expect(html, path).not.toMatch(/<link\b[^>]*rel="canonical"|property="og:/);
      expect(html, path).not.toContain('Draft League');
    }
  });
});

test.describe('public league page in the browser', () => {
  test('hydrates with no console error and passes the axe helper: populated page 1, page 2, and the empty state', async ({
    page,
    consoleGuard,
  }) => {
    const { tenant, path } = await seed();
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: LEAGUE })).toBeVisible();
    await hydrated(consoleGuard);
    await expect(page).toHaveTitle(`${LEAGUE} | ${tenant.name} | Omni League`);
    await expect(page.locator('section#seasons [data-slot="card"] > ul > li')).toHaveCount(5);
    await expectAccessible(page);

    await page.goto(`${path}?page=2`);
    await expect(page.locator('section#seasons [data-slot="card"] > ul > li')).toHaveCount(2);
    await expectAccessible(page);

    await page.goto(`${tenant.path}/leagues/quiet-league`);
    await expect(page.getByText('No seasons yet')).toBeVisible();
    await expectAccessible(page);

    await page.goto(`${tenant.path}/leagues/zeta-open`);
    await expect(page.locator('section#registration-open')).toBeVisible();
    await expectAccessible(page);
  });
});
