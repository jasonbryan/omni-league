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

async function open(row: unknown = PRICED, camp: unknown = CAMP) {
  o = await openAdmin(CAMP_ROUTES, CAMP_URL);
  o.acceptToken();
  await o.flush();
  o.subscription(GET_CAMP)!.emit(camp);
  await o.flush();
  o.subscription(LIST_SESSIONS)!.emit([row]);
  await o.flush();
}

/** One place on the camp page where a session gets its price. */
interface PricePart {
  name: string;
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
    root: () => o.page.querySelector<HTMLElement>('app-session-price-editor')!,
    price: 'price-cs_week1',
    savingText: 'Saving…',
    savedText: 'Price saved.',
    rest: {},
  },
  {
    name: 'the Add a session form',
    root: () => o.page.querySelector<HTMLElement>('#add-session')!,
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

  async function type(value: string) {
    await open();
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
        await open(session());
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
        await open(PRICED, WITHOUT_SETTINGS);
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
    await open();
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
    await open();
    const form = o.page.querySelector<HTMLElement>('#add-session')!;
    const field = form.querySelector<HTMLInputElement>('#price')!;
    await userEvent.fill(field, '1');
    field.blur();
    await vi.waitFor(() => expect(form.querySelector('#price-error')).not.toBeNull());
    // Leaves only the top of the field on screen, under the footer.
    scrollBy(0, field.getBoundingClientRect().top - (innerHeight - 20));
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
