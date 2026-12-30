import { MAX_COACH_NAME_LENGTH, MAX_PROGRAM_COACHES } from '../../../../convex/lib/coachInput';
import {
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../../core/testing/browser/accessible';
import { openScreen } from '../../core/testing/browser/open-screen';
import { setScreen, useTouch } from '../../core/testing/browser/screen';
import { screenNamed } from '../../testing/screens/screen-list';
import { campQueryResults, JUNIOR_CAMP } from '../public-camp/testing/camp-data';
import { trainingQueryResults, TUESDAY_CLINIC } from '../public-training/testing/training-data';
import { GULF_COAST, queryResults } from '../testing/pages';

const NARROW = { width: 320, height: 640 };
const NAMES = Array.from({ length: MAX_PROGRAM_COACHES }, (_, at) =>
  `${at}${'Bartholomewmontgomeryfitzgerald'.repeat(4)}`.slice(0, MAX_COACH_NAME_LENGTH),
);
const ROWS = NAMES.map((name, at) => ({ programCoachId: `pc_${at}`, name }));

const CAMP_ROW = {
  name: JUNIOR_CAMP.name,
  slug: JUNIOR_CAMP.slug,
  sportName: JUNIOR_CAMP.sportName,
  coachNames: NAMES,
  minimumAge: 9,
  maximumAge: 14,
  locationNames: [],
  lastSessionEndDate: '2027-07-09',
  sessions: [JUNIOR_CAMP.sessions[0]],
};
const TRAINING_ROW = {
  name: TUESDAY_CLINIC.name,
  slug: TUESDAY_CLINIC.slug,
  sportName: TUESDAY_CLINIC.sportName,
  coachNames: NAMES,
  locationNames: [],
  weekday: 2,
  startTime: '18:00',
  endTime: '19:00',
  firstDate: '2027-02-02',
  registrationDeadline: '2027-02-01',
  weeks: 3,
  lastClassDate: '2027-02-16',
};

const managed = (name: string) => {
  const screen = screenNamed(name);
  return {
    ...screen,
    answers: { ...screen.answers, 'programCoaches:listForManagement': ROWS },
  };
};

const PAGES = [
  { page: 'the camp management page', screen: managed('the camp management page') },
  { page: 'the training management page', screen: managed('the training management page') },
  {
    page: 'the public camp page',
    screen: {
      ...screenNamed('the camp page'),
      signedIn: false,
      answers: campQueryResults({ ...JUNIOR_CAMP, coachNames: NAMES }),
    },
  },
  {
    page: 'the public training page',
    screen: {
      ...screenNamed('the training page'),
      answers: trainingQueryResults({ ...TUESDAY_CLINIC, coachNames: NAMES }),
    },
  },
  {
    page: 'the organization page',
    screen: {
      url: `/organizations/${GULF_COAST.slug}`,
      today: '2027-01-15',
      answers: queryResults({ ...GULF_COAST, camps: [CAMP_ROW], training: [TRAINING_ROW] }),
    },
  },
];

describe('the most coaches a program takes, each with the longest name, at 320px', () => {
  it.each(PAGES)(
    '$page shows every name with no sideways scroll, and passes axe',
    async (given) => {
      await setScreen(NARROW);
      await useTouch();
      const root = await openScreen(given.screen);
      for (const name of NAMES) expect(root.textContent).toContain(name);
      await expectReflow();
      await expectNoAxeViolations(root);
      expectTouchTargets(root);
    },
  );
});
