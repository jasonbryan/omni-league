import { expectBar } from '../../shell/testing/bar-title';
import { COASTAL, forbiddenError, openAdmin, text } from './testing/admin-harness';
import {
  AS_COACH,
  AS_ORGANIZER,
  CAMP_ROUTES,
  CAMP_URL,
  CAMPS_BASE,
  GET_CAMP,
  LIST_COACHES,
  LIST_MINE,
  LIST_SESSIONS,
  session,
} from './testing/camp-harness';
import { setBrowserOnline } from './testing/offline-view';
import {
  GET_TRAINING,
  LIST_CLASSES,
  SCHEDULED_AS_COACH,
  SCHEDULED_AS_ORGANIZER,
  TRAINING_ROUTES,
  TRAINING_URL,
  trainingClass,
} from './testing/training-harness';

const JOINED = Date.UTC(2026, 10, 1, 18);
const GUARDIAN = { name: 'Demo Guardian', email: 'guardian@example.test' };
const GUARDIAN_LINE = 'Guardian: Demo Guardian, guardian@example.test';
const MAYA = { name: 'Maya R.', guardian: GUARDIAN, registeredAt: JOINED };
const PAT = { name: 'Pat Player', guardian: GUARDIAN, requestedAt: JOINED };
const COACHES = [{ programCoachId: 'pc_sam', name: 'Sam Ortiz' }];
/** As the query answers a coach: no price, and nothing on whether one is locked. */
const forCoach = (row: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(row).filter(([field]) => field !== 'priceLocked'));

const CAMP_LISTS = {
  [LIST_COACHES]: COACHES,
  'campRegistrations:listForSession': [{ registrationId: 'cr_maya', ...MAYA }],
  'campWaitlist:listForSession': [{ campWaitlistEntryId: 'cw_pat', ...PAT }],
};
const CAMP_ROWS = [
  forCoach(session({ registeredCount: 1, waitlistCount: 1 })),
  forCoach(session({ campSessionId: 'cs_week2', name: 'Week 2' })),
];
const TRAINING_LISTS = {
  [LIST_COACHES]: COACHES,
  'trainingRegistrations:listForClass': [{ registrationId: 'tr_maya', kind: 'series', ...MAYA }],
  'trainingWaitlist:listForTraining': [
    { trainingWaitlistEntryId: 'tw_pat', canPromote: true, hasPlace: true, ...PAT },
  ],
};
const TRAINING_ROWS = [
  trainingClass({ registeredCount: 1 }),
  trainingClass({ trainingClassId: 'tc_2', date: '2027-01-12' }),
  trainingClass({ trainingClassId: 'tc_3', date: '2027-01-19', status: 'cancelled' }),
];
const PUBLISHED = { status: 'published', waitlistCount: 1 };

const CONTROLS =
  /Add|Edit|Delete|Cancel|Restore|Publish\b|Price|Promote|Mark paid|Remove|Rename|Give access|Change|Schedule classes/;

