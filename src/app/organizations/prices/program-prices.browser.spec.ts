import { userEvent } from 'vitest/browser';
import {
  expectNoAxeViolations,
  expectReflow,
  isUncovered,
} from '../../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout } from '../../core/testing/browser/screen';
import { text } from '../admin/testing/admin-harness';
import { setBrowserOnline } from '../admin/testing/offline-view';
import { PRICED_PROGRAMS, pricesCard } from './testing/program-prices-harness';

const SCREENS = [
  ['a phone', PHONE],
  ['a desktop', DESKTOP],
] as const;

describe.each(PRICED_PROGRAMS)('the Prices card of a $type in a browser', (program) => {
  const { first, second } = program;
  const PRICED = { ...program.view, [first.key]: 8000 };
  let o: Awaited<ReturnType<typeof program.open>>;
  let card: HTMLElement;

  async function open(view: unknown = PRICED) {
    o = await program.open(view);
    card = pricesCard(o);
  }

  afterEach(() => vi.restoreAllMocks());

  const panel = () => document.querySelector<HTMLElement>('#prices-form');
  /** The panel's controls while it is open, and the card's otherwise. */
  const front = () => panel() ?? card;
  const button = (label: string) =>
    [...front().querySelectorAll('button')].find((each) => text(each)?.startsWith(label))!;
  const part = (id: string) => front().querySelector<HTMLInputElement>(`#edit-${id}`)!;
  const alert = () => front().querySelector<HTMLElement>('[data-slot="alert"]')!;

  async function press(label: string) {
    await userEvent.click(button(label));
    await o.flush();
    await settleLayout();
  }

  async function edit(value: string) {
    await open();
    await press('Edit');
    await userEvent.fill(part(first.id), value);
    await o.flush();
  }

  async function save(value: string, failure?: Error) {
    await edit(value);
    await press('Save');
    if (failure) o.convex.calls[0].reject(failure);
    else {
      o.convex.calls[0].resolve(null);
      await vi.waitFor(() => expect(panel()).toBeNull());
    }
    await o.flush();
  }

  const STATES: [string, () => Promise<void>][] = [
    ['empty', () => open(program.view)],
    ['populated', () => open()],
    ['locked', () => open({ ...PRICED, pricesLocked: true })],
    ['unavailable', () => open({ ...PRICED, pricesAvailable: false, priceLimits: undefined })],
    ['editing', () => edit('90')],
    [
      'invalid',
      async () => {
        await edit('1');
        await press('Save');
        expect(part(`${first.id}-error`)).not.toBeNull();
      },
    ],
    [
      'saving',
      async () => {
        await edit('90');
        await press('Save');
        expect(button('Saving…')).toBeDefined();
      },
    ],
    [
      'saved',
      async () => {
        await save('90');
        expect(button('Undo')).toBeDefined();
      },
    ],
    [
      'failure',
      async () => {
        await save('90', new Error('network'));
        expect(alert().getAttribute('role')).toBe('alert');
      },
    ],
    [
      'offline',
      async () => {
        await edit('90');
        setBrowserOnline(false);
        await o.flush();
        // Playwright waits for an `aria-disabled` button to be enabled before it clicks.
        button('Save').click();
        await o.flush();
        expect(alert().textContent).toContain("You're offline.");
      },
    ],
  ];

  describe.each(SCREENS)('on %s', (_, screen) => {
    it.each(STATES)('has no accessibility violation: %s', async (_state, show) => {
      await setScreen(screen);
      await show();
      await settleLayout();
      await expectNoAxeViolations(front());
    });
  });

  it.each(['empty', 'editing', 'saved'])('has no horizontal scroll at 320px: %s', async (state) => {
    await setScreen(PHONE);
    await STATES.find(([name]) => name === state)![1]();
    await expectReflow();
  });

  it.each([first.id, second.id])(
    'on a phone, keeps Save on screen and the description and error of %s above it',
    async (id) => {
      await setScreen({ width: PHONE.width, height: 420 });
      await open();
      await press('Edit');
      await userEvent.fill(part(id), '1');
      part(id).blur();
      await vi.waitFor(() => expect(part(`${id}-error`)).not.toBeNull());
      // Leaves only the top of the field on screen, under the footer.
      panel()!
        .querySelector('[data-slot="form-panel-body"]')!
        .scrollBy(0, part(id).getBoundingClientRect().top - (innerHeight - 20));
      part(id).focus();
      await settleLayout();
      expect(isUncovered(button('Save'))).toBe(true);
      expect(isUncovered(part(id))).toBe(true);
      const footerTop = front()
        .querySelector('[data-slot="form-footer"]')!
        .getBoundingClientRect().top;
      for (const under of [`${id}-description`, `${id}-error`]) {
        expect(part(under).getBoundingClientRect().bottom, under).toBeLessThanOrEqual(footerTop);
      }
    },
  );
});
