import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { expectNoAxeViolations, expectReflow } from '../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout, useTouch } from '../core/testing/browser/screen';
import { PublicCampContent } from './public-camp/public-camp-content';
import { JUNIOR_CAMP, WEEK_1, at as campDay } from './public-camp/testing/camp-data';
import { PublicTrainingContent } from './public-training/public-training-content';
import { TUESDAY_CLINIC, at as trainingDay } from './public-training/testing/training-data';

const CLASS = 'class_1';

interface Page {
  name: string;
  component: Type<unknown>;
  /** As a signed-in viewer sees it before their own registrations arrive. */
  loaded: Record<string, unknown>;
  registered: (self: boolean, minorNames: string[], paymentDue: boolean) => Record<string, unknown>;
  line: string;
}

const training = {
  ...TUESDAY_CLINIC,
  ...{ seriesPriceCents: 12000, classPriceCents: 2000, allowSingleRegistration: true },
  minimumAge: undefined,
  classes: TUESDAY_CLINIC.classes.map((row, index) => ({
    ...row,
    classId: index === 0 ? CLASS : `other_${index}`,
    placesLeft: 5,
  })),
};

const PAGES: Page[] = [
  {
    name: 'a camp session',
    component: PublicCampContent,
    loaded: {
      camp: {
        ...JUNIOR_CAMP,
        maximumAge: 30,
        sessions: JUNIOR_CAMP.sessions.map((session) => ({ ...session, priceCents: 15000 })),
      },
      now: campDay('2027-06-01'),
    },
    registered: (self, minorNames, paymentDue) => ({
      registeredSessionIds: self ? [WEEK_1] : [],
      registeredMinors: minorNames.map((minorName) => ({ sessionId: WEEK_1, minorName })),
      paymentDueSessionIds: paymentDue ? [WEEK_1] : [],
    }),
    line: '[data-slot="session-registered"]',
  },
  {
    name: 'a training series',
    component: PublicTrainingContent,
    loaded: { training, now: trainingDay('2027-01-20') },
    registered: (self, registeredMinors, seriesPaymentDue) => ({
      ...{ registeredSelf: self, registeredMinors, seriesPaymentDue },
    }),
    line: '[data-slot="series-registered"]',
  },
  {
    name: 'a training class',
    component: PublicTrainingContent,
    loaded: { training, now: trainingDay('2027-01-20') },
    registered: (self, minorNames, paymentDue) => ({
      registeredClasses: [{ classId: CLASS, self, minorNames, paymentDue }],
    }),
    line: '[data-slot="class-registered"]',
  },
];

const SCREENS = [
  { screen: 'a phone', size: PHONE, touch: false },
  { screen: 'a touch phone', size: PHONE, touch: true },
  { screen: 'a desktop', size: DESKTOP, touch: false },
];

const ONE_PERSON: [string, boolean, string[]][] = [
  ['the viewer', true, []],
  ['a minor', false, ['Maya R.']],
];
const HELD: typeof ONE_PERSON = [...ONE_PERSON, ['the viewer and a minor', true, ['Maya R.']]];

describe.each(PAGES)('the registered line of $name in a browser', (page) => {
  function render() {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(page.component);
    const set = (values: Record<string, unknown>) => {
      for (const [name, value] of Object.entries(values)) {
        fixture.componentRef.setInput(name, value);
      }
      fixture.detectChanges();
    };
    set(page.loaded);
    const root = fixture.nativeElement as HTMLElement;
    /** Every row of the lists of sessions or classes, and of the details. */
    const boxes = () =>
      [...root.querySelectorAll('li, dl > div')].map((row) => {
        const { top, height } = row.getBoundingClientRect();
        return { top, height };
      });
    return { root, set, boxes };
  }

  describe.each(SCREENS)('on $screen', ({ size, touch }) => {
    beforeEach(async () => {
      await setScreen(size);
      if (touch) await useTouch();
    });

    /** The rows before and after the line arrives. */
    async function arrival(self: boolean, minorNames: string[], paymentDue: boolean) {
      const { root, set, boxes } = render();
      await settleLayout();
      const before = boxes();
      set(page.registered(self, minorNames, paymentDue));
      await settleLayout();
      expect(root.querySelector(page.line)).not.toBeNull();
      expect(root.querySelectorAll(`${page.line} a`)).toHaveLength(paymentDue ? 1 : 0);
      return { before, after: boxes() };
    }

    it.each(HELD)('moves no row when it arrives for %s', async (_, self, minorNames) => {
      const { before, after } = await arrival(self, minorNames, true);
      expect(after.map(({ top }) => top)).toEqual(before.map(({ top }) => top));
    });

    it.each(ONE_PERSON)('fits the room kept for it for %s', async (_, self, minorNames) => {
      const { before, after } = await arrival(self, minorNames, true);
      expect(after).toEqual(before);
    });

    it('fits the room kept for it with no payment due', async () => {
      const { before, after } = await arrival(false, ['Maya R.'], false);
      expect(after).toEqual(before);
    });

    it.each(HELD)('has no accessibility violation for %s', async (_, self, minorNames) => {
      const { root, set } = render();
      set(page.registered(self, minorNames, true));
      await settleLayout();
      await expectNoAxeViolations(root);
      await expectReflow();
    });
  });
});
