import {
  expectEveryControlInTabOrder,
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
import { openOverduePage, OVERDUE_PAGES, type OverdueBills } from './testing/overdue-bills-harness';
import { ONE_OVERDUE } from './testing/payments-harness';

const SEVERAL: OverdueBills = { ...ONE_OVERDUE, count: 24, amountCents: 123_456_789 };

describe.each(OVERDUE_PAGES)('the overdue bills banner on $name', ({ url, answers }) => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  async function openAnswered(overdueBills: OverdueBills) {
    const o = await openOverduePage(url, overdueBills);
    for (const [name, value] of Object.entries(answers)) o.convex.answerEvery(name, value);
    await o.flush();
    await settleLayout();
    return o;
  }
  const stopsOf = (page: HTMLElement) => page.querySelectorAll('main :is(a, button)').length;

  it.each([
    { what: 'one bill', overdueBills: ONE_OVERDUE },
    { what: 'several bills and a long amount', overdueBills: SEVERAL },
    { what: 'no link', overdueBills: { count: 1, amountCents: 1_200 } },
  ])('passes axe, the Tab order, 44px targets, and reflow with $what', async ({ overdueBills }) => {
    await setScreen(PHONE);
    await useTouch();
    const { page } = await openAnswered(overdueBills);
    await expectNoAxeViolations(page);
    expectTouchTargets(page);
    await expectEveryControlInTabOrder(page, stopsOf(page));
    await expectReflow();
  });

  it('passes axe and the Tab order on a desktop', async () => {
    await setScreen(DESKTOP);
    const { page } = await openAnswered(ONE_OVERDUE);
    await expectNoAxeViolations(page);
    await expectEveryControlInTabOrder(page, stopsOf(page));
  });

  it.each([
    { width: 'a phone', screen: PHONE },
    { width: 'a desktop', screen: DESKTOP },
  ])(
    'is there first on $width, and nothing under it moves as the rest arrives',
    async ({ screen }) => {
      await setScreen(screen);
      const o = await openOverduePage(url, ONE_OVERDUE);
      await settleLayout();
      const places = () => {
        const below = [o.h1(), o.page.querySelector('main section')!];
        return [o.banner()!, ...below].map((element) => {
          const { top } = element.getBoundingClientRect();
          return Math.round(top + scrollY);
        });
      };
      const [bannerAt, headingAt] = places();
      expect(headingAt).toBeGreaterThan(bannerAt);
      const first = places();
      for (const [name, value] of Object.entries(answers)) {
        o.convex.answerEvery(name, value);
        await o.flush();
        await settleLayout();
        expect(places(), name).toEqual(first);
      }
    },
  );

  it('moves focus from its link to the heading, in view, when the bill is paid', async () => {
    await setScreen(PHONE);
    const o = await openAnswered(ONE_OVERDUE);
    o.banner()!.querySelector('a')!.focus();
    await o.answerContext(undefined);
    await settleLayout();
    expect(o.banner()).toBeNull();
    expect(document.activeElement).toBe(o.h1());
    const { top, bottom } = o.h1().getBoundingClientRect();
    expect(top).toBeGreaterThanOrEqual(0);
    expect(bottom).toBeLessThanOrEqual(innerHeight);
  });
});
