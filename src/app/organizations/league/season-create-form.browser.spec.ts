import { userEvent } from 'vitest/browser';
import { seasonPriceLimits } from '../../../../convex/lib/seasonPricing';
import {
  expectNoAxeViolations,
  expectReflow,
  faceOf,
  isUncovered,
} from '../../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout } from '../../core/testing/browser/screen';
import { openAdmin } from '../admin/testing/admin-harness';
import { buttonNamed } from '../admin/testing/press';
import { setBrowserOnline } from '../admin/testing/offline-view';
import {
  COED,
  GET_ORGANIZER_CONTEXT,
  GET_PRICING,
  LEAGUE_ROUTES,
  LEAGUE_URL,
  LIST_FOR_ORGANIZER,
} from './testing/league-harness';

const PEEK_PX = 20;
const PRICING = { available: true, limits: seasonPriceLimits(200, 7) };

describe('SeasonCreateForm in a browser', () => {
  let o: Awaited<ReturnType<typeof openAdmin>>;
  let form: HTMLFormElement;

  async function open(pricing: unknown = PRICING) {
    o = await openAdmin(LEAGUE_ROUTES, LEAGUE_URL);
    o.acceptToken();
    o.subscription(GET_ORGANIZER_CONTEXT)!.emit(COED);
    await o.flush();
    o.subscription(LIST_FOR_ORGANIZER)!.emit([]);
    await o.flush();
    buttonNamed(o.page, 'Create a season')!.click();
    await o.flush();
    if (pricing) o.subscription(GET_PRICING)!.emit(pricing);
    await o.flush();
    form = document.querySelector<HTMLFormElement>('#create-season form')!;
  }

  const field = (id: string) => form.querySelector<HTMLInputElement>(`#${id}`)!;
  const error = (id: string) => form.querySelector<HTMLElement>(`#${id}-error`);
  const footer = () => form.querySelector<HTMLElement>('[data-slot="form-footer"]')!;

  async function fill(id: string, value: string) {
    await userEvent.fill(field(id), value);
    field(id).blur();
  }

  /** Leaves only the top of the control on screen, under the footer. */
  function peekFromBelow(control: HTMLElement) {
    (document.activeElement as HTMLElement | null)?.blur();
    const body = document.querySelector('[data-slot="form-panel-body"]')!;
    body.scrollBy(
      0,
      control.getBoundingClientRect().top - (body.getBoundingClientRect().bottom - PEEK_PX),
    );
  }

  async function expectErrorAboveFooter(id: string) {
    await vi.waitFor(() => expect(error(id)).not.toBeNull());
    await settleLayout();
    expect(
      error(id)!.getBoundingClientRect().bottom - footer().getBoundingClientRect().top,
    ).toBeLessThanOrEqual(0);
    expect(isUncovered(faceOf(field(id)))).toBe(true);
  }

  it.each([
    { id: 'name', typed: ['Sunday', ''] },
    { id: 'end-date', typed: ['2031-06-01'], start: '2031-06-10' },
    { id: 'registration-deadline', typed: ['2031-06-20'], start: '2031-06-10' },
    { id: 'maximum-teams', typed: ['0'] },
    { id: 'maximum-roster-size', typed: ['0'] },
    { id: 'team-price', typed: ['5'] },
    { id: 'player-price', typed: ['2'] },
  ])('shows the error of $id above the sticky footer on a phone', async ({ id, typed, start }) => {
    await setScreen(PHONE);
    await open();
    if (start) await fill('start-date', start);
    for (const value of typed) await fill(id, value);
    await vi.waitFor(() => expect(error(id)).not.toBeNull());
    peekFromBelow(field(id));
    field(id).focus();
    await expectErrorAboveFooter(id);
  });

  it.each(['team-price', 'player-price'])(
    'shows the description of %s above the sticky footer on a phone, with Create on screen',
    async (id) => {
      await setScreen(PHONE);
      await open();
      peekFromBelow(field(id));
      field(id).focus();
      await settleLayout();
      const description = form.querySelector(`#${id}-description`)!;
      expect(description.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        footer().getBoundingClientRect().top,
      );
      expect(isUncovered(footer().querySelector<HTMLElement>('button[type="submit"]')!)).toBe(true);
    },
  );

  describe('the prices', () => {
    const submit = async () => {
      form.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      await o.flush();
    };

    async function fillAll(teamPrice = '400') {
      await open();
      await fill('name', 'Fall 2031');
      await fill('start-date', '2031-09-08');
      await fill('end-date', '2031-11-10');
      await fill('registration-deadline', '2031-08-25');
      await fill('team-price', teamPrice);
    }

    const STATES: [string, () => Promise<void>][] = [
      ['loading', () => open(null)],
      ['empty', () => open()],
      ['unavailable', () => open({ available: false })],
      [
        'invalid',
        async () => {
          await fillAll('5');
          await submit();
          expect(error('team-price')).not.toBeNull();
        },
      ],
      [
        'saving',
        async () => {
          await fillAll();
          await submit();
          expect(footer().textContent).toContain('Creating season…');
        },
      ],
      [
        'saved',
        async () => {
          await fillAll();
          await submit();
          o.convex.calls[0].resolve({ seasonId: 'se_new' });
          await o.flush();
          await vi.waitFor(() => expect(document.querySelector('#create-season')).toBeNull());
          expect(o.page.querySelector('[data-slot="created-status"]')!.textContent).toContain(
            'created as a draft',
          );
        },
      ],
      [
        'failure',
        async () => {
          await fillAll();
          await submit();
          o.convex.calls[0].reject(new Error('network'));
          await o.flush();
          expect(form.querySelector('app-admin-alert')).not.toBeNull();
        },
      ],
      [
        'offline',
        async () => {
          await fillAll();
          setBrowserOnline(false);
          await o.flush();
          await submit();
          expect(form.querySelector('app-admin-offline-alert')).not.toBeNull();
        },
      ],
    ];

    afterEach(() => vi.restoreAllMocks());

    describe.each([
      ['a phone', PHONE],
      ['a desktop', DESKTOP],
    ])('on %s', (_, screen) => {
      it.each(STATES)('have no accessibility violation: %s', async (_state, show) => {
        await setScreen(screen);
        await show();
        await settleLayout();
        await expectNoAxeViolations(
          document.querySelector<HTMLElement>('#create-season') ?? o.page,
        );
      });

      it('stay where they are when their answer arrives', async () => {
        await setScreen(screen);
        await open(null);
        const top = () => Math.round(field('player-price').getBoundingClientRect().top);
        const before = top();
        o.subscription(GET_PRICING)!.emit(PRICING);
        await o.flush();
        expect(top()).toBe(before);
      });
    });

    it('have no horizontal scroll at 320px', async () => {
      await open();
      await expectReflow();
    });
  });

  it.each([
    ['a phone', PHONE],
    ['a desktop', DESKTOP],
  ])('says on the screen that the league details were saved over it, on %s', async (_, screen) => {
    await setScreen(screen);
    await open();
    const link = form.querySelector<HTMLElement>('[aria-labelledby="from-league-heading"] a')!;
    const panelBody = document.querySelector<HTMLElement>('[data-slot="form-panel-body"]')!;
    const edge = Math.min(
      panelBody.getBoundingClientRect().bottom,
      getComputedStyle(footer()).position === 'sticky'
        ? footer().getBoundingClientRect().top
        : Infinity,
    );
    panelBody.scrollBy(0, link.getBoundingClientRect().bottom - edge + 2);
    link.click();
    const details = '#edit-league-details';
    await vi.waitFor(() => expect(document.querySelector(details)).not.toBeNull());
    document.querySelector<HTMLButtonElement>(`${details} button[type="submit"]`)!.click();
    await o.flush();
    o.convex.calls[0].resolve({
      league: COED.division,
      draftSeasons: [],
      written: { name: COED.name, ...COED.division },
    });
    await vi.waitFor(() => expect(document.querySelector(details)).toBeNull());
    const undo = () => form.querySelector<HTMLButtonElement>('[data-slot="save-status"] button');
    await vi.waitFor(() => expect(undo()).not.toBeNull());
    await vi.waitFor(() => expect(isUncovered(undo()!)).toBe(true));
    const { bottom } = undo()!.getBoundingClientRect();
    expect(Math.floor(bottom)).toBeLessThanOrEqual(panelBody.getBoundingClientRect().bottom);

    undo()!.click();
    await o.flush();
    o.convex.calls[1].reject(new Error('Server Error'));
    const note = () => form.querySelector<HTMLElement>('[data-slot="save-status"] .basis-full');
    await vi.waitFor(() => expect(note()).not.toBeNull());
    await settleLayout();
    await vi.waitFor(() => expect(isUncovered(note()!)).toBe(true));
  });

  it('keeps the footer in the page flow on a desktop', async () => {
    await setScreen(DESKTOP);
    await open();
    expect(getComputedStyle(footer()).position).toBe('static');
  });
});
