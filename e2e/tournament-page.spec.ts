import type { Browser, Locator, Page, ViewportSize } from '@playwright/test';
import { axeScan, checkReflow, describeViolations, expectAccessible, tabKey } from './support/a11y';
import { seedBestOfThree, seedBracket, seedResult, type SeededResult } from './support/bracket';
import { answerWithClientShell } from './support/client-shell';
import { convexRun } from './support/convex';
import { seedDoubleTournament, type DoubleProgress } from './support/double-bracket';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { gotoHydrated, hydrated } from './support/hydrated';
import { interLoaded } from './support/inter-loaded';
import { holdSubscriptions } from './support/hold-queries';
import { walkOfflineManagementPage } from './support/offline-management-page';
import { RAW_HTTP } from './support/raw-http';
import { fetchRawHtml } from './support/raw-html';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { dateFromToday, seedTenant, type Tenant } from './support/tenant';
import { seedTournament } from './support/tournament';
import { newUser } from './support/users';
import { VIEWPORT_AGNOSTIC } from './support/viewport-agnostic';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const PUBLIC_PAGE_CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';
/** Netlify removes the spaces after the commas. */
const noSpaces = (value: string | undefined) => value?.replace(/\s+/g, '');
const textOf = (html: string | undefined) =>
  (html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&middot;|&#183;/g, '·')
    .replace(/\s+/g, ' ')
    .trim();

const ADDRESS = '3500 Sandcourt Ln, Corpus Christi, TX 78402';
const OPEN_DEADLINE = dateFromToday(20);

async function seed(): Promise<{ tenant: Tenant; open: string; closed: string; draft: string }> {
  const tenant = await seedTenant({
    name: 'E2E Tournament Page',
    locations: [{ name: 'North Beach Sand Courts', address: ADDRESS }],
  });
  const common = { locations: ['North Beach Sand Courts'] };
  const open = await seedTournament(tenant, {
    ...common,
    name: 'Gulf Coast Beach Open',
    slug: 'gulf-coast-beach-open',
    division: { gender: 'coed', playersPerSide: 2, level: 'open', ageGroup: 'adult' },
    startDate: dateFromToday(30),
    endDate: dateFromToday(31),
    registrationDeadline: OPEN_DEADLINE,
  });
  const closed = await seedTournament(tenant, {
    ...common,
    name: 'Past Deadline Classic',
    slug: 'past-deadline-classic',
    startDate: dateFromToday(30),
    endDate: dateFromToday(30),
    registrationDeadline: dateFromToday(-2),
  });
  const draft = await seedTournament(tenant, {
    ...common,
    name: 'Secret Draft Open',
    slug: 'secret-draft-open',
    startDate: dateFromToday(60),
    endDate: dateFromToday(61),
    registrationDeadline: dateFromToday(50),
    status: 'draft',
  });
  return { tenant, open, closed, draft };
}

const BRACKET_TEAMS = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'];
/** Five teams make eight places: seeds 1 to 3 have byes and 4 plays 5. */
const BRACKET_GAMES = [
  'Game 1: (1) Alpha against Bye',
  'Game 2: (4) Delta against (5) Echo',
  'Game 3: (2) Bravo against Bye',
  'Game 4: (3) Charlie against Bye',
  'Game 1: (1) Alpha against To be decided',
  'Game 2: (2) Bravo against (3) Charlie',
  'Game 1: To be decided against To be decided',
];

const SEVENTEEN_TEAMS = Array.from({ length: 17 }, (_, index) => `Team ${index + 1}`);

const cornersOf = (sections: Locator) =>
  sections.evaluateAll((elements) =>
    elements.map((element) => {
      const { x, y } = element.getBoundingClientRect();
      return { x, y };
    }),
  );

const THREE_SETS = [
  { a: 21, b: 15 },
  { a: 18, b: 21 },
  { a: 15, b: 10 },
];
const THREE_SET_LINE = 'Score: 21–15, 18–21, 15–10';
const DELTA_V_ECHO = { round: 1, slot: 2 };

async function seedBracketTournament(
  teamNames: readonly string[],
  results: { game: { round: number; slot: number }; result: SeededResult }[] = [],
): Promise<string> {
  const tenant = await seedTenant({
    name: 'E2E Tournament Bracket',
    locations: [{ name: 'North Beach Sand Courts', address: ADDRESS }],
  });
  const path = await seedTournament(tenant, {
    locations: ['North Beach Sand Courts'],
    name: 'Labor Day Sand Slam',
    slug: 'labor-day-sand-slam',
    startDate: dateFromToday(30),
    endDate: dateFromToday(31),
    maximumTeams: 32,
  });
  await seedBestOfThree(tenant, 'labor-day-sand-slam');
  await seedBracket(tenant, 'labor-day-sand-slam', teamNames);
  for (const { game, result } of results) {
    await seedResult(tenant, 'labor-day-sand-slam', game, result);
  }
  return path;
}

test.describe('public tournament page: raw server HTML', () => {
  test(
    'a published tournament: 200, the public Cache-Control, the h1, division, dates, address, and the registration card before the details',
    RAW_HTTP,
    async ({ request }) => {
      const { tenant, open } = await seed();
      for (const query of ['', '?ott=SECRETtoken&page=2']) {
        const { status, headers, html } = await fetchRawHtml(request, `${open}${query}`);
        expect(status, query).toBe(200);
        expect(noSpaces(headers['cache-control']), query).toBe(noSpaces(PUBLIC_PAGE_CACHE));
        expect(headers['content-type'], query).toContain('text/html');
        expect(headers['netlify-vary'], query).toBe('query');
        expect(html.match(/<h1\b/g), query).toHaveLength(1);
        expect(textOf(/<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1]), query).toBe(
          'Gulf Coast Beach Open',
        );
        expect(html, query).toContain('Coed · 2v2 · Open');
        expect(html, query).toContain(ADDRESS);
        expect(html, query).toMatch(/<time\b[^>]*datetime="\d{4}-\d{2}-\d{2}"/);
        const order = ['<h1', 'id="registration"', 'id="details-heading"', ADDRESS].map((marker) =>
          html.indexOf(marker),
        );
        expect(
          order.every((position) => position > 0),
          query,
        ).toBe(true);
        expect(order, query).toEqual([...order].sort((a, b) => a - b));
        const card = /<section\b[^>]*id="registration"[\s\S]*?<\/section>/.exec(html)?.[0];
        expect(textOf(card), query).toContain('Registration open · closes');
        expect(html, query).toContain(`href="${tenant.path}"`);
        expect(html, query).toContain(`<link rel="canonical" href="`);
        expect(html, query).toContain(`${open}"`);
        expect(html, query).not.toContain('SECRETtoken');
        expect(html, query).not.toContain('ott=');
      }
    },
  );

  test(
    'a tournament past its deadline: the card reads Registration closed',
    RAW_HTTP,
    async ({ request }) => {
      const { closed } = await seed();
      const { status, html } = await fetchRawHtml(request, closed);
      expect(status).toBe(200);
      const card = /<section\b[^>]*id="registration"[\s\S]*?<\/section>/.exec(html)?.[0];
      expect(textOf(card)).toContain('Registration closed');
      expect(textOf(card)).not.toContain('Registration open');
    },
  );

  test(
    'a tournament with a bracket: each round heading and every game with its seeds and teams are in the HTML, after the details',
    RAW_HTTP,
    async ({ request }) => {
      const { html } = await fetchRawHtml(request, await seedBracketTournament(BRACKET_TEAMS));
      const start = html.indexOf('id="bracket"');
      expect(start).toBeGreaterThan(html.indexOf('id="details-heading"'));
      const bracket = html.slice(start);
      const headings = [...bracket.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/g)].map(([, heading]) =>
        textOf(heading),
      );
      expect(headings).toEqual(['Quarterfinals', 'Semifinals', 'Final']);
      const games = [
        ...bracket.matchAll(/<li\b[^>]*data-testid="bracket-game"[\s\S]*?<\/li>/g),
      ].map(([game]) => textOf(game));
      expect(games).toEqual(BRACKET_GAMES);
      expect(bracket).toContain('role="region"');
      expect(bracket).toContain('aria-label="Bracket rounds"');
      expect(bracket).toMatch(/tabindex="0"/);
    },
  );

  test(
    'a played game: its score line, with the screen-reader label, is in the HTML after both teams',
    RAW_HTTP,
    async ({ request }) => {
      const { html } = await fetchRawHtml(
        request,
        await seedBracketTournament(BRACKET_TEAMS, [
          { game: DELTA_V_ECHO, result: { score: { kind: 'sets', sets: THREE_SETS } } },
        ]),
      );
      const bracket = html.slice(html.indexOf('id="bracket"'));
      expect(bracket).toContain('21–15');
      expect(bracket).toContain('18–21');
      expect(bracket).toContain('Score:');
      const games = [
        ...bracket.matchAll(/<li\b[^>]*data-testid="bracket-game"[\s\S]*?<\/li>/g),
      ].map(([game]) => textOf(game));
      expect(games[1]).toBe(`Game 2: (4) Delta Won against (5) Echo ${THREE_SET_LINE}`);
      expect(games.filter((game) => game.includes('Score:'))).toHaveLength(1);
    },
  );

  test(
    'a forfeit: the line names the team that forfeited and no score is in the HTML',
    RAW_HTTP,
    async ({ request }) => {
      const { html } = await fetchRawHtml(
        request,
        await seedBracketTournament(BRACKET_TEAMS, [
          { game: DELTA_V_ECHO, result: { forfeitSide: 1 } },
        ]),
      );
      const bracket = html.slice(html.indexOf('id="bracket"'));
      const games = [
        ...bracket.matchAll(/<li\b[^>]*data-testid="bracket-game"[\s\S]*?<\/li>/g),
      ].map(([game]) => textOf(game));
      expect(games[1]).toBe('Game 2: (4) Delta Won against (5) Echo Echo forfeited');
      expect(bracket).not.toContain('Score:');
    },
  );

  test(
    'a bracket of two teams is one Final with both seeds and no bye in the HTML',
    RAW_HTTP,
    async ({ request }) => {
      const { html } = await fetchRawHtml(
        request,
        await seedBracketTournament(BRACKET_TEAMS.slice(0, 2)),
      );
      const bracket = html.slice(html.indexOf('id="bracket"'));
      const headings = [...bracket.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/g)].map(([, heading]) =>
        textOf(heading),
      );
      expect(headings).toEqual(['Final']);
      const games = [
        ...bracket.matchAll(/<li\b[^>]*data-testid="bracket-game"[\s\S]*?<\/li>/g),
      ].map(([game]) => textOf(game));
      expect(games).toEqual(['Game 1: (1) Alpha against (2) Bravo']);
    },
  );

  test(
    'a bracket of 17 teams has five rounds, 31 games, 15 byes, and one first-round game in the HTML',
    RAW_HTTP,
    async ({ request }) => {
      const { html } = await fetchRawHtml(request, await seedBracketTournament(SEVENTEEN_TEAMS));
      const bracket = html.slice(html.indexOf('id="bracket"'));
      const headings = [...bracket.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/g)].map(([, heading]) =>
        textOf(heading),
      );
      expect(headings).toEqual([
        'Round of 32',
        'Round of 16',
        'Quarterfinals',
        'Semifinals',
        'Final',
      ]);
      const games = [
        ...bracket.matchAll(/<li\b[^>]*data-testid="bracket-game"[\s\S]*?<\/li>/g),
      ].map(([game]) => textOf(game));
      expect(games).toHaveLength(31);
      expect(games.filter((game) => game.endsWith('against Bye'))).toHaveLength(15);
      expect(games).toContain('Game 2: (16) Team 16 against (17) Team 17');
    },
  );

  test(
    'a tournament without a bracket says where it will appear',
    RAW_HTTP,
    async ({ request }) => {
      const { open } = await seed();
      const { html } = await fetchRawHtml(request, open);
      const bracket = html.slice(html.indexOf('id="bracket"'));
      expect(textOf(bracket)).toContain('The bracket appears here once the organizer creates it.');
      expect(bracket).not.toContain('data-testid="bracket-game"');
    },
  );

  test(
    'a draft tournament, an unknown web address, and an unknown organization answer 404 with the not-found view and nothing about the draft',
    RAW_HTTP,
    async ({ request }) => {
      const { tenant, draft } = await seed();
      for (const path of [
        draft,
        `${tenant.path}/tournaments/no-such-tournament`,
        `/organizations/no-such-org-${tenant.slug}/tournaments/gulf-coast-beach-open`,
      ]) {
        const { status, headers, html } = await fetchRawHtml(request, path);
        expect(status, path).toBe(404);
        expect(noSpaces(headers['cache-control']), path).toBe(noSpaces(PUBLIC_PAGE_CACHE));
        expect(html, path).toMatch(/<h1\b[^>]*>\s*Page not found\s*<\/h1>/);
        expect(html, path).not.toMatch(/<link\b[^>]*rel="canonical"|property="og:/);
        expect(html, path).not.toContain('Secret Draft Open');
      }
    },
  );
});

