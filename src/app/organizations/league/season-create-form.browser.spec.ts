import { userEvent } from 'vitest/browser';
import { faceOf, isUncovered } from '../../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout } from '../../core/testing/browser/screen';
import { openAdmin } from '../admin/testing/admin-harness';
import {
  COED,
  GET_ORGANIZER_CONTEXT,
  LEAGUE_ROUTES,
  LEAGUE_URL,
  LIST_FOR_ORGANIZER,
} from './testing/league-harness';

const PEEK_PX = 20;

describe('SeasonCreateForm in a browser', () => {
  let form: HTMLFormElement;

  async function open() {
    const o = await openAdmin(LEAGUE_ROUTES, LEAGUE_URL);
    o.acceptToken();
    o.subscription(GET_ORGANIZER_CONTEXT)!.emit(COED);
    await o.flush();
    o.subscription(LIST_FOR_ORGANIZER)!.emit([]);
    await o.flush();
    form = o.page.querySelector<HTMLFormElement>('#create-season form')!;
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
    scrollBy(0, control.getBoundingClientRect().top - (innerHeight - PEEK_PX));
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

  it('keeps the footer in the page flow on a desktop', async () => {
    await setScreen(DESKTOP);
    await open();
    expect(getComputedStyle(footer()).position).toBe('static');
  });
});
