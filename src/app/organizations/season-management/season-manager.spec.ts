import { ConvexOfflineError } from '../../core/data/convex';
import { text } from '../admin/testing/admin-harness';
import { notActiveRefusal, pastDueRefusal } from '../admin/testing/billing-pauses';
import { COED, COED_AS_ORGANIZER, GULF } from '../league/testing/league-harness';
import { EMPTY_SEASON, GET_VIEW, openSeason } from './testing/season-harness';

const PUBLISH = 'seasons:publish';
const LIST_MINE = 'organizations:listMine';
const LEAGUE = `/app/organizations/${GULF.slug}/leagues/${COED.slug}`;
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

describe('the season page of the league’s manager', () => {
  it('links the breadcrumb to the league, and marks the league in Your leagues', async () => {
    const o = await openSeason(EMPTY_SEASON, { league: COED_AS_ORGANIZER });
    const crumb = o.page.querySelector('nav[aria-label="Breadcrumb"]')!;
    expect(linksOf(crumb)).toEqual([LEAGUE, `${LEAGUE}/seasons/summer-2027`]);
    o.subscription(LIST_MINE)!.emit([
      {
        name: GULF.name,
        slug: GULF.slug,
        role: 'assigned',
        leagues: [
          { name: COED.name, slug: COED.slug },
          { name: 'Sunday 4s', slug: 'sunday-4s' },
        ],
      },
    ]);
    await o.flush();
    const list = o.page.querySelector('ul[aria-label="Your leagues"]')!;
    expect(
      [...list.querySelectorAll('a')].map((a) => [text(a), a.getAttribute('aria-current')]),
    ).toEqual([
      [COED.name, 'true'],
      ['Sunday 4s', null],
    ]);
  });
});

describe('Publish season', () => {
  let o: Opened;

  async function press(league: object = COED_AS_ORGANIZER) {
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
    o.subscription(GET_VIEW)!.emit({ ...DRAFT, status: 'published', league: COED_AS_ORGANIZER });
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
    o = await openSeason(EMPTY_SEASON, { league: COED_AS_ORGANIZER });
    expect(publishButton(o.page)).toBeNull();
    expect(o.page.querySelector('[data-slot="league-draft"]')).toBeNull();
  });

  it.each([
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
