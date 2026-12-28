import { ConvexError } from 'convex/values';
import { SETS_PER_GAME_MESSAGES } from '../../../../convex/lib/sports';
import { text } from '../admin/testing/admin-harness';
import { setBrowserOnline } from '../admin/testing/offline-view';
import { EMPTY_SEASON, GET_VIEW, openSeason } from './testing/season-harness';

const SET_SETS = 'seasons:setSetsPerGame';
const SEASON_ID = 'se_summer27';
const OFFLINE = 'Sets per game is unchanged. Try again when you’re connected.';
const FAILED = 'Sets per game could not be changed. Try again.';

const season = (setsPerGame: 1 | 3, setsPerGameLocked = false) => ({
  ...EMPTY_SEASON,
  setsPerGame,
  setsPerGameLocked,
});

const refusal = (code: keyof typeof SETS_PER_GAME_MESSAGES) =>
  new ConvexError({ code, message: SETS_PER_GAME_MESSAGES[code] });

describe('a season’s sets per game in the Schedule section', () => {
  let o: Awaited<ReturnType<typeof openSeason>>;

  afterEach(() => {
    vi.restoreAllMocks();
    window.dispatchEvent(new Event('online'));
  });

  const open = async (view: unknown = season(1)) => {
    o = await openSeason(view);
  };
  const show = async (view: unknown) => {
    o.subscription(GET_VIEW)!.emit(view);
    await o.flush();
  };

  const control = () => o.page.querySelector<HTMLElement>('app-season-sets-per-game');
  const radios = () => [...control()!.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
  const checked = () =>
    radios()
      .filter((radio) => radio.checked)
      .map((radio) => text(radio.closest('label')));
  const press = async (label: string) => {
    const radio = radios().find((each) => text(each.closest('label')) === label)!;
    radio.focus();
    radio.closest('label')!.click();
    await o.flush();
  };
  const status = () => control()!.querySelector<HTMLElement>('[role="status"]')!;
  const statusText = () =>
    status()
      .innerHTML.replace(/<!--.*?-->|<[^>]*>/gs, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const undo = () => status().querySelector<HTMLButtonElement>('button');
  const pressUndo = async () => {
    undo()!.focus();
    undo()!.click();
    await o.flush();
  };
  const alert = () => control()!.querySelector<HTMLElement>('[role="alert"]');
  const calls = () => o.convex.calls.map(({ name, args }) => [name, args]);
  const call = (setsPerGame: 1 | 3, expected: 1 | 3) => [
    SET_SETS,
    { seasonId: SEASON_ID, setsPerGame, expected },
  ];
  const resolve = async (previous: 1 | 3, view: unknown) => {
    o.convex.calls.at(-1)!.resolve({ previous });
    await show(view);
  };

  it('stands under the heading with the stored value chosen', async () => {
    await open();
    const section = o.page.querySelector('section#schedule')!;
    expect(section.children[1]).toBe(control());
    expect(text(control()!.querySelector('legend'))).toBe('Sets per game');
    expect(radios().map((radio) => text(radio.closest('label')))).toEqual(['1 set', '3 sets']);
    expect(checked()).toEqual(['1 set']);
    expect(text(control())).toContain('Each game is one set, or the best of three.');
    expect(statusText()).toBe('');
  });

  it('is not shown for a season with no sets per game to choose', async () => {
    await open(EMPTY_SEASON);
    expect(o.page.querySelector('section#schedule')).not.toBeNull();
    expect(control()).toBeNull();
  });

  it('shows the stored value and why it is locked', async () => {
    await open(season(3, true));
    expect(radios()).toEqual([]);
    expect([...control()!.querySelectorAll('[data-slot="sets-per-game"] > *')].map(text)).toEqual([
      'Sets per game',
      'Best of 3',
      SETS_PER_GAME_MESSAGES.setsPerGameLocked,
    ]);
    await show(season(1, true));
    expect(text(control())).toContain('1 set');
    await show(season(3, false));
    expect(checked()).toEqual(['3 sets']);
  });

  it('moves focus to the section when a first score takes away the chip that holds it', async () => {
    await open();
    radios()[0].focus();
    await show(season(1, true));
    expect(radios()).toEqual([]);
    expect(document.activeElement).toBe(o.page.querySelector('section#schedule'));
  });

  it('saves a choice at once, then Undo restores the earlier one and takes focus', async () => {
    await open();
    await press('3 sets');
    expect(calls()).toEqual([call(3, 1)]);
    await resolve(1, season(3));
    expect(statusText()).toBe('Sets per game saved. Undo');
    expect(checked()).toEqual(['3 sets']);
    expect(document.activeElement).toBe(radios()[1]);

    await pressUndo();
    expect(calls().at(-1)).toEqual(call(1, 3));
    expect(statusText()).toBe('Sets per game saved. Undoing…');
    await resolve(3, season(1));
    expect(statusText()).toBe('Sets per game restored.');
    expect(undo()).toBeNull();
    expect(checked()).toEqual(['1 set']);
    expect(status().contains(document.activeElement)).toBe(true);
  });

  it('says it is saving, marks the radios disabled, and ignores a second press', async () => {
    await open();
    await press('3 sets');
    expect(statusText()).toBe('Saving…');
    expect(radios().map((radio) => radio.getAttribute('aria-disabled'))).toEqual(['true', 'true']);
    expect(radios().map((radio) => radio.disabled)).toEqual([false, false]);
    expect(checked()).toEqual(['3 sets']);

    await press('1 set');
    expect(checked()).toEqual(['3 sets']);
    expect(calls()).toEqual([call(3, 1)]);

    await resolve(1, season(3));
    expect(radios().map((radio) => radio.getAttribute('aria-disabled'))).toEqual([
      'false',
      'false',
    ]);
  });

  it('sends nothing for a choice made offline, and keeps the stored value', async () => {
    await open();
    setBrowserOnline(false);
    await o.flush();
    await press('3 sets');
    expect(calls()).toEqual([]);
    expect(text(alert())).toContain(OFFLINE);
    expect(checked()).toEqual(['1 set']);
    expect(document.activeElement).toBe(alert());
  });

  it('sends nothing for an Undo pressed offline, and offers it still', async () => {
    await open();
    await press('3 sets');
    await resolve(1, season(3));
    setBrowserOnline(false);
    await o.flush();
    await pressUndo();
    expect(calls()).toEqual([call(3, 1)]);
    expect(text(alert())).toContain(OFFLINE);
    expect(checked()).toEqual(['3 sets']);
    expect(undo()).not.toBeNull();
  });

  it('gives way to the locked value when Undo is refused for a score since', async () => {
    await open();
    await press('3 sets');
    await resolve(1, season(3));
    await show(season(3, true));
    await pressUndo();
    o.convex.calls.at(-1)!.reject(refusal('setsPerGameLocked'));
    await o.flush();
    expect(text(alert())).toBe(SETS_PER_GAME_MESSAGES.setsPerGameLocked);
    expect(document.activeElement).toBe(alert());
    expect(radios()).toEqual([]);
    expect(text(control())).toContain('Best of 3');
    expect(statusText()).toBe('');
  });

  it('shows the value another organizer chose when the change is refused for it', async () => {
    await open();
    await press('3 sets');
    o.convex.calls.at(-1)!.reject(refusal('setsPerGameChanged'));
    await o.flush();
    expect(text(alert())).toBe(
      'Another organizer changed sets per game. Check it and choose again.',
    );
    expect(document.activeElement).toBe(alert());
    expect(checked()).toEqual(['1 set']);
    expect(statusText()).toBe('');

    await show(season(3));
    expect(checked()).toEqual(['3 sets']);
  });

  it('says so for any other failure, keeps the stored value, and takes the choice again', async () => {
    await open();
    await press('3 sets');
    o.convex.calls.at(-1)!.reject(new Error('server detail'));
    await o.flush();
    expect(text(alert())).toBe(FAILED);
    expect(checked()).toEqual(['1 set']);

    await press('3 sets');
    expect(alert()).toBeNull();
    expect(calls()).toEqual([call(3, 1), call(3, 1)]);
  });
});
