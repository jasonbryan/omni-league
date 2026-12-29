import { userEvent } from 'vitest/browser';
import {
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
  isUncovered,
} from '../../core/testing/browser/accessible';
import {
  DESKTOP,
  PHONE,
  setScreen,
  settleLayout,
  useTouch,
} from '../../core/testing/browser/screen';
import { openAdmin, text } from './testing/admin-harness';
import { buttonNamed } from './testing/press';
import {
  CAMP,
  CAMP_ROUTES,
  CAMP_URL,
  GET_CAMP,
  LIST_SESSIONS,
  session,
} from './testing/camp-harness';
import { setBrowserOnline } from './testing/offline-view';

const SCREENS = [
  ['a phone', PHONE],
  ['a desktop', DESKTOP],
] as const;

const PRICED = session({ priceCents: 12000 });
const WITHOUT_SETTINGS = { ...CAMP, priceLimits: undefined };

let o: Awaited<ReturnType<typeof openAdmin>>;

const EDIT_WEEK = 'Edit Week 1';

async function open(row: unknown = PRICED, camp: unknown = CAMP, opener = EDIT_WEEK) {
  o = await openAdmin(CAMP_ROUTES, CAMP_URL);
  o.acceptToken();
  await o.flush();
  o.subscription(GET_CAMP)!.emit(camp);
  await o.flush();
  o.subscription(LIST_SESSIONS)!.emit([row]);
  await o.flush();
  buttonNamed(o.page, opener)!.click();
  await o.flush();
}

/** The panel while it is open, and the page's notice once the save has closed it. */
const panelOrNotice = (selector: string) => () =>
  document.querySelector<HTMLElement>(selector) ??
  [...o.page.querySelectorAll<HTMLElement>('app-saved-notice')].find(
    (notice) => text(notice) !== '',
  )!;

/** One place on the camp page where a session gets its price. */
interface PricePart {
  name: string;
  /** The button that opens the panel. */
  opener: string;
  panel: string;
  root: () => HTMLElement;
  price: string;
  savingText: string;
  savedText: string;
  /** What the part needs, by field id, before it can be sent. */
  rest: Readonly<Record<string, string>>;
}

const ADD_FORM_VALUES = {
  name: 'Week 2',
  'start-date': '2027-07-12',
  'end-date': '2027-07-16',
  'registration-deadline': '2027-07-08',
  places: '20',
};

const PARTS: PricePart[] = [
  {
    name: 'the price editor of a session',
    opener: EDIT_WEEK,
    panel: '#edit-session',
    root: panelOrNotice('app-session-price-editor'),
    price: 'price-cs_week1',
    savingText: 'Saving…',
    savedText: 'Price saved for Week 1.',
    rest: {},
  },
  {
    name: 'the Add a session form',
    opener: 'Add a session',
    panel: '#add-session',
    root: panelOrNotice('#add-session'),
    price: 'price',
    savingText: 'Adding session…',
    savedText: 'Session added.',
    rest: ADD_FORM_VALUES,
  },
];

afterEach(() => vi.restoreAllMocks());

describe.each(PARTS)('$name in a browser', (part) => {
  const byId = (id: string) => part.root().querySelector<HTMLInputElement>(`[id="${id}"]`)!;
  const input = () => byId(part.price);
  const submitButton = () => part.root().querySelector<HTMLButtonElement>('[type="submit"]')!;

  const openPart = (row?: unknown, camp?: unknown) => open(row, camp, part.opener);

  async function type(value: string) {
    await openPart();
    for (const [id, value] of Object.entries(part.rest)) await userEvent.fill(byId(id), value);
    await userEvent.fill(input(), value);
    await o.flush();
  }

  async function submit(value: string) {
    await type(value);
    submitButton().click();
    await o.flush();
  }

  const STATES: [string, () => Promise<void>][] = [
    [
      'empty',
      async () => {
        await openPart(session());
        expect(input().value).toBe('');
      },
    ],
    ['typed', () => type('150')],
    [
      'invalid',
      async () => {
        await submit('1');
        expect(byId(`${part.price}-error`)).not.toBeNull();
        expect(document.activeElement).toBe(input());
      },
    ],
    [
      'saving',
      async () => {
        await submit('150');
        expect(text(submitButton())).toBe(part.savingText);
      },
    ],
    [
      'saved',
      async () => {
        await submit('150');
        o.convex.calls[0].resolve(null);
        await o.flush();
        await vi.waitFor(() => expect(document.querySelector(part.panel)).toBeNull());
        expect(part.root().textContent).toContain(part.savedText);
      },
    ],
    [
      'failure',
      async () => {
        await submit('150');
        o.convex.calls[0].reject(new Error('network'));
        await o.flush();
        expect(part.root().querySelector('[role="alert"]')).not.toBeNull();
      },
    ],
    [
      'offline',
      async () => {
        await type('150');
        setBrowserOnline(false);
        await o.flush();
        submitButton().click();
        await o.flush();
        expect(part.root().textContent).toContain("You're offline.");
      },
    ],
    [
      'unavailable',
      async () => {
        await openPart(PRICED, WITHOUT_SETTINGS);
        expect(input().disabled).toBe(true);
      },
    ],
  ];

  describe.each(SCREENS)('on %s', (_, screen) => {
    it.each(STATES)('has no accessibility violation: %s', async (_state, show) => {
      await setScreen(screen);
      await show();
      await settleLayout();
      await expectNoAxeViolations(part.root());
    });
  });

  it.each(STATES)('has no horizontal scroll at 320px: %s', async (_state, show) => {
    await setScreen(PHONE);
    await show();
    await expectReflow();
  });

  it('is easy to tap on a touch screen', async () => {
    await useTouch();
    await setScreen(PHONE);
    await openPart();
    await settleLayout();
    expectTouchTargets(part.root());
  });
});