describe('the management pages as a coach sees them', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;

  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 15, 12) }));
  afterEach(() => {
    vi.useRealTimers();
    setBrowserOnline(true);
  });

  async function answer(lists: Record<string, unknown>) {
    for (const [name, result] of Object.entries(lists)) {
      for (const subscription of o.convex.activeSubscriptions) {
        if (subscription.name === name) subscription.emit(result);
      }
      await o.flush();
    }
  }

  async function openCamp(camp: object = AS_COACH, rows: unknown[] = CAMP_ROWS) {
    o = await openAdmin(CAMP_ROUTES, CAMP_URL);
    o.acceptToken();
    await o.flush();
    await answer({ [GET_CAMP]: camp });
    await answer({ [LIST_SESSIONS]: rows, ...CAMP_LISTS });
  }

  async function openTraining(training: object = SCHEDULED_AS_COACH, rows = TRAINING_ROWS) {
    o = await openAdmin(TRAINING_ROUTES, TRAINING_URL);
    o.acceptToken();
    await o.flush();
    await answer({ [GET_TRAINING]: { ...training, ...PUBLISHED } });
    await answer({ [LIST_CLASSES]: rows, ...TRAINING_LISTS });
  }

  const main = () => o.page.querySelector('main')!;
  const buttons = () => [...main().querySelectorAll('button')].map(text);
  const headersOf = (table: string) =>
    [...main().querySelectorAll(`[aria-label^="${table}"] th[scope="col"]`)].map(text);

  it('a camp: its sessions, who is registered and waiting, its coaches, and no control or payment', async () => {
    await openCamp();
    expect(buttons()).toEqual([
      '1 of 20 registered (1 waiting) in Week 1',
      '0 of 20 registered in Week 2',
    ]);
    expect(headersOf('Registrants of')).toEqual(['Name', 'Registered']);
    expect(headersOf('Waitlist of')).not.toContain('Promote');
    expect(text(main())).toContain(`Maya R. ${GUARDIAN_LINE}`);
    expect(text(main())).toContain(`Pat Player ${GUARDIAN_LINE}`);
    expect(text(main().querySelector('#coaches-list'))).toBe('Sam Ortiz');
    expect(text(main())).not.toMatch(CONTROLS);
    expect(text(main())).not.toMatch(/Payment|Free|\$|No place is free/);
  });

  it('a training program: its classes, who is registered and waiting, its coaches, and no control or payment', async () => {
    await openTraining();
    expect(buttons()).toEqual([
      '1 of 12 registered in Tue, Jan 5, 2027',
      '0 of 12 registered in Tue, Jan 12, 2027',
    ]);
    expect(headersOf('Registrants of')).toEqual(['Name', 'Registered for', 'Registered']);
    expect(headersOf('Waitlist of')).not.toContain('Promote');
    expect(main().querySelector('[data-slot="promote-hint"]')).toBeNull();
    expect(text(main())).toContain(`Maya R. ${GUARDIAN_LINE}`);
    expect(text(main())).toContain(`Pat Player ${GUARDIAN_LINE}`);
    // The class that is off keeps its badge.
    const withoutBadge = text(main())!.replace('Cancelled', '');
    expect(withoutBadge).not.toMatch(CONTROLS);
    expect(withoutBadge).not.toMatch(/Payment|\$|Has registrations/);
  });

  it('a draft camp is marked Draft, and nothing says to publish it', async () => {
    await openCamp();
    expect(text(main().querySelector('h1 + div [data-slot="badge"]'))).toBe('Draft');
    expect(text(main())).toContain('This camp is a draft Only your staff can see it.');
  });

  it('empty: a camp with no sessions and a training program with no classes say who can add them', async () => {
    await openCamp(AS_COACH, []);
    expect(text(main())).toContain('No sessions yet An admin or manager can add them.');
    expect(buttons()).toEqual([]);
  });

  it('empty: a training program with no classes says who can schedule them', async () => {
    await openTraining(SCHEDULED_AS_COACH, []);
    expect(text(main())).toContain('No classes yet An admin or manager can schedule them.');
    expect(buttons()).toEqual([]);
  });

  it('empty: nobody registered or waiting is one line each, with no button', async () => {
    await openCamp(AS_COACH, [forCoach(session())]);
    main().querySelector<HTMLButtonElement>('#sessions-list button')!.click();
    await o.flush();
    await answer({
      'campRegistrations:listForSession': [],
      'campWaitlist:listForSession': [],
    });
    expect(text(main().querySelector('[data-slot="registrants-empty"]'))).toBe(
      'No one has registered yet.',
    );
    expect(text(main().querySelector('[data-slot="waitlist-empty"]'))).toBe('No one is waiting.');
    expect(buttons()).toEqual(['0 of 20 registered in Week 1']);
  });

  it('the page gives way to the no-access view when the access ends while it is open', async () => {
    await openCamp();
    o.subscription(GET_CAMP)!.fail(forbiddenError());
    await o.flush();
    expect(text(main().querySelector('h1'))).toBe('You can’t manage this camp');
    expectBar(o.page, 'No access');
    expect(o.page.textContent).not.toContain('Maya R.');
  });

  it('the open page of a training program gives way in the same way', async () => {
    await openTraining();
    o.subscription(GET_TRAINING)!.fail(forbiddenError());
    await o.flush();
    expect(text(main().querySelector('h1'))).toBe('You can’t manage this training program');
    expect(o.page.textContent).not.toContain('Maya R.');
  });

  it('the breadcrumb leads to Your organizations, and the sidebar says Coach and lists what they coach', async () => {
    await openCamp();
    await answer({
      [LIST_MINE]: [
        {
          ...{ name: COASTAL.name, slug: COASTAL.slug, role: 'assigned', leagues: [] },
          camps: [
            { name: 'Junior Beach Volleyball Camp', slug: AS_COACH.slug, coached: true },
            { name: 'Summer Camp', slug: 'summer-camp', coached: true },
          ],
        },
      ],
    });
    const crumbs = main().querySelectorAll('nav[aria-label="Breadcrumb"] a');
    expect(text(crumbs[0])).toBe('Your organizations');
    const nav = o.page.querySelector('nav[aria-label="Coastal Bend Rec Club camps"]')!;
    expect(text(nav.querySelector('a[href="/app"]'))).toContain('Coach');
    expect(
      [...nav.querySelectorAll('ul[aria-label="Your camps"] a')].map((a) => a.getAttribute('href')),
    ).toEqual([CAMP_URL, `${CAMPS_BASE}/summer-camp`]);
  });

  describe('someone who manages the program and coaches it', () => {
    it('gets the manager’s controls of the camp', async () => {
      await openCamp(AS_ORGANIZER, [session({ registeredCount: 1, waitlistCount: 1 })]);
      expect(buttons()).toEqual([
        'Publish',
        'Add a session',
        '1 of 20 registered (1 waiting) in Week 1',
        'Edit Week 1',
        'Promote Pat Player',
      ]);
      expect(text(main().querySelector('#coaches-list'))).toBe('Sam Ortiz');
      expect(text(o.page.querySelector('app-league-sidebar a[href="/app"]'))).toContain('Manager');
    });

    it('gets the manager’s controls of the training program', async () => {
      await openTraining(SCHEDULED_AS_ORGANIZER);
      expect(buttons()).toEqual(
        expect.arrayContaining([
          'Edit prices',
          'Change places for every class',
          'Promote Pat Player',
        ]),
      );
    });
  });
});
