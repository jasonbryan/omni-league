import { ConvexError } from 'convex/values';
import { text } from '../admin/testing/admin-harness';
import { setBrowserOnline } from '../admin/testing/offline-view';
import { SCHEDULED_TRAINING, TRAINING } from '../admin/testing/training-harness';
import {
  emitTraining,
  openTraining,
  PRICED_PROGRAMS,
  pricesCard,
} from './testing/program-prices-harness';

const UNAVAILABLE = "Payment settings aren't ready, so prices can't be set yet. Try again later.";
const locked = () => new ConvexError({ code: 'prices_locked' });

type Opened = Awaited<ReturnType<typeof openTraining>>;

let o: Opened;
let card: HTMLElement;

const showPage = (opened: Opened) => {
  o = opened;
  card = pricesCard(opened);
};
const rows = () => [...card.querySelectorAll('dl > div')].map((row) => [...row.children].map(text));
const note = () => text(card.querySelector('[data-testid="prices-note"]')) ?? null;
const panel = () => document.querySelector<HTMLElement>('#prices-form');
/** The panel's controls while it is open, and the card's otherwise. */
const front = () => panel() ?? card;
const button = (label: string) =>
  [...front().querySelectorAll('button')].find((each) => text(each)?.startsWith(label));
const field = (id: string) => front().querySelector<HTMLInputElement>(`#edit-${id}`);
const error = (id: string) => text(front().querySelector(`#edit-${id}-error`)) ?? null;
const alert = () => front().querySelector<HTMLElement>('[data-slot="alert"]');
const calls = () => o.convex.calls.map((call) => [call.name, call.args]);

async function press(label: string) {
  button(label)!.click();
  await o.flush();
}

async function type(id: string, value: string) {
  field(id)!.value = value;
  field(id)!.dispatchEvent(new Event('input'));
  await o.flush();
}

async function answer(call: number, failure?: Error) {
  if (failure) o.convex.calls[call].reject(failure);
  else o.convex.calls[call].resolve(null);
  await o.flush();
}

afterEach(() => vi.restoreAllMocks());