test.describe('public tournament page: in the browser', () => {
  test('an open tournament shows the card first, passes the axe helper, and has no horizontal scroll', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    const { open } = await seed();
    const response = await page.goto(`${open}#registration`);
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Gulf Coast Beach Open' }),
    ).toBeVisible();
    await hydrated(consoleGuard);
    await expect(page.locator('#registration')).toContainText('Registration open · closes');
    await expect(page.locator('#registration').getByRole('link')).toHaveText(['Register a team']);
    await expect(page.getByText(ADDRESS)).toBeVisible();
    await expect(page).toHaveTitle(
      /^Gulf Coast Beach Open \| E2E Tournament Page [0-9a-f]+ \| Omni League$/,
    );
    await expectAccessible(page);
    await screenshot(page, testInfo, 'tournament-open');
  });

  test('a tournament past its deadline shows Registration closed', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    const { closed } = await seed();
    await gotoHydrated(page, consoleGuard, closed);
    await expect(page.locator('#registration')).toContainText('Registration closed');
    await expect(page.locator('#registration')).not.toContainText('Registration open');
    await expect(page.locator('#registration').getByRole('link')).toHaveCount(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, 'tournament-closed');
  });

  test('a tournament without a bracket says where it will appear, and passes the axe helper', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    const { open } = await seed();
    await gotoHydrated(page, consoleGuard, open);
    const section = page.locator('section#bracket');
    await expect(section.getByRole('heading', { level: 2, name: 'Bracket' })).toBeVisible();
    await expect(section).toContainText('The bracket appears here once the organizer creates it.');
    await expect(section.getByRole('region', { name: 'Bracket rounds' })).toHaveCount(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, 'tournament-bracket-empty');
  });

  test('a bracket of five teams lists every game, and passes the axe helper', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    await gotoHydrated(page, consoleGuard, await seedBracketTournament(BRACKET_TEAMS));
    await expect(page.locator('section#bracket h3')).toHaveText([
      'Quarterfinals',
      'Semifinals',
      'Final',
    ]);
    const games = page.getByTestId('bracket-game');
    await expect(games).toHaveCount(BRACKET_GAMES.length);
    for (const [index, game] of BRACKET_GAMES.entries()) {
      expect(textOf(await games.nth(index).innerHTML()), game).toBe(game);
    }
    await expect(page.getByTestId('bracket-winner')).toHaveCount(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, 'tournament-bracket');
  });

  test('a played game shows its three-set score, passes the axe helper, and does not scroll sideways at 320px', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    await gotoHydrated(
      page,
      consoleGuard,
      await seedBracketTournament(BRACKET_TEAMS, [
        { game: DELTA_V_ECHO, result: { score: { kind: 'sets', sets: THREE_SETS } } },
      ]),
    );
    const line = page.getByTestId('bracket-score');
    await expect(line).toHaveCount(1);
    await expect(line).toBeVisible();
    expect(textOf(await line.innerHTML())).toBe(THREE_SET_LINE);
    await expect(page.getByTestId('bracket-game').nth(1)).toHaveText(
      /Echo\s+Score: 21–15, 18–21, 15–10\s*$/,
    );
    await expectAccessible(page);
    expect(await checkReflow(page)).toMatchObject({ passed: true });
    await screenshot(page, testInfo, 'tournament-bracket-score');
  });

  // A bracket this tall fails the helper's focus-in-view walk, which asks for the focused region's centre on screen.
  test('17 teams make five rounds: at 1280px they are columns in a labelled scroller a keyboard scrolls, with the hint shown', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium-desktop', 'a 1280px layout');
    await gotoHydrated(page, consoleGuard, await seedBracketTournament(SEVENTEEN_TEAMS));
    const scroller = page.getByRole('region', { name: 'Bracket rounds' });
    const rounds = scroller.locator('section');
    await expect(rounds).toHaveCount(5);
    await expect(scroller).toHaveAttribute('tabindex', '0');

    const columns = await cornersOf(rounds);
    expect(new Set(columns.map(({ y }) => y)).size).toBe(1);
    expect(columns.map(({ x }) => x)).toEqual([...columns.map(({ x }) => x)].sort((a, b) => a - b));
    expect(new Set(columns.map(({ x }) => x)).size).toBe(5);

    const hint = page.getByTestId('bracket-scroll-hint');
    await expect(hint).toBeVisible();
    await expect(hint).toHaveText('Scroll sideways for more rounds.');
    const sizes = await scroller.evaluate((el) => ({
      wide: el.scrollWidth,
      shown: el.clientWidth,
    }));
    expect(sizes.wide).toBeGreaterThan(sizes.shown);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      1280,
    );

    await scroller.focus();
    await expect(scroller).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await scroller.evaluate((el) => {
      el.scrollLeft = 0;
    });
    await screenshot(page, testInfo, 'tournament-bracket-1280');
    expect(describeViolations((await axeScan(page)).violations)).toEqual([]);
  });

  test('17 teams make five rounds: at 360px they stack, and the page does not scroll sideways at 320px', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium-mobile', 'a 360px layout');
    await gotoHydrated(page, consoleGuard, await seedBracketTournament(SEVENTEEN_TEAMS));
    const rounds = page.getByRole('region', { name: 'Bracket rounds' }).locator('section');
    await expect(rounds).toHaveCount(5);
    await expect(page.getByTestId('bracket-scroll-hint')).toBeHidden();

    const stacked = await cornersOf(rounds);
    expect(new Set(stacked.map(({ x }) => x)).size).toBe(1);
    expect(stacked.map(({ y }) => y)).toEqual([...stacked.map(({ y }) => y)].sort((a, b) => a - b));
    expect(new Set(stacked.map(({ y }) => y)).size).toBe(5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
    expect(await checkReflow(page)).toMatchObject({ passed: true });
    await screenshot(page, testInfo, 'tournament-bracket-360');
    expect(describeViolations((await axeScan(page)).violations)).toEqual([]);
  });

  test('a bracket of two teams is one Final and passes the axe helper', async ({
    page,
    consoleGuard,
  }) => {
    await gotoHydrated(page, consoleGuard, await seedBracketTournament(BRACKET_TEAMS.slice(0, 2)));
    await expect(page.locator('section#bracket h3')).toHaveText(['Final']);
    const games = page.getByTestId('bracket-game');
    await expect(games).toHaveCount(1);
    expect(textOf(await games.first().innerHTML())).toBe('Game 1: (1) Alpha against (2) Bravo');
    await expect(page.getByText('Bye', { exact: true })).toHaveCount(0);
    await expectAccessible(page);
  });

  test('Tab reaches the labelled rounds, with a visible focus ring, and arrow keys never move the page sideways', async ({
    page,
    consoleGuard,
  }) => {
    await gotoHydrated(page, consoleGuard, await seedBracketTournament(BRACKET_TEAMS));
    const scroller = page.getByRole('region', { name: 'Bracket rounds' });
    const tab = tabKey(page);
    for (let press = 0; press < 80; press += 1) {
      if (await scroller.evaluate((el) => el === document.activeElement)) break;
      await page.keyboard.press(tab);
    }
    await expect(scroller).toBeFocused();
    expect(await scroller.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await expect(scroller).toBeFocused();
    const pageWidth = page.viewportSize()!.width;
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      pageWidth,
    );
    expect(await page.evaluate(() => window.scrollX)).toBe(0);
  });

  test('a small bracket fits the page, so the hint keeps its line and hides', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium-desktop', 'a 1280px layout');
    await gotoHydrated(page, consoleGuard, await seedBracketTournament(BRACKET_TEAMS.slice(0, 3)));
    const hint = page.getByTestId('bracket-scroll-hint');
    await expect(hint).toHaveCSS('visibility', 'hidden');
    expect((await hint.boundingBox())?.height).toBeGreaterThan(0);
  });

  test.describe('a draft tournament', () => {
    test.use({ expectedDocumentStatus: 404 });

    test(
      'is the not-found view with a 404, and hydrates with no console error',
      VIEWPORT_AGNOSTIC,
      async ({ page, consoleGuard }) => {
        const { draft } = await seed();
        const response = await page.goto(draft);
        expect(response?.status()).toBe(404);
        await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
        await hydrated(consoleGuard);
      },
    );
  });
});

