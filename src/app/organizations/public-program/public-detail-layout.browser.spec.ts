import { type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { expectNoAxeViolations, expectReflow } from '../../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout } from '../../core/testing/browser/screen';
import { PublicCampContent } from '../public-camp/public-camp-content';
import { ADULT_CAMP, JUNIOR_CAMP, WEEK_1 } from '../public-camp/testing/camp-data';
import { PublicLeagueContent } from '../public-league/public-league-content';
import { PublicLeagueSkeleton } from '../public-league/public-league-skeleton';
import { SUNDAY_4S_VIEW } from '../public-league/testing/league-data';
import { PublicSeasonContent } from '../public-season/public-season-content';
import { SCHEDULE, STANDINGS, SUMMER_2027_VIEW } from '../public-season/testing/season-data';
import { PublicTournamentContent } from '../public-tournament/public-tournament-content';
import { BEACH_OPEN } from '../public-tournament/testing/tournament-data';
import { PublicTrainingContent } from '../public-training/public-training-content';
import { TUESDAY_CLINIC } from '../public-training/testing/training-data';
import { PublicProgramSkeleton } from './public-program-skeleton';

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
    expect(box(row).height).toBeLessThan(100);
  });

  describe.each([
    ['a phone', PHONE],
    ['a desktop', DESKTOP],
  ])('on %s', (_, screen) => {
    beforeEach(() => setScreen(screen));

    it.each([
      ['nothing due', ADULT_CAMP, { registeredSessionIds: [WEEK_1] }],
      [
        'a payment due',
        ADULT_CAMP,
        { registeredSessionIds: [WEEK_1], paymentDueSessionIds: [WEEK_1] },
      ],
      [
        'a child’s payment due',
        JUNIOR_CAMP,
        {
          registeredMinors: [{ sessionId: WEEK_1, minorName: 'Maya R.' }],
          paymentDueSessionIds: [WEEK_1],
        },
      ],
    ])(
      'a session keeps its height when registrations arrive with %s',
      async (__, camp, registrations) => {
        const { root, set } = await show({ component: PublicCampContent, inputs: { camp } });
        const row = root.querySelector('#sessions li');
        const { height } = box(row);
        await set(registrations);
        expect(row!.querySelector('[data-slot="session-registered"]')).not.toBeNull();
        expect(box(row).height).toBe(height);
      },
    );

    it.each([
      ['for adults', ADULT_TRAINING, { self: true, minorNames: [] }, false],
      ['for adults, payment due,', ADULT_TRAINING, { self: true, minorNames: [] }, true],
      ['that takes children', TRAINING, { self: false, minorNames: ['Maya R.'] }, true],
    ])(
      'a class %s keeps its height when the registrations arrive',
      async (__, page, held, paymentDue) => {
        const { root, set } = await show(page);
        const row = root.querySelector('#classes li');
        const { height } = box(row);
        await set({ registeredClasses: [{ classId: 'class_0', ...held, paymentDue }] });
        expect(row!.querySelector('[data-slot="class-registered"]')).not.toBeNull();
        expect(box(row).height).toBe(height);
      },
    );

    it.each([
      ['camp', CAMP, '#sessions li', '.divide-y > div'],
      ['training', TRAINING, '#classes li', '.divide-y > div'],
    ] as const)(
      'the %s skeleton puts its rows and details where the page does',
      async (type, page, rows, bars) => {
        const fixture = TestBed.createComponent(PublicProgramSkeleton);
        fixture.componentRef.setInput('type', type);
        await fixture.whenStable();
        await settleLayout();
        const skeleton = fixture.nativeElement as HTMLElement;
        const topInCard = (row: Element | null) =>
          box(row).top - box(row!.closest('[data-slot="card"]')).top;
        const reserved = {
          row: box(skeleton.querySelector(bars)).height,
          rowTop: topInCard(skeleton.querySelector(bars)),
          fact: box(skeleton.querySelector('.size-10')).top - box(skeleton.querySelector(bars)).top,
        };
        fixture.destroy();

        const { root } = await show(page);
        const icon = root.querySelector('section[aria-labelledby="details-heading"] .size-10');
        expect(box(root.querySelector(rows)).height).toBeCloseTo(reserved.row, 0);
        expect(topInCard(root.querySelector(rows))).toBeCloseTo(reserved.rowTop, 0);
        if (screen === DESKTOP) {
          expect(box(icon).top - box(root.querySelector(rows)).top).toBeCloseTo(reserved.fact, 0);
        }
      },
    );

    it('the league skeleton gives a season row the height of the page’s', async () => {
      const fixture = TestBed.createComponent(PublicLeagueSkeleton);
      await fixture.whenStable();
      await settleLayout();
      const { height } = box(
        (fixture.nativeElement as HTMLElement).querySelector('.divide-y > div'),
      );
      fixture.destroy();
      const { root } = await show(LEAGUE);
      expect(box(root.querySelector('#seasons [data-slot="card"] > ul > li')).height).toBeCloseTo(
        height,
        0,
      );
    });
  });

  it.each(PAGES)('the %s page has no horizontal scroll at 320px', async (_, page) => {
    await show(page);
    await expectReflow();
  });
});
