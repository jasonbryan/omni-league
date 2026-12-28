import { TestBed } from '@angular/core/testing';
import { ConvexError } from 'convex/values';
import type { Id } from '../../../../convex/_generated/dataModel';
import type { ScoreField, Sport } from '../../../../convex/lib/sports';
import { GameResultDraft } from './game-result-state';

const TEAMS = ['t_shore', 't_tide'] as unknown as readonly [Id<'teams'>, Id<'teams'>];

const refusal = (field: ScoreField) =>
  new ConvexError({ code: 'invalidScore', field, message: 'Enter the score of set 2.' });

/** A draft with a score the page accepts, which the server then refuses on one field. */
async function refused(sport: Sport, setsPerGame: number, field: ScoreField) {
  const draft = TestBed.runInInjectionContext(
    () =>
      new GameResultDraft(
        () => sport,
        () => setsPerGame,
      ),
  );
  const won = setsPerGame === 3 ? { a1: '21', b1: '18', a2: '21', b2: '18' } : {};
  draft.model.update((model) => ({ ...model, a1: '21', b1: '18', ...won }));
  const outcome = await draft.submit(true, TEAMS, () => Promise.reject(refusal(field)));
  const errors = Object.entries(draft.errors).flatMap(([name, error]) =>
    error() === null ? [] : [[name, error()]],
  );
  return { outcome, errors };
}

describe('GameResultDraft, a score the server refuses', () => {
  it.each([
    ['set2', 'set1', 'a1'],
    ['set3', 'set1', 'a1'],
    ['score', 'set1', 'a1'],
    ['set1', 'set1', 'a1'],
  ] as const)('on %s of a one-set form shows the words under %s', async (field, shownOn, focus) => {
    expect(await refused('beachVolleyball', 1, field)).toEqual({
      outcome: { sent: false, focus },
      errors: [[shownOn, 'Enter the score of set 2.']],
    });
  });

  it('keeps a field the form renders', async () => {
    expect(await refused('beachVolleyball', 3, 'set2')).toEqual({
      outcome: { sent: false, focus: 'a2' },
      errors: [['set2', 'Enter the score of set 2.']],
    });
  });

  it('on a set of a goals form shows the words with the goals', async () => {
    expect(await refused('soccer', 1, 'set2')).toEqual({
      outcome: { sent: false, focus: 'a1' },
      errors: [['a', 'Enter the score of set 2.']],
    });
  });
});
