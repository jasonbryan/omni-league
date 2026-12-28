import { type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { expectNoAxeViolations, expectReflow } from '../../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout } from '../../core/testing/browser/screen';
import { PublicCampContent } from '../public-camp/public-camp-content';
import { ADULT_CAMP, JUNIOR_CAMP, WEEK_1 } from '../public-camp/testing/camp-data';
import { PublicLeagueContent } from '../public-league/public-league-content';
import { SUNDAY_4S_VIEW } from '../public-league/testing/league-data';
import { PublicSeasonContent } from '../public-season/public-season-content';
import { SCHEDULE, STANDINGS, SUMMER_2027_VIEW } from '../public-season/testing/season-data';
import { PublicTournamentContent } from '../public-tournament/public-tournament-content';
import { BEACH_OPEN } from '../public-tournament/testing/tournament-data';
import { PublicTrainingContent } from '../public-training/public-training-content';
import { TUESDAY_CLINIC } from '../public-training/testing/training-data';

const NOW = Date.parse('2027-01-20T18:00:00Z');

interface Page {
  readonly component: Type<unknown>;
  readonly inputs: Record<string, unknown>;
}

const LEAGUE: Page = { component: PublicLeagueContent, inputs: { view: SUNDAY_4S_VIEW } };
const SEASON: Page = {
  component: PublicSeasonContent,
  inputs: {
    view: SUMMER_2027_VIEW,
    schedule: { state: 'answered', games: SCHEDULE },
    standings: { state: 'answered', standings: STANDINGS },
    retryHref: '/',
  },
};
const TOURNAMENT: Page = { component: PublicTournamentContent, inputs: { tournament: BEACH_OPEN } };
const CAMP: Page = { component: PublicCampContent, inputs: { camp: JUNIOR_CAMP } };
const SINGLE_CLASSES = {
  ...TUESDAY_CLINIC,
  allowSingleRegistration: true,
  classes: TUESDAY_CLINIC.classes.map((row, index) => ({
    ...row,
    classId: `class_${index}`,
    placesLeft: 12,
  })),
};
const TRAINING: Page = { component: PublicTrainingContent, inputs: { training: SINGLE_CLASSES } };
const ADULT_TRAINING: Page = {
  component: PublicTrainingContent,
  inputs: { training: { ...SINGLE_CLASSES, minimumAge: 18 } },
};

const PAGES: [string, Page][] = [
  ['league', LEAGUE],
  ['season', SEASON],
  ['tournament', TOURNAMENT],
  ['camp', CAMP],
  ['training', TRAINING],
];

async function show({ component, inputs }: Page) {
  const fixture = TestBed.createComponent(component);
  const set = async (values: Record<string, unknown>) => {
    for (const [name, value] of Object.entries(values)) fixture.componentRef.setInput(name, value);
    await fixture.whenStable();
    await settleLayout();
  };
  await set({ now: NOW, ...inputs });
  return { root: fixture.nativeElement as HTMLElement, set };
}

const box = (element: Element | null) => element!.getBoundingClientRect();

const rulesOutsideCards = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>('div, section')].filter((element) => {
    const { borderTopWidth, borderBottomWidth } = getComputedStyle(element);
    return (
      element.closest('[data-slot="card"]') === null &&
      parseFloat(borderTopWidth) + parseFloat(borderBottomWidth) > 0
    );
  });

describe('the public detail pages’ layout in a browser', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

  it.each(PAGES)('the %s page draws one rule, under its header', async (_, page) => {
    await setScreen(DESKTOP);
    const { root } = await show(page);
    const rules = rulesOutsideCards(root);
    expect(rules).toHaveLength(1);
    expect(box(rules[0]).top).toBeGreaterThan(box(root.querySelector('h1')).bottom);
    await expectNoAxeViolations(root);
  });

  it.each(PAGES)('the %s page sets its heading at the same size', async (_, page) => {
    await setScreen(DESKTOP);
    const { root } = await show(page);
    expect(getComputedStyle(root.querySelector('h1')!).fontSize).toBe('36px');
  });

  it.each([
    ['season', SEASON],
    ['tournament', TOURNAMENT],
  ])('on a phone, the %s page keeps the registration card off the rule', async (_, page) => {
    await setScreen(PHONE);
    const { root } = await show(page);
    const [rule] = rulesOutsideCards(root);
    const card = root.querySelector('#registration [data-slot="card"]');
    expect(box(card).top - box(rule).top).toBeGreaterThanOrEqual(24);
  });

  it('lists the seasons in one card, with each status on the right of a desktop', async () => {
    await setScreen(DESKTOP);
    const { root } = await show(LEAGUE);
    const row = root.querySelector('#seasons [data-slot="card"] > ul > li')!;
    expect(box(row.querySelector('[data-row-status]')).left).toBeGreaterThan(
      box(row.querySelector('h3')).right,
    );
  });

  it.each([
    ['session', CAMP, '#sessions li'],
    ['class', TRAINING, '#classes li'],
  ])('on a desktop, puts each %s’s Register beside its details', async (_, page, rows) => {
    await setScreen(DESKTOP);
    const { root } = await show(page);
    const row = root.querySelector(rows)!;
    const register = box(row.querySelector('a[data-slot="button"]'));
    expect(register.left).toBeGreaterThan(box(row.querySelector('h3')).right);
    expect(register.top).toBeLessThan(box(row.querySelector('h3')).bottom + 20);
  });

  it('on a phone, puts Register beside the date of a class for adults', async () => {
    await setScreen(PHONE);
    const { root } = await show(ADULT_TRAINING);
    const row = root.querySelector('#classes li')!;
    const register = box(row.querySelector('a[data-slot="button"]'));
    expect(register.left).toBeGreaterThan(box(row.querySelector('h3')).right);
    expect(box(row).height).toBeLessThan(80);
  });

  it.each([
    ['a phone', PHONE],
    ['a desktop', DESKTOP],
  ])('on %s, a row keeps its height when the registrations arrive', async (_, screen) => {
    await setScreen(screen);
    const camp = await show({ component: PublicCampContent, inputs: { camp: ADULT_CAMP } });
    const session = camp.root.querySelector('#sessions li');
    const sessionHeight = box(session).height;
    await camp.set({ registeredSessionIds: [WEEK_1] });
    expect(session!.querySelector('[data-slot="session-registered"]')).not.toBeNull();
    expect(box(session).height).toBe(sessionHeight);

    const training = await show(TRAINING);
    const row = training.root.querySelector('#classes li');
    const rowHeight = box(row).height;
    await training.set({
      registeredClasses: [{ classId: 'class_0', self: false, minorNames: ['Maya R.'] }],
    });
    expect(row!.querySelector('[data-slot="class-registered"]')).not.toBeNull();
    expect(row!.querySelector('a[data-slot="button"]')).not.toBeNull();
    expect(box(row).height).toBe(rowHeight);
  });

  it.each(PAGES)('the %s page has no horizontal scroll at 320px', async (_, page) => {
    await show(page);
    await expectReflow();
  });
});