describe.each(PRICED_PROGRAMS)('the Prices card of a $type', (program) => {
  const { first, second } = program;
  const priced = (firstCents: number, secondCents = 0) => ({
    ...program.view,
    [first.key]: firstCents,
    [second.key]: secondCents,
  });
  const sent = (prices: [number, number], expected: [number, number]) => [
    program.setPrices,
    {
      ...program.target,
      [first.key]: prices[0],
      [second.key]: prices[1],
      expected: { [first.key]: expected[0], [second.key]: expected[1] },
    },
  ];
  const open = async (view: unknown = priced(8000)) => showPage(await program.open(view));
  const show = (view: unknown) => program.emit(o, view);

  /** Saves $90.00 over $80.00, as the server and the live query answer it. */
  async function saved() {
    await open();
    await press('Edit');
    await type(first.id, '90');
    await press('Save');
    await show(priced(9000));
    await answer(0);
  }

  it('shows each price or None, and calls one with neither free', async () => {
    await open();
    expect(rows()).toEqual([
      [first.label, '$80.00'],
      [second.label, 'None'],
    ]);
    expect(card.querySelector('[data-slot="badge"]')).toBeNull();
    await show(program.view);
    expect(rows().map(([, amount]) => amount)).toEqual(['None', 'None']);
    expect(text(card.querySelector('[data-slot="badge"]'))).toBe(program.freeText);
  });

  it('locked and unavailable: the prices, why, and no Edit', async () => {
    await open({ ...priced(8000), pricesLocked: true });
    expect(note()).toBe(program.lockedNote);
    expect(card.querySelector('button')).toBeNull();
    await show({ ...priced(8000), pricesAvailable: false, priceLimits: undefined });
    expect(rows()[0]).toEqual([first.label, '$80.00']);
    expect(note()).toBe(UNAVAILABLE);
    expect(card.querySelector('button')).toBeNull();
  });

  it('the form names each minimum and what a free one costs the organization', async () => {
    await open();
    await press('Edit');
    expect(document.activeElement).toBe(field(first.id));
    expect(panel()!.querySelector('form')).not.toBeNull();
    expect(card.querySelector('form')).toBeNull();
    expect(rows()[0]).toEqual([first.label, '$80.00']);
    expect(text(front().querySelector(`label[for="edit-${first.id}"]`))).toBe(
      `${first.label} (USD)`,
    );
    expect(
      [first, second].map(({ id }) => text(front().querySelector(`#edit-${id}-description`))),
    ).toEqual(program.minimums.map((minimum) => `Blank for none, or at least ${minimum}.`));
    expect(text(front().querySelector('#edit-prices-hint'))).toBe(program.freeHint);
  });

  it('a price under its minimum shows under its field, focused, and sends nothing', async () => {
    await open();
    await press('Edit');
    await type(second.id, '1');
    await press('Save');
    expect(error(second.id)).toBe(
      `Use $0 for no ${second.label.toLowerCase()}, or at least $2.50.`,
    );
    expect(document.activeElement).toBe(field(second.id));
    expect(calls()).toEqual([]);
  });

  it('sends the prices with the ones the organizer saw, and Undo restores those', async () => {
    await saved();
    expect(text(alert())).toBe(
      `Prices saved. ${first.label}: $90.00. ${second.label}: None. Undo saving the prices`,
    );
    expect(document.activeElement).toBe(alert());
    await press('Undo');
    expect(calls()).toEqual([sent([9000, 0], [8000, 0]), sent([8000, 0], [9000, 0])]);
    await show(priced(8000));
    await answer(1);
    expect(text(alert())).toBe('Prices restored. They are back to what they were.');
    expect(rows()[0]).toEqual([first.label, '$80.00']);
  });

  it('a registration between the save and Undo: the locked message, and the saved price stays', async () => {
    await saved();
    await show({ ...priced(9000), pricesLocked: true });
    await press('Undo');
    await answer(1, locked());
    expect(text(alert())).toBe(`Prices not restored. ${program.lockedRefusal}`);
    expect(alert()!.getAttribute('role')).toBe('alert');
    expect(document.activeElement).toBe(alert());
    expect(rows()[0]).toEqual([first.label, '$90.00']);
    expect(button('Undo')).toBeUndefined();
  });

  it('follows another organizer’s save of a price not typed in, and says it saw that one', async () => {
    await open();
    await press('Edit');
    await type(first.id, '90');
    await show(priced(8000, 4000));
    expect(field(second.id)!.value).toBe('40');
    await press('Save');
    expect(calls()).toEqual([sent([9000, 4000], [8000, 4000])]);
  });

  it('another organizer’s save of the price being typed is shown before a second Save replaces it', async () => {
    await open();
    await press('Edit');
    await type(first.id, '90');
    await show(priced(10000));
    expect(field(first.id)!.value).toBe('90');
    await press('Save');
    expect(calls()).toEqual([sent([9000, 0], [8000, 0])]);

    await answer(
      0,
      new ConvexError({
        code: 'prices_changed',
        message: 'Someone else has changed the prices since.',
        current: { [first.key]: 10000, [second.key]: 0 },
      }),
    );
    expect(text(alert())).toBe(
      `The prices could not be saved. Someone else changed the prices while you were editing. ${first.label}: $100.00. ${second.label}: None. Save again to replace them.`,
    );
    expect(document.activeElement).toBe(alert());
    expect(field(first.id)!.value).toBe('90');

    await press('Save');
    expect(calls()[1]).toEqual(sent([9000, 0], [10000, 0]));
  });

  it('Undo restores the prices a refusal named, even before the live prices show them', async () => {
    await open();
    await press('Edit');
    await type(first.id, '90');
    await press('Save');
    await answer(
      0,
      new ConvexError({
        code: 'prices_changed',
        current: { [first.key]: 10000, [second.key]: 0 },
      }),
    );
    await press('Save');
    await show(priced(9000));
    await answer(1);
    await press('Undo');
    expect(calls()[2]).toEqual(sent([10000, 0], [9000, 0]));
  });

  it('Undo refused because the prices changed since says so and leaves them', async () => {
    await saved();
    await press('Undo');
    await answer(1, new ConvexError({ code: 'prices_changed', current: { [first.key]: 10000 } }));
    expect(text(alert())).toBe('Prices not restored. Someone else has changed the prices since.');
    expect(button('Undo')).toBeUndefined();
  });

  it.each([
    ['a registration', locked, () => program.lockedRefusal],
    [
      'the payment settings',
      () => new ConvexError({ code: 'fee_settings_unset' }),
      () => UNAVAILABLE,
    ],
    ['a failure', () => new Error('network'), () => 'Check your connection and try again.'],
  ])('%s that stops the save shows why and keeps the typed price', async (_, failure, why) => {
    await open();
    await press('Edit');
    await type(first.id, '90');
    await press('Save');
    await answer(0, failure());
    expect(text(alert())).toBe(`The prices could not be saved. ${why()}`);
    expect(document.activeElement).toBe(alert());
    expect(field(first.id)!.value).toBe('90');
  });

  it('offline: Save sends nothing and keeps the typed price', async () => {
    await open();
    await press('Edit');
    await type(first.id, '90');
    setBrowserOnline(false);
    await o.flush();
    await press('Save');
    expect(text(alert())).toContain("You're offline. Nothing was sent.");
    expect(field(first.id)!.value).toBe('90');
    expect(calls()).toEqual([]);
  });
});

describe('the class price of a training program', () => {
  const NO_SINGLE_CLASSES = {
    ...SCHEDULED_TRAINING,
    seriesPriceCents: 12000,
    pattern: { ...SCHEDULED_TRAINING.pattern, allowSingleRegistration: false },
  };

  it.each([
    ['its pattern takes no single class', NO_SINGLE_CLASSES],
    ['it has no schedule yet', { ...TRAINING, seriesPriceCents: 12000 }],
  ])('is not offered while %s, and a save sends none', async (_, view) => {
    showPage(await openTraining(view));
    expect(rows()).toEqual([['Series price', '$120.00']]);
    await press('Edit');
    expect(field('class-price')).toBeNull();
    await type('series-price', '130');
    await press('Save');
    expect(calls()).toEqual([
      [
        'trainings:setPrices',
        {
          trainingId: 'tr_serving',
          seriesPriceCents: 13000,
          classPriceCents: 0,
          expected: { seriesPriceCents: 12000, classPriceCents: 0 },
        },
      ],
    ]);
    await answer(0);
    expect(text(alert())).toContain('Prices saved. Series price: $130.00. Undo');
  });

  it('joins an open form when the schedule starts to take single classes, and keeps what was typed', async () => {
    showPage(await openTraining(NO_SINGLE_CLASSES));
    await press('Edit');
    await type('series-price', '130');
    await emitTraining(o, {
      ...SCHEDULED_TRAINING,
      seriesPriceCents: 12000,
      classPriceCents: 2000,
    });
    expect([field('series-price')!.value, field('class-price')!.value]).toEqual(['130', '20']);
  });
});
