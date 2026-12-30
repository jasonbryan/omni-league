import { ConvexOfflineError } from '../../core/data/convex';
import { text } from '../admin/testing/admin-harness';
import { notActiveRefusal, pastDueRefusal } from '../admin/testing/billing-pauses';
import { COED, COED_AS_ORGANIZER, GULF } from '../league/testing/league-harness';
import { EMPTY_SEASON, GET_VIEW, openSeason } from './testing/season-harness';

const PUBLISH = 'seasons:publish';
const LIST_MINE = 'organizations:listMine';
const LEAGUE = `/app/organizations/${GULF.slug}/leagues/${COED.slug}`;
const SEASON_MANAGER = { ...COED_AS_ORGANIZER, viewerCanManage: false };
const DRAFT = { ...EMPTY_SEASON, status: 'draft' };

type Opened = Awaited<ReturnType<typeof openSeason>>;

const linksOf = (root: ParentNode) =>
  [...root.querySelectorAll('a')].map((a) => a.getAttribute('href'));
const publishButton = (page: HTMLElement) =>
  page.querySelector<HTMLButtonElement>('#publish-season');
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]')!;
const buttonIn = (root: ParentNode, name: RegExp) =>
  [...root.querySelectorAll<HTMLElement>('button')].find((button) =>
    name.test(text(button) ?? ''),
  )!;

describe('the season page of a manager of that season alone', () => {
  it('names the league as plain text and links to no league page', async () => {
    const { page } = await openSeason(EMPTY_SEASON, { league: SEASON_MANAGER });
    const crumb = page.querySelector('nav[aria-label="Breadcrumb"]')!;
    expect(text(crumb)).toContain('Coed 7v7 Rec');
    expect(linksOf(crumb)).toEqual([`${LEAGUE}/seasons/summer-2027`]);
    expect(linksOf(page.ownerDocument)).not.toContain(LEAGUE);
  });

  it('marks the season as the page in Your seasons, named with its league', async () => {
    const o = await openSeason(EMPTY_SEASON, { league: SEASON_MANAGER });
    o.subscription(LIST_MINE)!.emit([
      {
        name: GULF.name,
        slug: GULF.slug,
        role: 'assigned',
        leagues: [],
        seasons: [
          {
            name: 'Fall 2027',
            slug: 'fall-2027',
            leagueName: 'Sunday 4s',
            leagueSlug: 'sunday-4s',
          },
          {
            name: 'Summer 2027',
            slug: 'summer-2027',
            leagueName: 'Coed 7v7 Rec',
            leagueSlug: COED.slug,
          },
        ],
      },
    ]);
    await o.flush();
    const list = o.page.querySelector('ul[aria-label="Your seasons"]')!;
    expect(
      [...list.querySelectorAll('a')].map((a) => [text(a), a.getAttribute('aria-current')]),
    ).toEqual([
      ['Fall 2027 · Sunday 4s', null],
      ['Summer 2027 · Coed 7v7 Rec', 'page'],
    ]);
    expect(o.page.querySelector('ul[aria-label="Your leagues"]')).toBeNull();
  });
});

describe('Publish season', () => {
  let o: Opened;

  async function press(league: object = SEASON_MANAGER) {
    o = await openSeason(DRAFT, { league });
    publishButton(o.page)!.click();
    await o.flush();
    expect(text(dialog())).toContain('Publish Summer 2027?');
  }

  const publishCalls = () => o.convex.calls.filter(({ name }) => name === PUBLISH);

  const confirm = async () => {
    buttonIn(dialog(), /^Publish season$/).click();
    await o.flush();
  };

  it('publishes a draft season of a published league, and says so in a status that takes focus', async () => {
    await press();
    await confirm();
    const [call] = publishCalls();
    expect(call.args).toEqual({ seasonId: 'se_summer27' });
    expect(text(dialog())).toContain('Publishing…');
    o.subscription(GET_VIEW)!.emit({ ...DRAFT, status: 'published', league: SEASON_MANAGER });
    call.resolve(null);
    await o.flush();
    const status = o.page.querySelector<HTMLElement>('main [role="status"][data-slot="alert"]')!;
    expect(text(status)).toContain('Summer 2027 is published.');
    expect(document.activeElement).toBe(status);
    expect(linksOf(status)).toEqual([
      `/organizations/${GULF.slug}/leagues/${COED.slug}/seasons/summer-2027`,
    ]);
    expect(publishButton(o.page)).toBeNull();
  });

  it('puts focus back on the button after Cancel, and publishes nothing', async () => {
    await press();
    buttonIn(dialog(), /^Cancel$/).click();
    await o.flush();
    expect(document.activeElement).toBe(publishButton(o.page));
    expect(publishCalls()).toEqual([]);
  });

  it.each([
    ['Stripe is not active', notActiveRefusal(null), 'Stripe'],
    ['a platform bill is past due', pastDueRefusal(), 'bill'],
    ['the connection is lost', new ConvexOfflineError(), 'still a draft'],
  ])('keeps the season a draft and says why when %s', async (_name, refusal, words) => {
    await press();
    await confirm();
    publishCalls()[0].reject(refusal);
    await o.flush();
    expect(text(dialog().querySelector('[role="alert"]'))).toContain(words);
    expect(publishButton(o.page)).not.toBeNull();
  });

  it('is not offered for a published season', async () => {
    o = await openSeason(EMPTY_SEASON, { league: SEASON_MANAGER });
    expect(publishButton(o.page)).toBeNull();
    expect(o.page.querySelector('[data-slot="league-draft"]')).toBeNull();
  });

  it.each([
    ['the season’s manager', SEASON_MANAGER, 'Ask an owner or admin.', []],
    ['the league’s manager', COED_AS_ORGANIZER, 'Ask an owner or admin.', []],
    [
      'an admin',
      { ...COED, role: 'admin' },
      'Publish Coed 7v7 Rec in Leagues.',
      [`/app/organizations/${GULF.slug}/leagues`],
    ],
  ])(
    'gives way to a line while the league is a draft, for %s',
    async (_name, league, ask, links) => {
      o = await openSeason(DRAFT, { league: { ...league, status: 'draft' } });
      expect(publishButton(o.page)).toBeNull();
      const line = o.page.querySelector('[data-slot="league-draft"]')!;
      expect(text(line)).toBe(`The league must be published first. ${ask}`);
      expect(linksOf(line)).toEqual(links);
    },
  );
});
