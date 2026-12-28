import { Component } from '@angular/core';
import { ConvexError } from 'convex/values';
import type { Id } from '../../../../convex/_generated/dataModel';
import { SCORE_MESSAGES } from '../../../../convex/lib/sports';
import { STAT_LINE_MESSAGES } from '../../../../convex/lib/statLineInput';
import { openAdmin, text } from '../admin/testing/admin-harness';
import { setBrowserOnline } from '../admin/testing/offline-view';
import { GameStatLines } from './game-stat-lines';
import {
  FOR_GAME,
  GONE,
  LENA,
  MARCO,
  UNPAID,
  answerOf,
  editorOf,
  line,
  sandTeam,
  shoreTeam,
} from './testing/stat-lines';

@Component({
  imports: [GameStatLines],
  template: `<section #section tabindex="-1" id="games">
    <app-game-stat-lines
      [gameId]="gameId"
      name="Shore Thing v Sandstorm, Jun 12, 2027"
      path="/app/teams/t_shore"
      [section]="section"
    />
  </section>`,
})
class StatLinesHost {
  protected readonly gameId = 'g_1' as Id<'leagueGames'>;
}

const SAVE = 'statLines:save';
const NOW = Date.parse('2027-06-12T18:00:00Z');
const LENA_LINE = line('re_lena', 'Lena Ortiz', { aces: 1, kills: 4 });
const EDITABLE = shoreTeam({ editor: editorOf(LENA, MARCO, UNPAID) });
const LINED = shoreTeam({
  enteredAt: 10,
  lines: [LENA_LINE],
  editor: editorOf(LENA, MARCO, UNPAID),
});

const refusal = (data: Record<string, string>) => new ConvexError(data);
const changedSince = () =>
  refusal({ code: 'statLinesChanged', message: STAT_LINE_MESSAGES.statLinesChanged });

