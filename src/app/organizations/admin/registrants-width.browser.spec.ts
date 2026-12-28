import type { Routes } from '@angular/router';
import { setScreen, settleLayout } from '../../core/testing/browser/screen';
import { openAdmin } from './testing/admin-harness';
import {
  CAMP_ROUTES,
  CAMP_URL,
  GET_CAMP,
  LIST_SESSIONS,
  PUBLISHED_CAMP,
  session,
} from './testing/camp-harness';
import { markButtons } from './testing/mark-registrant';
import {
  GET_TRAINING,
  LIST_CLASSES,
  PUBLISHED_TRAINING,
  TRAINING_ROUTES,
  TRAINING_URL,
  trainingClass,
} from './testing/training-harness';

/** The page opens an upcoming date's registrants by itself. */
const PAST = '2026-01-06';

const REGISTRANTS = [
  {
    registrationId: 'r_maya',
    name: 'Maya Ramirez',
    guardian: { name: 'Demo Guardian', email: 'guardian@example.test' },
    payment: { state: 'due' },
  },
  { registrationId: 'r_pat', name: 'Pat Player', payment: { state: 'paid', paidOffline: true } },
];

interface ProgramPage {
  page: string;
  routes: Routes;
  url: string;
  answers: [query: string, answer: unknown][];
  list: string;
  registrants: { query: string; rows: unknown[] };
}

const registeredAt = Date.UTC(2027, 5, 22, 18);

const PAGES: ProgramPage[] = [
  {
    page: 'a camp',
    routes: CAMP_ROUTES,
    url: CAMP_URL,
    answers: [
      [GET_CAMP, PUBLISHED_CAMP],
      [
        LIST_SESSIONS,
        [session({ startDate: PAST, endDate: PAST, priceCents: 15_000, registeredCount: 2 })],
      ],
    ],
    list: '#sessions-list',
    registrants: {
      query: 'campRegistrations:listForSession',
      rows: REGISTRANTS.map((row) => ({ ...row, registeredAt })),
    },
  },
  {
    page: 'a training program',
    routes: TRAINING_ROUTES,
    url: TRAINING_URL,
    answers: [
      [GET_TRAINING, { ...PUBLISHED_TRAINING, seriesPriceCents: 12_000, classPriceCents: 2_000 }],
      [LIST_CLASSES, [trainingClass({ date: PAST, registeredCount: 2 })]],
    ],
    list: '#classes-list',
    registrants: {
      query: 'trainingRegistrations:listForClass',
      rows: REGISTRANTS.map((row) => ({ ...row, kind: 'class', registeredAt })),
    },
  },
];

describe.each(PAGES)('the registrants of $page at 1280px', (program) => {
  it('shows its whole table, with a guardian and a button that marks a price', async () => {
    await setScreen({ width: 1280, height: 800 });
    const o = await openAdmin(program.routes, program.url);
    o.acceptToken();
    await o.flush();
    for (const [query, answer] of program.answers) {
      o.subscription(query)!.emit(answer);
      await o.flush();
    }
    o.page.querySelector<HTMLElement>(`${program.list} button[aria-expanded="false"]`)!.click();
    await o.flush();
    o.subscription(program.registrants.query)!.emit(program.registrants.rows);
    await o.flush();
    await settleLayout();

    const region = o.page.querySelector<HTMLElement>(`${program.list} [role="region"]`)!;
    const [mark] = markButtons(region);
    expect(region.scrollWidth).toBeLessThanOrEqual(region.clientWidth);
    expect(mark.getBoundingClientRect().right).toBeLessThanOrEqual(
      region.getBoundingClientRect().right,
    );
  });
});