const WINNERS_ROUNDS = ['Winners’ round 1', 'Winners’ semifinals', 'Winners’ final'];
const LOSERS_ROUNDS = ['Losers’ round 1', 'Losers’ round 2', 'Losers’ round 3', 'Losers’ final'];
const NOTE = 'Game 2 is played only if the losers’ bracket team wins game 1.';
const GOOD_SHIFT = 0.1;
const SETTLE_AFTER_LOAD_MS = 1_000;
const WINNERS_GAME_COUNT = 7;
const LOSERS_GAME_COUNT = 4;
const DOUBLE_GAMES = WINNERS_GAME_COUNT + LOSERS_GAME_COUNT + 1;

const headingsOf = (html: string, level: 3 | 4) =>
  [...html.matchAll(new RegExp(`<h${level}\\b[^>]*>([\\s\\S]*?)</h${level}>`, 'g'))].map(
    ([, heading]) => textOf(heading),
  );

const grandFinalOf = (html: string) =>
  textOf(html.slice(html.indexOf('id="bracket-grand-final-heading"')));

const gamesOfHtml = (html: string) =>
  [...html.matchAll(/<li\b[^>]*data-testid="bracket-game"[\s\S]*?<\/li>/g)].map(([game]) =>
    textOf(game),
  );

test.describe('public tournament page: double elimination, raw server HTML', () => {
  test(
    'Double Trouble Doubles: the three sections with their headings and games are in the HTML after the details',
    RAW_HTTP,
    async ({ request }) => {
      const { html } = await fetchRawHtml(
        request,
        await seedDoubleTournament({ progress: 'waiting' }),
      );
      const start = html.indexOf('id="bracket"');
      expect(start).toBeGreaterThan(html.indexOf('id="details-heading"'));
      const bracket = html.slice(start);
      expect(headingsOf(bracket, 3)).toEqual([
        'Winners’ bracket',
        'Losers’ bracket',
        'Grand final',
      ]);
      expect(headingsOf(bracket, 4)).toEqual([...WINNERS_ROUNDS, ...LOSERS_ROUNDS]);
      const games = gamesOfHtml(bracket);
      expect(games).toHaveLength(DOUBLE_GAMES);
      expect(games.slice(0, 3)).toEqual([
        'Game 1: (1) Alpha against Bye',
        'Game 2: (4) Delta Won against (5) Echo Score: 21–15',
        'Game 3: (2) Bravo against Bye',
      ]);
      expect(games.at(-1)).toBe('Game 1 (1) Alpha against (5) Echo');
      expect(bracket).toContain('aria-label="Winners’ bracket rounds"');
      expect(bracket).toContain('aria-label="Losers’ bracket rounds"');
      expect(textOf(bracket)).toContain(NOTE);
    },
  );

  test(
    'a grand final won by the winners’ bracket team shows no game 2 and no note, and names the winner',
    RAW_HTTP,
    async ({ request }) => {
      const { html } = await fetchRawHtml(
        request,
        await seedDoubleTournament({ progress: 'notNeeded' }),
      );
      const bracket = html.slice(html.indexOf('id="bracket"'));
      expect(grandFinalOf(html)).not.toContain('Game 2');
      expect(grandFinalOf(html)).not.toContain(NOTE);
      expect(textOf(bracket)).toContain('Winner: Alpha');
      expect(gamesOfHtml(bracket).at(-1)).toMatch(/^Game 1 \(1\) Alpha Won against \(\d\) \w+/);
    },
  );

  test(
    'a grand final won by the losers’ bracket team lists Game 2, with its teams, and then its result',
    RAW_HTTP,
    async ({ request }) => {
      const deciding = await fetchRawHtml(
        request,
        await seedDoubleTournament({ progress: 'deciding' }),
      );
      const open = gamesOfHtml(deciding.html.slice(deciding.html.indexOf('id="bracket"')));
      expect(open.slice(-2).map((game) => game.slice(0, 6))).toEqual(['Game 1', 'Game 2']);
      expect(open.at(-1)).not.toContain('Won');
      expect(grandFinalOf(deciding.html)).not.toContain(NOTE);
      expect(textOf(deciding.html)).not.toContain('Winner:');

      const decided = await fetchRawHtml(
        request,
        await seedDoubleTournament({ progress: 'decided' }),
      );
      const played = gamesOfHtml(decided.html.slice(decided.html.indexOf('id="bracket"')));
      expect(played.at(-1)).toMatch(/^Game 2 .* Won against .* Score: 21–15$/);
      expect(textOf(decided.html)).toContain('Winner:');
    },
  );

  test('a single game has no game numbers and no note', RAW_HTTP, async ({ request }) => {
    const { html } = await fetchRawHtml(
      request,
      await seedDoubleTournament({ progress: 'waiting', grandFinal: 'single' }),
    );
    const bracket = html.slice(html.indexOf('id="bracket"'));
    expect(gamesOfHtml(bracket).at(-1)).toBe('Game 1: (1) Alpha against (5) Echo');
    expect(grandFinalOf(html)).not.toContain('Game 2');
  });
});

