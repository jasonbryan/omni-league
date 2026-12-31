import { describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import {
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../../core/testing/browser/accessible';
import {
  DESKTOP,
  PHONE,
  setScreen,
  settleLayout,
  useTouch,
} from '../../core/testing/browser/screen';
import { AdminArea } from './admin-area';
import { AdminLeagues } from './admin-leagues';
import {
  adminRoutes,
  COASTAL,
  COASTAL_LOCATIONS,
  GET_ADMIN_CONTEXT,
  LIST_FOR_ADMIN,
  openAdmin,
  text,
} from './testing/admin-harness';

const ROUTES = adminRoutes(AdminArea, [{ path: 'leagues', component: AdminLeagues }]);
const URL = `/app/organizations/${COASTAL.slug}/leagues`;
const [PELICAN, REDFISH] = COASTAL_LOCATIONS.map(({ locationId, name }) => ({ locationId, name }));

const LEAGUES = [
  {
    leagueId: 'lg_7v7',
    name: 'Coed 7v7 Rec',
    slug: 'coed-7v7-rec',
    sport: 'soccer',
    sportName: 'Soccer',
    status: 'published',
    locations: [REDFISH],
    locationNames: [REDFISH.name],
    seasonDates: [],
  },
  {
    leagueId: 'lg_4s',
    name: 'Sunday Reverse Coed 4s',
    slug: 'sunday-reverse-coed-4s',
    sport: 'beachVolleyball',
    sportName: 'Beach volleyball',
    status: 'draft',
    locations: [PELICAN],
    locationNames: [PELICAN.name],
    seasonDates: [],
  },
];

async function open(query = '', { answered = true } = {}) {
  const o = await openAdmin(ROUTES, `${URL}${query}`);
  o.acceptToken();
  o.subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
  await o.flush();
  if (answered) o.subscription('leagues:listForAdmin')!.emit(LEAGUES);
  o.subscription(LIST_FOR_ADMIN)!.emit(COASTAL_LOCATIONS);
  await o.flush();
  await settleLayout();
  const main = document.querySelector<HTMLElement>('main')!;
  const chip = (label: string) =>
    [...main.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Status"] a')].find((a) =>
      text(a)!.startsWith(label),
    )!;
  const root = o.page;
  return { ...o, root, main, chip };
}

const announced = (main: HTMLElement) =>
  text(main.querySelector('app-program-filter-bar p[role="status"]'));

describe('the program filter bar', () => {
  it.each([
    ['a phone', PHONE, true],
    ['a 320px phone', { width: 320, height: 640 }, true],
    ['a desktop', DESKTOP, false],
  ])('does not move the first row when the list arrives on %s', async (_on, screen, touch) => {
    await setScreen(screen);
    if (touch) await useTouch();
    const o = await open('', { answered: false });
    const top = (selector: string) => o.main.querySelector(selector)!.getBoundingClientRect().top;
    const loading = top('section .divide-y > div');
    o.subscription('leagues:listForAdmin')!.emit(LEAGUES);
    await o.flush();
    await settleLayout();
    expect(Math.abs(top('#leagues-list > li') - loading)).toBeLessThanOrEqual(1);
  });

  it('keeps focus on the status chip and on the select used, by keyboard', async () => {
    await setScreen(DESKTOP);
    const o = await open();
    const draft = o.chip('Draft');
    draft.focus();
    await userEvent.keyboard('{Enter}');
    await o.flush();
    expect(draft.getAttribute('aria-current')).toBe('page');
    expect(document.activeElement).toBe(draft);
    expect(announced(o.main)).toBe('Showing 1 league: Draft.');

    const sport = o.main.querySelector<HTMLButtonElement>('#filter-sport')!;
    sport.focus();
    await userEvent.keyboard('{Enter}');
    await o.flush();
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await o.flush();
    await settleLayout();
    await expect.poll(() => text(sport)).toBe('Beach volleyball');
    expect(document.activeElement).toBe(sport);
    expect(announced(o.main)).toBe('Showing 1 league: Draft, Beach volleyball.');
    expect(sport.labels?.[0]?.textContent?.trim()).toBe('Sport');
  });

  it.each([
    ['with filters set', '?status=draft&location=loc_pelican'],
    ['with no match', '?status=in-progress'],
  ])('passes axe, 44px targets, and reflow on a phone %s', async (_state, query) => {
    await setScreen(PHONE);
    await useTouch();
    const o = await open(query);
    await expectNoAxeViolations(o.root);
    expectTouchTargets(o.root);
    await expectReflow();
  });

  it('marks the current status with a light chip, never a solid fill', async () => {
    await setScreen(DESKTOP);
    const o = await open('?status=draft');
    const colour = (element: Element) => getComputedStyle(element).backgroundColor;
    const probe = document.createElement('div');
    o.main.append(probe);
    probe.className = 'bg-accent';
    const accent = colour(probe);
    probe.className = 'bg-primary';
    const primary = colour(probe);
    probe.remove();
    expect(colour(o.chip('Draft'))).toBe(accent);
    expect(accent).not.toBe(primary);
  });
});