describe('GameStatLines', () => {
  let o: Awaited<ReturnType<typeof openAdmin>>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    window.dispatchEvent(new Event('online'));
  });

  const show = async (answer: unknown) => {
    o.subscription(FOR_GAME)!.emit(answer);
    await o.flush();
  };
  const button = (label: string, root: ParentNode = o.page) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((each) =>
      text(each)!.startsWith(label),
    );
  const press = async (label: string) => {
    button(label)!.click();
    await o.flush();
  };
  const open = async (answer?: unknown) => {
    o = await openAdmin([{ path: 'host', component: StatLinesHost }], '/host');
    await o.flush();
    if (answer === undefined) return;
    await press('Stat lines');
    await show(answer);
  };
  const edit = async (answer: unknown) => {
    await open(answer);
    await press('Edit stat lines');
  };

  const team = (id: string) =>
    o.page.querySelector<HTMLElement>(`[aria-labelledby="stats-g_1-${id}-team"]`)!;
  const byId = <T extends HTMLElement>(id: string) =>
    o.page.querySelector<T>(`#stats-g_1-t_shore-${id}`)!;
  const box = (entry: string, stat: string) => byId<HTMLInputElement>(`${entry}-${stat}`);
  const played = (entry: string) => byId<HTMLButtonElement>(entry);
  const tick = async (entry: string) => {
    played(entry).click();
    await o.flush();
  };
  const type = async (entry: string, stat: string, value: string) => {
    const input = box(entry, stat);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await o.flush();
  };
  const leave = async (entry: string, stat: string) => {
    box(entry, stat).dispatchEvent(new Event('blur'));
    await o.flush();
  };
  const errorOf = (id: string) => text(byId(`${id}-error`));
  const form = () => o.page.querySelector('form');
  const alert = () => o.page.querySelector<HTMLElement>('[role="alert"]');
  const table = (id: string) =>
    [...team(id).querySelectorAll('tr')].map((row) =>
      [...row.children].map((cell) => text(cell)).join(' | '),
    );
  const sent = () => o.convex.calls.map(({ name, args }) => [name, args]);
  const reply = async (index: number, value: unknown) => {
    o.convex.calls[index].resolve(value);
    await o.flush();
  };
  const refuse = async (index: number, error: Error) => {
    o.convex.calls[index].reject(error);
    await o.flush();
  };

  describe('opening', () => {
    it('asks for the lines only while it is open, and names the game', async () => {
      await open();
      const toggle = button('Stat lines')!;
      expect(text(toggle)).toBe('Stat lines of Shore Thing v Sandstorm, Jun 12, 2027');
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(o.subscription(FOR_GAME)).toBeUndefined();

      await press('Stat lines');
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(o.subscription(FOR_GAME)!.args).toEqual({ gameId: 'g_1' });

      await press('Stat lines');
      expect(o.subscription(FOR_GAME)).toBeUndefined();
    });

    it('shows a skeleton while the lines load', async () => {
      await open();
      await press('Stat lines');
      expect(o.page.querySelector('[data-slot="stat-lines-skeleton"]')).not.toBeNull();
      expect(text(o.page.querySelector('[role="status"]'))).toBe('Loading the stat lines.');
    });

    it('offers Try again when the lines cannot be loaded', async () => {
      await open();
      await press('Stat lines');
      o.subscription(FOR_GAME)!.fail(new Error('boom'));
      await o.flush();
      expect(text(alert())).toContain("Couldn't load the stat lines.");
      const retry = o.page.querySelector('a')!;
      expect([text(retry), retry.getAttribute('href')]).toEqual([
        'Try again',
        '/app/teams/t_shore',
      ]);
    });

    it('says when the lines show if it is opened offline, and keeps lines that were loaded', async () => {
      await open();
      setBrowserOnline(false);
      await press('Stat lines');
      expect(text(o.page)).toContain("The stat lines show when you're connected.");
      setBrowserOnline(true);
      await show(answerOf(LINED));
      setBrowserOnline(false);
      await o.flush();
      expect(table('t_shore')).toHaveLength(2);
    });

    it('lists each team’s lines, with 0 for a stat left blank', async () => {
      await open(answerOf(shoreTeam({ enteredAt: 10, lines: [LENA_LINE] })));
      expect(table('t_shore')).toEqual([
        'Player | Aces | Kills | Blocks | Digs',
        'Lena Ortiz | 1 | 4 | 0 | 0',
      ]);
      expect(text(team('t_sand').querySelector('p + p'))).toBe('No stat lines yet.');
      expect(button('Edit stat lines')).toBeUndefined();
    });

    it('offers Edit stat lines only on a team the user may edit', async () => {
      await open(answerOf(EDITABLE));
      expect(text(team('t_shore'))).toContain('No stat lines yet.');
      expect(button('Edit stat lines', team('t_shore'))).toBeDefined();
      expect(button('Edit stat lines', team('t_sand'))).toBeUndefined();
    });

    it('says the lines are locked from the moment the server refuses a save', async () => {
      const locked = shoreTeam({ editor: { lockAt: NOW, entries: [LENA] } });
      await open(answerOf(locked, sandTeam({ editor: { lockAt: NOW + 1000, entries: [] } })));
      expect(text(team('t_shore'))).toContain('Stat lines for this game are locked.');
      expect(button('Edit stat lines', team('t_shore'))).toBeUndefined();
      expect(button('Edit stat lines', team('t_sand'))).toBeDefined();
    });
  });

  describe('the form', () => {
    it('sends the players who are checked with the numbers given, and focuses the status', async () => {
      await edit(answerOf(EDITABLE));
      expect(document.activeElement).toBe(played('re_lena'));
      await tick('re_lena');
      await type('re_lena', 'aces', '1');
      await type('re_lena', 'kills', '4');
      await tick('re_marco');
      await press('Save');
      expect(sent()).toEqual([
        [
          SAVE,
          {
            gameId: 'g_1',
            teamId: 't_shore',
            lines: [
              { rosterEntryId: 're_lena', values: { aces: 1, kills: 4 } },
              { rosterEntryId: 're_marco', values: {} },
            ],
          },
        ],
      ]);
      expect(text(button('Saving…'))).toBe('Saving…');

      await reply(0, { enteredAt: 11, earlier: [] });
      expect(form()).toBeNull();
      const status = document.activeElement!;
      expect(text(status)).toContain('Stat lines saved.');
      expect(status.closest('[role="status"]')).not.toBeNull();
    });

    it('opens with the lines there are, and unchecking a player leaves them out', async () => {
      await edit(answerOf(LINED));
      expect(played('re_lena').getAttribute('aria-checked')).toBe('true');
      expect([box('re_lena', 'aces').value, box('re_lena', 'blocks').value]).toEqual(['1', '']);
      expect(box('re_marco', 'aces')).toBeNull();
      await tick('re_lena');
      expect(box('re_lena', 'aces')).toBeNull();
      await press('Save');
      expect(o.convex.calls[0].args).toMatchObject({ expected: 10, lines: [] });
    });

    it.each(['100', '-1', '2.5'])(
      'refuses %s on leaving the field, and Save goes back to it',
      async (value) => {
        await edit(answerOf(LINED));
        await type('re_lena', 'aces', value);
        expect(errorOf('re_lena-aces')).toBeUndefined();
        await leave('re_lena', 'aces');
        expect(errorOf('re_lena-aces')).toBe(SCORE_MESSAGES.wholeNumber);
        expect(box('re_lena', 'aces').getAttribute('aria-invalid')).toBe('true');
        await press('Save');
        expect(sent()).toEqual([]);
        expect(document.activeElement).toBe(box('re_lena', 'aces'));
      },
    );

    it('shows an inactive player with the reason, and does not send them', async () => {
      await edit(answerOf(EDITABLE));
      const check = played('re_leo');
      expect(check.disabled).toBe(true);
      expect(text(byId('re_leo-label'))).toMatch(/^Leo Ramirez played ?Payment due$/);
      expect(check.getAttribute('aria-describedby')).toBe('stats-g_1-t_shore-re_leo-due');
      expect(text(byId('re_leo-due'))).toBe('Players can be added once their fee is paid.');
    });

    it('lists the line of a player who left the team, with no control', async () => {
      await edit(answerOf(shoreTeam({ ...LINED, lines: [LENA_LINE, GONE] })));
      const kept = o.page.querySelector('[data-slot="kept-lines"]')!;
      expect(text(kept)).toContain('Priya Shah: Aces 2, Kills 0, Blocks 0, Digs 7');
      expect(kept.querySelector('button, input')).toBeNull();
      expect(played('re_gone')).toBeNull();
      await press('Save');
      expect(o.convex.calls[0].args).toMatchObject({
        lines: [{ rosterEntryId: 're_lena', values: { aces: 1, kills: 4 } }],
      });
    });

    it('lists an inactive player with a line once, among the lines that stay', async () => {
      const leo = line('re_leo', 'Leo Ramirez', { aces: 3 });
      await edit(answerOf(shoreTeam({ ...LINED, lines: [LENA_LINE, leo] })));
      expect(text(o.page.querySelector('[data-slot="kept-lines"]'))).toContain('Leo Ramirez');
      expect(played('re_leo')).toBeNull();
    });

    it('asks only who played in a sport with no stats', async () => {
      const noStats = shoreTeam({ ...LINED, lines: [line('re_lena', 'Lena Ortiz'), GONE] });
      await open(answerOf(noStats, sandTeam(), []));
      expect(table('t_shore')).toEqual(['Player', 'Lena Ortiz', 'Priya Shah']);
      await press('Edit stat lines');
      await tick('re_marco');
      expect(form()!.querySelector('input')).toBeNull();
      expect(text(form())).not.toContain('0');
      await press('Save');
      expect(o.convex.calls[0].args).toMatchObject({
        lines: [
          { rosterEntryId: 're_lena', values: {} },
          { rosterEntryId: 're_marco', values: {} },
        ],
      });
    });

    it('returns focus to Edit stat lines after Cancel', async () => {
      await edit(answerOf(LINED));
      await press('Cancel');
      expect(form()).toBeNull();
      expect(document.activeElement).toBe(button('Edit stat lines'));
    });

    it('returns focus to the locked text when Cancel comes after the lines lock', async () => {
      await edit(answerOf(LINED));
      const editor = { lockAt: NOW, entries: [LENA] };
      await show(answerOf(shoreTeam({ ...LINED, editor })));
      await press('Cancel');
      expect(form()).toBeNull();
      expect(text(document.activeElement)).toBe(STAT_LINE_MESSAGES.statLinesLocked);
    });

    it('keeps the form and what was typed when the query fails, then says it could not load', async () => {
      await edit(answerOf(LINED));
      await type('re_lena', 'aces', '7');
      o.subscription(FOR_GAME)!.fail(new Error('boom'));
      await o.flush();
      expect(box('re_lena', 'aces').value).toBe('7');
      expect(alert()).toBeNull();
      await press('Cancel');
      expect(text(alert())).toContain("Couldn't load the stat lines.");
      expect(document.activeElement).toBe(button('Edit stat lines'));
    });

    it('keeps what was typed when the query fails and then answers again', async () => {
      await edit(answerOf(LINED));
      await type('re_lena', 'aces', '7');
      o.subscription(FOR_GAME)!.fail(new Error('boom'));
      await o.flush();
      await show(answerOf(LINED));
      expect(box('re_lena', 'aces').value).toBe('7');
    });

    it('keeps what was typed when the roster changes, and adds the new player', async () => {
      await edit(answerOf(LINED));
      await type('re_lena', 'aces', '9');
      const added = { rosterEntryId: 're_new', name: 'Ana Cole', active: true };
      await show(answerOf(shoreTeam({ ...LINED, editor: editorOf(LENA, MARCO, added) })));
      expect(box('re_lena', 'aces').value).toBe('9');
      expect(played('re_new').getAttribute('aria-checked')).toBe('false');
    });
  });

  describe('a refused save', () => {
    it('shows a refusal about a player under that player', async () => {
      await edit(answerOf(LINED));
      await press('Save');
      const message = "Lena Ortiz can't have a stat line until their fee is paid.";
      await refuse(0, refusal({ code: 'entryNotActive', message, rosterEntryId: 're_lena' }));
      expect(errorOf('re_lena')).toBe(message);
      expect(document.activeElement).toBe(byId('re_lena-error'));
      expect(played('re_lena').getAttribute('aria-describedby')).toBe(
        'stats-g_1-t_shore-re_lena-error',
      );
      await tick('re_lena');
      expect(byId('re_lena-error')).toBeNull();
    });

    it('shows a refusal about a number under that number', async () => {
      await edit(answerOf(LINED));
      await press('Save');
      const message = SCORE_MESSAGES.wholeNumber;
      const about = { rosterEntryId: 're_lena', field: 'kills' };
      await refuse(0, refusal({ code: 'invalidStatValue', message, ...about }));
      expect(errorOf('re_lena-kills')).toBe(message);
      expect(document.activeElement).toBe(box('re_lena', 'kills'));
    });

    it('shows a refusal about a player who is no longer listed on the form', async () => {
      await edit(answerOf(LINED));
      await press('Save');
      await show(
        answerOf(shoreTeam({ enteredAt: 10, lines: [LENA_LINE], editor: editorOf(MARCO) })),
      );
      const message = 'Lena Ortiz is no longer on the roster.';
      await refuse(0, refusal({ code: 'entryNotRostered', message, rosterEntryId: 're_lena' }));
      expect(text(alert())).toContain(message);
      expect(document.activeElement).toBe(alert());
    });

    it('stays open while a save is being sent, so that its refusal shows', async () => {
      await edit(answerOf(LINED));
      await type('re_lena', 'aces', '7');
      const toggle = button('Stat lines')!;
      expect(toggle.getAttribute('aria-disabled')).toBeNull();
      await press('Save');
      expect(toggle.getAttribute('aria-disabled')).toBe('true');
      await press('Stat lines');
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      await refuse(0, changedSince());
      expect(text(alert())).toContain(STAT_LINE_MESSAGES.statLinesChanged);
      expect(box('re_lena', 'aces').value).toBe('7');
      expect(toggle.getAttribute('aria-disabled')).toBeNull();
      await press('Stat lines');
      expect(form()).toBeNull();
    });

    it.each([
      ['before', true],
      ['after', false],
    ])(
      'replaces another person’s lines on a second Save, when they arrive %s the refusal',
      async (_, before) => {
        const theirs = answerOf(shoreTeam({ ...LINED, enteredAt: 20 }));
        await edit(answerOf(LINED));
        await type('re_lena', 'aces', '7');
        await press('Save');
        if (before) await show(theirs);
        await refuse(0, changedSince());
        expect(text(alert())).toContain(STAT_LINE_MESSAGES.statLinesChanged);
        if (!before) await show(theirs);
        expect(box('re_lena', 'aces').value).toBe('7');
        await press('Save');
        expect(o.convex.calls[1].args).toMatchObject({
          expected: 20,
          lines: [{ rosterEntryId: 're_lena', values: { aces: 7, kills: 4 } }],
        });
      },
    );

    it('does not take lines that change while the form is open as seen', async () => {
      await edit(answerOf(LINED));
      await show(answerOf(shoreTeam({ ...LINED, enteredAt: 20 })));
      await press('Save');
      expect(o.convex.calls[0].args).toMatchObject({ expected: 10 });
    });

    it('sends no earlier time once the other person removed every line', async () => {
      await edit(answerOf(LINED));
      await press('Save');
      await show(answerOf(EDITABLE));
      await refuse(0, changedSince());
      await press('Save');
      expect(o.convex.calls[1].args).not.toHaveProperty('expected');
    });

    it('keeps every value when Save is pressed offline', async () => {
      await edit(answerOf(LINED));
      await type('re_lena', 'aces', '7');
      setBrowserOnline(false);
      await press('Save');
      expect(sent()).toEqual([]);
      expect(text(alert())).toContain('Your stat lines are still here.');
      expect(document.activeElement).toBe(alert());
      expect(box('re_lena', 'aces').value).toBe('7');
    });
  });

  describe('Undo', () => {
    const EARLIER = [{ rosterEntryId: 're_lena', values: { aces: 1, kills: 4 } }];

    const saved = async (enteredAt = 11) => {
      await edit(answerOf(LINED));
      await press('Save');
      await reply(0, { enteredAt, earlier: EARLIER });
      await show(answerOf(shoreTeam({ ...LINED, enteredAt })));
    };

    it('puts the earlier lines back', async () => {
      await saved();
      await press('Undo');
      expect(o.convex.calls[1].args).toEqual({
        gameId: 'g_1',
        teamId: 't_shore',
        expected: 11,
        lines: EARLIER,
      });
      await reply(1, { enteredAt: 12, earlier: [] });
      expect(text(document.activeElement)).toContain('Stat lines undone.');
      expect(button('Undo')).toBeUndefined();
    });

    it('goes once someone else saves the lines', async () => {
      await saved();
      expect(button('Undo')).toBeDefined();
      await show(answerOf(shoreTeam({ ...LINED, enteredAt: 20 })));
      expect(button('Undo')).toBeUndefined();
    });

    it('goes once the lines are locked', async () => {
      await saved();
      const editor = { lockAt: NOW, entries: [LENA] };
      await show(answerOf(shoreTeam({ ...LINED, enteredAt: 11, editor })));
      expect(button('Undo')).toBeUndefined();
    });

    it('says that the lines changed first when the server refuses it', async () => {
      await saved();
      await press('Undo');
      await refuse(1, changedSince());
      expect(text(alert())).toContain('The stat lines could not be undone.');
      expect(text(alert())).toContain('Someone else changed them first.');
      expect(document.activeElement).toBe(alert());
    });

    it('stays open while it is being sent, so that its refusal shows', async () => {
      await saved();
      await press('Undo');
      const toggle = button('Stat lines')!;
      expect(toggle.getAttribute('aria-disabled')).toBe('true');
      await press('Stat lines');
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      await refuse(1, changedSince());
      expect(text(alert())).toContain('The stat lines could not be undone.');
      expect(toggle.getAttribute('aria-disabled')).toBeNull();
    });

    it('waits for a connection', async () => {
      await saved();
      setBrowserOnline(false);
      await press('Undo');
      expect(sent()).toHaveLength(1);
      expect(text(alert())).toContain('The stat lines are unchanged.');
    });
  });
});