const STATES: readonly { progress: DoubleProgress; title: string; games: number }[] = [
  { progress: 'none', title: 'before any result', games: DOUBLE_GAMES },
  { progress: 'waiting', title: 'with the grand final waiting for game 1', games: DOUBLE_GAMES },
  { progress: 'notNeeded', title: 'with game 2 not needed', games: DOUBLE_GAMES },
  { progress: 'deciding', title: 'with game 2 to play', games: DOUBLE_GAMES + 1 },
  { progress: 'decided', title: 'with game 2 played', games: DOUBLE_GAMES + 1 },
];

test.describe('public tournament page: double elimination, in the browser', () => {
  for (const { progress, title, games } of STATES) {
    test(`${title}: lists the three sections, passes the axe helper, and does not scroll sideways at 320px`, async ({
      page,
      consoleGuard,
    }, testInfo) => {
      await gotoHydrated(page, consoleGuard, await seedDoubleTournament({ progress }));
      await expect(page.locator('section#bracket h3')).toHaveText([
        'Winners’ bracket',
        'Losers’ bracket',
        'Grand final',
      ]);
      await expect(page.getByTestId('bracket-game')).toHaveCount(games);
      await expect(page.getByTestId('grand-final-note')).toHaveCount(
        progress === 'waiting' || progress === 'none' ? 1 : 0,
      );
      expect(describeViolations((await axeScan(page)).violations)).toEqual([]);
      expect(await checkReflow(page)).toMatchObject({ passed: true });
      await screenshot(page, testInfo, `tournament-double-${progress}`);
    });
  }

  test('the sections stack, each bracket’s rounds are columns from 768px, and the page does not scroll sideways', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    await gotoHydrated(page, consoleGuard, await seedDoubleTournament({ progress: 'waiting' }));
    const headings = await cornersOf(page.locator('section#bracket h3'));
    expect(new Set(headings.map(({ x }) => x)).size).toBe(1);
    expect(headings.map(({ y }) => y)).toEqual(
      [...headings.map(({ y }) => y)].sort((a, b) => a - b),
    );
    expect(new Set(headings.map(({ y }) => y)).size).toBe(3);

    const winners = await cornersOf(
      page.getByRole('region', { name: 'Winners’ bracket rounds' }).locator('section'),
    );
    const losers = await cornersOf(
      page.getByRole('region', { name: 'Losers’ bracket rounds' }).locator('section'),
    );
    if (testInfo.project.name === 'chromium-desktop') {
      expect(new Set(winners.map(({ y }) => y)).size).toBe(1);
      expect(new Set(winners.map(({ x }) => x)).size).toBe(3);
      expect(new Set(losers.map(({ y }) => y)).size).toBe(1);
      expect(new Set(losers.map(({ x }) => x)).size).toBe(4);
    } else {
      expect(new Set([...winners, ...losers].map(({ x }) => x)).size).toBe(1);
      expect(new Set(winners.map(({ y }) => y)).size).toBe(3);
    }
    const width = page.viewportSize()!.width;
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  });

  test('long team names wrap inside their games at 320px', async ({ page, consoleGuard }) => {
    const long = [
      'The Unbelievably Persistent Corpus Christi Beach Volleyball Club',
      'Supercalifragilisticexpialidocious-Dig-Dogs-Of-The-Gulf-Coast',
      'Bravo',
      'Charlie',
      'Delta',
      'Echo',
    ];
    await gotoHydrated(
      page,
      consoleGuard,
      await seedDoubleTournament({ progress: 'deciding', teamNames: long }),
    );
    await page.setViewportSize({ width: 320, height: 800 });
    const boxes = await page.getByTestId('bracket-game').evaluateAll((items) =>
      items.map((item) => {
        const { left, right } = item.getBoundingClientRect();
        return { left, right, overflow: item.scrollWidth - item.clientWidth };
      }),
    );
    expect(boxes).toHaveLength(DOUBLE_GAMES + 1);
    for (const box of boxes) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(320);
      expect(box.overflow).toBeLessThanOrEqual(0);
    }
    expect(await checkReflow(page)).toMatchObject({ passed: true });
    expect(describeViolations((await axeScan(page)).violations)).toEqual([]);
  });
});

