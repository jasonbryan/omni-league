import { signal } from '@angular/core';
import type { Id } from '../../../../convex/_generated/dataModel';
import { AssignmentChoice } from './assignment-choice';

const league = (n: number) => `lg_${n}` as Id<'leagues'>;
const program = (name: string) => name as Id<'programs'>;

describe('AssignmentChoice', () => {
  function setup(
    lists: {
      leagues?: Id<'leagues'>[];
      tournaments?: Id<'programs'>[];
      camps?: Id<'programs'>[];
    } = {},
  ) {
    const leagues = signal(lists.leagues ?? [league(1), league(2), league(3)]);
    const tournaments = signal(lists.tournaments ?? []);
    const camps = signal(lists.camps ?? []);
    const trainings = signal<Id<'programs'>[]>([]);
    const active = signal(true);
    const choice = new AssignmentChoice(leagues, tournaments, camps, trainings, active);
    return { choice, leagues, tournaments, camps, trainings, active };
  }

  function leave(choice: AssignmentChoice, to: Node | null = null): void {
    const group = document.createElement('div');
    choice.leftGroup({ currentTarget: group, relatedTarget: to } as unknown as FocusEvent);
  }

  describe('the error', () => {
    it('shows once focus leaves the groups after a box was checked and unchecked', () => {
      const { choice } = setup();
      choice.toggleLeague(league(1), true);
      choice.toggleLeague(league(1), false);
      expect(choice.error()).toBeNull();
      leave(choice);
      expect(choice.error()).toBe('Choose at least one league or season.');
    });

    it('shows nothing when focus passes through the groups with no change', () => {
      const { choice } = setup();
      leave(choice);
      expect(choice.error()).toBeNull();
    });

    it('shows nothing while focus moves inside the groups', () => {
      const { choice } = setup();
      choice.toggleLeague(league(1), true);
      choice.toggleLeague(league(1), false);
      const group = document.createElement('div');
      const inside = document.createElement('button');
      group.append(inside);
      choice.leftGroup({ currentTarget: group, relatedTarget: inside } as unknown as FocusEvent);
      expect(choice.error()).toBeNull();
    });

    it('names the kinds offered in the organization', () => {
      const { choice } = setup({ tournaments: [program('pg_1')], camps: [program('pg_2')] });
      choice.toggleLeague(league(1), true);
      choice.toggleLeague(league(1), false);
      leave(choice);
      expect(choice.error()).toBe('Choose at least one league, season, tournament, or camp.');
    });

    it('clears as soon as one box is checked', () => {
      const { choice } = setup();
      choice.toggleLeague(league(1), true);
      choice.toggleLeague(league(1), false);
      leave(choice);
      choice.toggleLeague(league(2), true);
      expect(choice.error()).toBeNull();
    });

    it('does not come back when the last box is unchecked, until focus leaves again', () => {
      const { choice } = setup();
      choice.toggleLeague(league(1), true);
      leave(choice);
      choice.toggleLeague(league(1), false);
      expect(choice.error()).toBeNull();
      leave(choice);
      expect(choice.error()).toBe('Choose at least one league or season.');
    });

    it('is shown by submitted(), which returns whether the choice is invalid', () => {
      const { choice } = setup();
      expect(choice.submitted()).toBe(true);
      expect(choice.error()).toBe('Choose at least one league or season.');
      choice.toggleLeague(league(2), true);
      expect(choice.submitted()).toBe(false);
      expect(choice.error()).toBeNull();
    });

    it('is absent while the choice is not active', () => {
      const { choice, active } = setup();
      choice.toggleLeague(league(1), true);
      choice.toggleLeague(league(1), false);
      active.set(false);
      leave(choice);
      expect(choice.submitted()).toBe(false);
      expect(choice.error()).toBeNull();
    });
  });

  describe('the server error', () => {
    it('shows until a box is toggled', () => {
      const { choice } = setup();
      choice.toggleLeague(league(1), true);
      choice.setServerError('Pick a league you can see.');
      expect(choice.error()).toBe('Pick a league you can see.');
      choice.toggleLeague(league(2), true);
      expect(choice.error()).toBeNull();
    });

    it('shows until a program box is toggled', () => {
      const { choice } = setup({ camps: [program('pg_2')] });
      choice.setServerError('Refused.');
      choice.toggleCamp(program('pg_2'), true);
      expect(choice.error()).toBeNull();
    });

    it('shows until active changes', () => {
      const { choice, active } = setup();
      choice.setServerError('Refused.');
      expect(choice.error()).toBe('Refused.');
      active.set(false);
      expect(choice.error()).toBeNull();
      active.set(true);
      expect(choice.error()).toBeNull();
    });
  });

  describe('ids()', () => {
    it('returns the chosen ids in list order, whatever order they were checked in', () => {
      const { choice } = setup({
        tournaments: [program('t1'), program('t2')],
        camps: [program('c1')],
      });
      choice.toggleLeague(league(3), true);
      choice.toggleLeague(league(1), true);
      choice.toggleCamp(program('c1'), true);
      choice.toggleTournament(program('t2'), true);
      choice.toggleTournament(program('t1'), true);
      expect(choice.ids()).toEqual({
        leagueIds: [league(1), league(3)],
        seasonIds: [],
        programIds: [program('t1'), program('t2'), program('c1')],
      });
    });

    it('lists chosen training programs after camps', () => {
      const { choice, camps, trainings } = setup();
      camps.set([program('c1')]);
      trainings.set([program('r1')]);
      choice.toggleTraining(program('r1'), true);
      choice.toggleCamp(program('c1'), true);
      expect(choice.ids().programIds).toEqual([program('c1'), program('r1')]);
    });

    it('always returns programIds as an array', () => {
      const { choice } = setup();
      choice.toggleLeague(league(1), true);
      expect(choice.ids()).toEqual({ leagueIds: [league(1)], seasonIds: [], programIds: [] });
    });

    it('drops an id that is no longer listed', () => {
      const { choice, leagues } = setup();
      choice.toggleLeague(league(1), true);
      choice.toggleLeague(league(2), true);
      leagues.set([league(2), league(3)]);
      expect(choice.ids().leagueIds).toEqual([league(2)]);
    });
  });

  it('offers a kind only when the organization has one', () => {
    const { choice, camps } = setup({ tournaments: [program('t1')] });
    expect(choice.offers()).toEqual({ tournaments: true, camps: false, trainings: false });
    camps.set([program('c1')]);
    expect(choice.offers().camps).toBe(true);
  });

  it('clear() resets the choice and the shown state', () => {
    const { choice } = setup();
    choice.toggleLeague(league(1), true);
    choice.toggleLeague(league(1), false);
    leave(choice);
    choice.toggleLeague(league(2), true);
    choice.toggleLeague(league(2), false);
    choice.setServerError('Refused.');
    choice.clear();
    expect(choice.ids()).toEqual({ leagueIds: [], seasonIds: [], programIds: [] });
    expect(choice.error()).toBeNull();
    leave(choice);
    expect(choice.error()).toBeNull();
  });

  describe('single seasons', () => {
    const season = (n: number, of = 1) => ({
      seasonId: `se_${n}` as Id<'seasons'>,
      name: `Season ${n}`,
      leagueId: league(of),
      leagueName: `League ${of}`,
    });

    it('count as a choice, and are sent beside other leagues', () => {
      const { choice } = setup();
      choice.toggleSeason(season(1), true);
      expect(choice.submitted()).toBe(false);
      choice.toggleSeason(season(2, 2), true);
      choice.toggleLeague(league(3), true);
      choice.toggleSeason(season(1), false);
      expect(choice.ids()).toEqual({
        leagueIds: [league(3)],
        seasonIds: ['se_2'],
        programIds: [],
      });
    });

    it('go when their league is checked, and do not come back when it is unchecked', () => {
      const { choice } = setup();
      choice.toggleSeason(season(1), true);
      choice.toggleSeason(season(2, 2), true);
      choice.toggleLeague(league(1), true);
      choice.toggleLeague(league(1), false);
      expect(choice.ids()).toEqual({ leagueIds: [], seasonIds: ['se_2'], programIds: [] });
    });

    it('show the error once none is left', () => {
      const { choice } = setup();
      choice.toggleSeason(season(1), true);
      choice.toggleSeason(season(1), false);
      leave(choice);
      expect(choice.error()).toBe('Choose at least one league or season.');
    });

    it('go with clear()', () => {
      const { choice } = setup();
      choice.toggleSeason(season(1), true);
      choice.clear();
      expect(choice.ids().seasonIds).toEqual([]);
    });
  });
});