describe('the price editor of a locked session in a browser', () => {
  it.each(SCREENS)('has no accessibility violation on %s', async (_, screen) => {
    await setScreen(screen);
    await open({ ...PRICED, priceLocked: true });
    await settleLayout();
    await expectNoAxeViolations(PARTS[0].root());
    await expectReflow();
  });
});

describe('the Price field of the Add a session form on a phone', () => {
  it('stays above the sticky footer with its description and error when it takes focus', async () => {
    await setScreen({ width: PHONE.width, height: 420 });
    await open(PRICED, CAMP, 'Add a session');
    const form = document.querySelector<HTMLElement>('#add-session')!;
    const body = form.querySelector('[data-slot="form-panel-body"]')!;
    const field = form.querySelector<HTMLInputElement>('#price')!;
    await userEvent.fill(field, '1');
    field.blur();
    await vi.waitFor(() => expect(form.querySelector('#price-error')).not.toBeNull());
    // Leaves only the top of the field on screen, under the footer.
    body.scrollBy(
      0,
      field.getBoundingClientRect().top - (body.getBoundingClientRect().bottom - 20),
    );
    field.focus();
    await settleLayout();
    expect(isUncovered(field)).toBe(true);
    const footerTop = form.querySelector('[data-slot="form-footer"]')!.getBoundingClientRect().top;
    for (const id of ['price-description', 'price-error']) {
      expect(form.querySelector(`#${id}`)!.getBoundingClientRect().bottom, id).toBeLessThanOrEqual(
        footerTop,
      );
    }
  });
});

describe('a save of a late row on a phone', () => {
  it('says so, with Undo, on the screen', async () => {
    await setScreen(PHONE);
    o = await openAdmin(CAMP_ROUTES, CAMP_URL);
    o.acceptToken();
    await o.flush();
    o.subscription(GET_CAMP)!.emit(CAMP);
    await o.flush();
    const weeks = Array.from({ length: 10 }, (_, index) =>
      session({
        campSessionId: `cs_week${index + 1}`,
        name: `Week ${index + 1}`,
        registeredCount: 0,
      }),
    );
    o.subscription(LIST_SESSIONS)!.emit(weeks);
    await o.flush();
    await userEvent.click(buttonNamed(o.page, 'Edit Week 8')!);
    await userEvent.fill(document.querySelector('[id="places-cs_week8"]')!, '25');
    await userEvent.keyboard('{Enter}');
    o.convex.calls[0].resolve({ previousPlaces: 20 });
    await vi.waitFor(() => expect(document.querySelector('#edit-session')).toBeNull());
    await vi.waitFor(() => expect(document.activeElement).toBe(buttonNamed(o.page, 'Edit Week 8')));
    await settleLayout();
    const notice = [...o.page.querySelectorAll('[data-slot="save-status"]')].find(
      (status) => text(status) !== '',
    )!;
    expect(text(notice)).toBe('Places saved for Week 8.Undo');
    const { top, bottom } = notice.querySelector('button')!.getBoundingClientRect();
    expect(top).toBeGreaterThan(0);
    expect(bottom).toBeLessThanOrEqual(PHONE.height);
  });
});