const BRACKET_PARTS =
  'section#bracket :is(h2, h3, h4, [data-testid="bracket-scroller"], [data-testid="bracket-game"], [data-testid="grand-final-note"])';

const bracketBoxes = (target: Page) =>
  target.locator(BRACKET_PARTS).evaluateAll((elements) =>
    elements.map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return [x, y + window.scrollY, width, height].map(Math.round);
    }),
  );

async function serverRenderedBoxes(browser: Browser, path: string, viewport: ViewportSize) {
  const bare = await browser.newContext({ javaScriptEnabled: false, viewport });
  try {
    const serverPage = await bare.newPage();
    await serverPage.goto(`${baseURL}${path}`);
    await interLoaded(serverPage);
    return await bracketBoxes(serverPage);
  } finally {
    await bare.close();
  }
}

test.describe('public tournament page: double elimination, layout', () => {
  test('the sections sit where the server render puts them once the page hydrates', async ({
    page,
    browser,
    consoleGuard,
  }) => {
    const path = await seedDoubleTournament({ progress: 'deciding' });
    const server = await serverRenderedBoxes(browser, path, page.viewportSize()!);
    await gotoHydrated(page, consoleGuard, path);
    await interLoaded(page);
    expect(server.length).toBeGreaterThan(20);
    expect(await bracketBoxes(page)).toEqual(server);
  });

  test('the sections sit there too when the browser renders the page from the client shell, with a layout shift below 0.1', async ({
    page,
    browser,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'WebKit records no layout-shift entries');
    const path = await seedDoubleTournament({ progress: 'deciding' });
    const server = await serverRenderedBoxes(browser, path, page.viewportSize()!);
    await answerWithClientShell(page, path);
    await page.addInitScript(() => {
      const watch = window as Window & { e2eShift?: number };
      watch.e2eShift = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
        })[]) {
          if (!entry.hadRecentInput) watch.e2eShift = (watch.e2eShift ?? 0) + entry.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(path, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('tournament-skeleton')).toHaveCount(0);
    await expect(page.locator('section#bracket h3')).toHaveCount(3);
    await interLoaded(page);
    expect(await bracketBoxes(page)).toEqual(server);
    await page.waitForTimeout(SETTLE_AFTER_LOAD_MS);
    expect(
      await page.evaluate(() => (window as Window & { e2eShift?: number }).e2eShift),
    ).toBeLessThan(GOOD_SHIFT);
  });
});

