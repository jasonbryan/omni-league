import { ConvexError } from 'convex/values';
import { ConvexOfflineError } from '../../core/data/convex';
import { PRICES_UNAVAILABLE } from '../prices/price-text';
import { openAdmin, text } from './testing/admin-harness';
import {
  CAMP,
  CAMP_ROUTES,
  CAMP_URL,
  GET_CAMP,
  LIST_SESSIONS,
  SET_PRICE,
  session,
} from './testing/camp-harness';
import { setBrowserOnline } from './testing/offline-view';

const PRICED = session({ priceCents: 12000 });
const LOCKED_NOTE = 'The price is locked because someone has registered.';
const LOCKED_REFUSAL = "The price can't change after someone has registered.";

const lockedRefusal = () => new ConvexError({ code: 'prices_locked', message: 'Server text' });
const changedRefusal = (current: { priceCents: number }) =>
  new ConvexError({ code: 'prices_changed', message: 'Server text', current });

describe('SessionPriceEditor in a camp session row', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;
  let page: HTMLElement;

  async function open(sessions: unknown[] = [PRICED], camp: unknown = CAMP) {
    o = await openAdmin(CAMP_ROUTES, CAMP_URL);
    page = o.page;
    o.acceptToken();
    await o.flush();
    o.subscription(GET_CAMP)!.emit(camp);
    await o.flush();
    await emit(...sessions);
  }

  async function emit(...sessions: unknown[]) {
    o.subscription(LIST_SESSIONS)!.emit(sessions);
    await o.flush();
  }

  afterEach(() => vi.restoreAllMocks());

  const editor = () => page.querySelector<HTMLElement>('app-session-price-editor')!;
  const input = () => editor().querySelector<HTMLInputElement>('input')!;
  const saveButton = () => editor().querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const status = () => editor().querySelector<HTMLElement>('[data-slot="price-status"]')!;
  const error = () => text(editor().querySelector('[data-slot="field-error"]'));
  const description = () => text(editor().querySelector('[data-slot="field-description"]'));
  const alert = () => editor().querySelector<HTMLElement>('[data-slot="alert"]');
  const alertText = () => text(alert()?.querySelector('[data-slot="alert-description"]'));
  const undoButton = () => status().querySelector<HTMLButtonElement>('button');
  const sent = () => o.convex.calls.map((call) => [call.name, call.args]);

  async function type(value: string) {
    input().value = value;
    input().dispatchEvent(new Event('input', { bubbles: true }));
    await o.harness.fixture.whenStable();
  }

  async function save(value: string) {
    await type(value);
    saveButton().focus();
    saveButton().click();
    await o.flush();
  }

  async function saved() {
    await save('150');
    o.convex.calls[0].resolve(null);
    await emit({ ...PRICED, priceCents: 15000 });
  }

  async function undo() {
    undoButton()!.click();
    await o.flush();
  }

  async function reject(call: number, failure: Error) {
    o.convex.calls[call].reject(failure);
    await o.flush();
  }

  it('is a labelled amount field holding the session’s price, with the lowest price under it', async () => {
    await open();
    expect(text(editor().querySelector('label'))).toBe('Price (USD) for Week 1');
    expect(input().value).toBe('120');
    expect(description()).toBe('Blank for none, or at least $2.50.');
    expect(text(saveButton())).toBe('Save price for Week 1');
  });

  it('is blank for a free session and says what one costs the organization, until a price is typed', async () => {
    await open([session()]);
    expect(input().value).toBe('');
    expect(description()).toBe(
      'Blank for none, or at least $2.50. Free sessions: your organization is billed $2.00 per registrant.',
    );
    await type('150');
    expect(description()).toBe('Blank for none, or at least $2.50.');
  });

  it('refuses a price below the lowest under the field, focuses it, and sends nothing', async () => {
    await open();
    await save('1');
    expect(error()).toBe('Use $0 for no session price, or at least $2.50.');
    expect(document.activeElement).toBe(input());
    expect(sent()).toEqual([]);
  });

  it('sends the price with the one it replaces, and offers Undo', async () => {
    await open();
    await saved();
    expect(sent()).toEqual([
      [
        SET_PRICE,
        { campSessionId: 'cs_week1', priceCents: 15000, expected: { priceCents: 12000 } },
      ],
    ]);
    expect(text(status())).toBe('Price saved.Undo');
    expect(input().value).toBe('150');
  });

  it('keeps a price typed while the save was on its way, and saves it over the one just saved', async () => {
    await open();
    await save('150');
    await type('160');
    await emit({ ...PRICED, priceCents: 15000 });
    o.convex.calls[0].resolve(null);
    await o.flush();
    expect(input().value).toBe('160');
    expect(text(status())).toContain('Price saved.');
    saveButton().click();
    await o.flush();
    expect(sent()[1]).toEqual([
      SET_PRICE,
      expect.objectContaining({ priceCents: 16000, expected: { priceCents: 15000 } }),
    ]);
  });

  it('after the live price came before the save’s answer, a second price replaces the first', async () => {
    await open();
    await save('150');
    await emit({ ...PRICED, priceCents: 15000 });
    o.convex.calls[0].resolve(null);
    await o.flush();
    await save('160');
    expect(sent()[1][1]).toMatchObject({ priceCents: 16000, expected: { priceCents: 15000 } });
  });

  it('keeps a price typed while Undo was on its way, and saves it over the one restored', async () => {
    await open();
    await save('150');
    await emit({ ...PRICED, priceCents: 15000 });
    o.convex.calls[0].resolve(null);
    await o.flush();
    undoButton()!.click();
    await o.flush();
    await type('160');
    await emit(PRICED);
    o.convex.calls[1].resolve(null);
    await o.flush();
    expect(input().value).toBe('160');
    saveButton().click();
    await o.flush();
    expect(sent()[2][1]).toMatchObject({ priceCents: 16000, expected: { priceCents: 12000 } });
  });

  it('saves over the price another organizer set just before Undo answered', async () => {
    await open();
    await saved();
    await undo();
    await emit({ ...PRICED, priceCents: 20000 });
    o.convex.calls[1].resolve(null);
    await o.flush();
    expect(input().value).toBe('200');
    await save('160');
    expect(sent()[2][1]).toMatchObject({ priceCents: 16000, expected: { priceCents: 20000 } });
  });

  it('sends 0 for a price that is cleared', async () => {
    await open();
    await save('');
    expect(o.convex.calls[0].args).toEqual({
      campSessionId: 'cs_week1',
      priceCents: 0,
      expected: { priceCents: 12000 },
    });
  });

  it('Undo puts the earlier price back, only over the one just saved', async () => {
    await open();
    await saved();
    await undo();
    expect(o.convex.calls[1].args).toEqual({
      campSessionId: 'cs_week1',
      priceCents: 12000,
      expected: { priceCents: 15000 },
    });
    o.convex.calls[1].resolve(null);
    await emit(PRICED);
    expect(text(status())).toBe('Price restored.');
    expect(input().value).toBe('120');
  });

  it.each([
    ['someone has registered since', lockedRefusal(), LOCKED_REFUSAL],
    [
      'another organizer has changed the price since',
      changedRefusal({ priceCents: 20000 }),
      'Someone else has changed the price since.',
    ],
  ])(
    'a refused Undo because %s says so, goes away, and leaves the price',
    async (_, failure, message) => {
      await open();
      await saved();
      await undo();
      await reject(1, failure);
      expect(text(status())).toBe(`Price saved.${message}`);
      expect(undoButton()).toBeNull();
      expect(status().contains(document.activeElement)).toBe(true);
      expect(input().value).toBe('150');
    },
  );

  it('an Undo that fails for another reason keeps Undo', async () => {
    await open();
    await saved();
    await undo();
    await reject(1, new Error('Server Error: secret'));
    expect(text(status())).toBe('Price saved.Undo The price could not be restored. Try again.');
  });

  it('names a price another organizer saved meanwhile, and a second Save replaces it', async () => {
    await open();
    await type('150');
    await emit({ ...PRICED, priceCents: 20000 });
    expect(input().value).toBe('150');
    await save('150');
    expect(o.convex.calls[0].args).toMatchObject({ expected: { priceCents: 12000 } });
    await reject(0, changedRefusal({ priceCents: 20000 }));
    expect(alertText()).toBe(
      'Someone else changed the price while you were editing. Price: $200.00. Save again to replace it.',
    );
    expect(document.activeElement).toBe(alert());
    expect(input().value).toBe('150');
    saveButton().click();
    await o.flush();
    expect(o.convex.calls[1].args).toEqual({
      campSessionId: 'cs_week1',
      priceCents: 15000,
      expected: { priceCents: 20000 },
    });
  });

  it.each([
    ['the price is locked', lockedRefusal(), LOCKED_REFUSAL],
    [
      'payment settings are not ready',
      new ConvexError({ code: 'fee_settings_unset', message: 'Server text' }),
      PRICES_UNAVAILABLE,
    ],
    [
      'of anything else',
      new Error('Server Error: secret'),
      'Your change is still here. Check your connection and try again.',
    ],
    [
      'the connection dropped',
      new ConvexOfflineError(),
      "Your change is still here. Try again when you're connected.",
    ],
  ])('a Save that fails because %s says so and keeps the text', async (_, failure, message) => {
    await open();
    await save('150');
    await reject(0, failure);
    expect(alertText()).toBe(message);
    expect(document.activeElement).toBe(alert());
    expect(input().value).toBe('150');
  });

  it('sends nothing while offline', async () => {
    await open();
    await type('150');
    setBrowserOnline(false);
    await o.flush();
    saveButton().click();
    await o.flush();
    expect(sent()).toEqual([]);
    expect(text(alert()?.querySelector('[data-slot="alert-title"]'))).toBe(
      "You're offline. Nothing was sent.",
    );
  });

  it('is disabled with why, and no Save, for a session someone has registered for', async () => {
    await open([{ ...PRICED, priceLocked: true }]);
    expect(input().disabled).toBe(true);
    expect(input().value).toBe('120');
    expect(description()).toBe(LOCKED_NOTE);
    expect(saveButton()).toBeNull();
  });

  it('is disabled with why, and no Save, while payment settings are not ready', async () => {
    await open([PRICED], { ...CAMP, priceLimits: undefined });
    expect(input().disabled).toBe(true);
    expect(description()).toBe(PRICES_UNAVAILABLE);
    expect(saveButton()).toBeNull();
  });

  it('moves focus to the note when someone registers while the user is in the field', async () => {
    await open();
    input().focus();
    await emit({ ...PRICED, priceLocked: true });
    expect(text(document.activeElement)).toBe(LOCKED_NOTE);
  });
});