test.describe('Tournament: the management page offline', () => {
  async function openAs(page: Page, role: 'orgAdmin' | 'leagueOrganizer') {
    const user = newUser(role === 'orgAdmin' ? 'Admin' : 'Organizer');
    await signUp(page, user);
    const tenant = await seedTenant({
      name: 'E2E Tournament Offline',
      locations: [{ name: 'North Beach Sand Courts', address: ADDRESS }],
    });
    const publicPath = await seedTournament(tenant, {
      name: 'Gulf Coast Beach Open',
      slug: 'gulf-coast-beach-open',
      locations: ['North Beach Sand Courts'],
      startDate: dateFromToday(30),
      endDate: dateFromToday(31),
      registrationDeadline: OPEN_DEADLINE,
      status: 'draft',
    });
    if (role === 'orgAdmin') {
      await convexRun('testing:addMembership', {
        organizationSlug: tenant.slug,
        email: user.email,
        role,
      });
    } else {
      await convexRun('testing:addLeagueOrganizer', {
        organizationSlug: tenant.slug,
        email: user.email,
        leagueSlugs: [],
        tournamentSlugs: ['gulf-coast-beach-open'],
      });
    }
    return { tenant, path: `/app${publicPath}` };
  }

  // The teams query subscribes with the waitlist, and the seeded tournament is single elimination, so
  // its bracket query subscribes right after. The Home sidebar subscribes to both lists when offline shows it.
  const HELD_QUERIES = [
    'waitlist:listForTournament',
    'teams:listForTournamentOrganizer',
    'tournamentGames:getSetup',
    'organizations:listMine',
    'teams:listMine',
  ];
  const DRAFT_TEAMS_TEXT = 'Teams can register once the tournament is published.';
  const NOT_SAVED_HEADING = "This page isn't saved on this device";
  const NOT_SAVED_TITLE = 'Not saved on this device';
  const SIGNED_IN_BODY =
    "Pages from your account are never kept on this device, so this one needs a connection. It will appear as soon as you're connected, or you can try again.";

  test('an org admin whose waitlist has not answered sees the loading view while online, the not-saved view once offline, then the tournament when the connection returns and the waitlist answers', async ({
    page,
    context,
    isMobile,
  }, testInfo) => {
    const { path } = await openAs(page, 'orgAdmin');
    const held = await holdSubscriptions(page, HELD_QUERIES);
    await page.goto(path);
    const main = page.getByRole('main');
    await expect(main.getByRole('status')).toHaveText('Loading the tournament.');
    await expect.poll(() => held.isHolding()).toBe(true);

    await context.setOffline(true);
    await expect(main.getByRole('heading', { level: 1 })).toHaveText(NOT_SAVED_HEADING);
    await expect(main.locator('p').first()).toHaveText(SIGNED_IN_BODY);
    await expect(main.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', path);
    await expect(main.getByRole('status')).toHaveCount(0);
    await expect(main.locator('[data-slot="skeleton"]')).toHaveCount(0);
    await expect(page).toHaveTitle(`${NOT_SAVED_TITLE} | Omni League`);
    await expect(page.locator('header p')).toHaveText(NOT_SAVED_TITLE);
    if (!isMobile) {
      await expect(
        page
          .locator('div.w-64.bg-sidebar')
          .getByRole('navigation', { name: 'Your account' })
          .getByRole('link'),
      ).toHaveText(['Home', 'Find a program']);
    }
    await expectAccessible(page);
    await screenshot(page, testInfo, 'tournament-waitlist-held-offline-not-saved');

    await context.setOffline(false);
    await expect(main.getByRole('status')).toHaveText('Loading the tournament.');
    held.release();
    await expect(main.getByRole('heading', { level: 1 })).toHaveText('Gulf Coast Beach Open');
    await expect(page).toHaveTitle(/^Gulf Coast Beach Open \| /);
    await expect(main.locator('#teams').getByText(DRAFT_TEAMS_TEXT)).toBeVisible();
    await expect(main.locator('#teams [data-slot="offline-line"]')).toHaveCount(0);
  });

  // The page turns ready once the waitlist answers, and only then does AdminSidebar subscribe its four counts on the held socket.
  const HELD_SEEDS_QUERIES = [
    'tournamentGames:getSetup',
    'leagues:publishedCount',
    'leagues:draftCount',
    'locations:listForAdmin',
    'memberships:staffCount',
  ];
  const SEEDS_LINE = "The seeds and bracket show when you're connected.";

  test('an org admin whose seeds have not answered sees the line in the Seeds and bracket panel offline, then the seeds when the connection returns', async ({
    page,
    context,
  }, testInfo) => {
    const { path } = await openAs(page, 'orgAdmin');
    const held = await holdSubscriptions(page, HELD_SEEDS_QUERIES);
    await page.goto(path);
    const main = page.getByRole('main');
    const bracket = main.locator('#bracket');
    await expect(main.getByRole('heading', { level: 1 })).toHaveText('Gulf Coast Beach Open');
    await expect.poll(() => held.isHolding()).toBe(true);
    await expect(bracket.getByRole('status')).toHaveText('Loading the seeds.');
    const teams = main.locator('#teams');
    await expect(teams.getByText(DRAFT_TEAMS_TEXT)).toBeVisible();

    await context.setOffline(true);
    await expect(bracket.getByRole('heading', { name: 'Seeds and bracket' })).toBeVisible();
    await expect(bracket.locator('[data-slot="offline-line"]')).toHaveText(SEEDS_LINE);
    await expect(teams.getByText(DRAFT_TEAMS_TEXT)).toBeVisible();
    await expect(teams.locator('[data-slot="offline-line"]')).toHaveCount(0);
    await expect(bracket.getByRole('status')).toHaveCount(0);
    await expect(bracket.locator('[data-slot="skeleton"]')).toHaveCount(0);
    await expect(bracket.getByText('No confirmed teams yet')).toHaveCount(0);
    await expect(bracket.locator('#create-bracket')).toHaveCount(0);
    await expect(main.getByRole('heading', { level: 1 })).toHaveText('Gulf Coast Beach Open');
    await expect(main.getByRole('heading', { name: 'Edit details' })).toBeVisible();
    await expect(main.getByRole('heading', { name: NOT_SAVED_HEADING })).toHaveCount(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, 'tournament-seeds-offline-line');

    await context.setOffline(false);
    held.release();
    await expect(bracket.getByText('No confirmed teams yet')).toBeVisible();
    await expect(main.locator('[data-slot="offline-line"]')).toHaveCount(0);
  });

  test('an org admin sees the loading view while online, the not-saved view with the Home sidebar once offline, then the tournament when the socket returns', async ({
    page,
    consoleGuard,
    isMobile,
  }, testInfo) => {
    const { tenant, path } = await openAs(page, 'orgAdmin');
    await walkOfflineManagementPage(
      { page, consoleGuard, testInfo, isMobile },
      {
        path,
        loadingStatus: 'Loading the tournament.',
        loadedHeading: 'Gulf Coast Beach Open',
        ownNavigation: `${tenant.name} admin`,
        key: 'tournament-admin',
      },
    );
  });

  test('a league organizer assigned to the tournament sees the same view and Home sidebar, then their own sidebar', async ({
    page,
    consoleGuard,
    isMobile,
  }, testInfo) => {
    const { tenant, path } = await openAs(page, 'leagueOrganizer');
    await walkOfflineManagementPage(
      { page, consoleGuard, testInfo, isMobile },
      {
        path,
        loadingStatus: 'Loading the tournament.',
        loadedHeading: 'Gulf Coast Beach Open',
        ownNavigation: `${tenant.name} tournaments`,
        key: 'tournament-organizer',
      },
    );
  });
});
