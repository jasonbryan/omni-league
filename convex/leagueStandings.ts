import type { Id } from './_generated/dataModel';
import { query } from './_generated/server';
import { SEASON_GAMES_LIMIT } from './lib/leagueGameInput';
import { getLeagueStandingsReturns } from './lib/publicPage';
import { findSeasonBySlugs, seasonSlugsValidator } from './lib/seasonLookup';
import {
  LEAGUE_STANDINGS_NOTES,
  standingsCells,
  standingsColumns,
  standingsOf,
} from './lib/standings';

// eslint-disable-next-line @convex-dev/require-access-control -- deliberately public: a published season's standings, read by an anonymous public page, with no identity read and no ids returned.
export const forSeason = query({
  args: seasonSlugsValidator.fields,
  returns: getLeagueStandingsReturns,
  handler: async (ctx, slugs) => {
    const found = await findSeasonBySlugs(ctx, slugs);
    if (found?.league.status !== 'published' || found.season.status !== 'published') return null;
    const { sport } = found.league;
    const games = await ctx.db
      .query('leagueGames')
      .withIndex('by_seasonId_and_status_and_date_and_startTime', (q) =>
        q.eq('seasonId', found.season._id).eq('status', 'published'),
      )
      .take(SEASON_GAMES_LIMIT);
    const playing = new Set(games.flatMap(({ teamAId, teamBId }) => [teamAId, teamBId]));
    const teams = (await Promise.all([...playing].map((id) => ctx.db.get('teams', id))))
      .filter((team) => team !== null)
      // Name order stands where pools use seed order, so level teams are listed by name.
      .sort((a, b) => (a.sortName < b.sortName ? -1 : a.sortName > b.sortName ? 1 : 0));
    const names = new Map<string, string>(teams.map((team) => [team._id, team.name]));
    const results = games.flatMap(({ teamAId, teamBId, score }) =>
      score ? [{ teamIds: [teamAId, teamBId] as [Id<'teams'>, Id<'teams'>], score }] : [],
    );
    return {
      columns: standingsColumns(sport),
      rows: standingsOf(sport, [...names.keys()], results).map((row) => ({
        place: row.place,
        name: names.get(row.teamId) ?? '',
        cells: standingsCells(sport, row),
      })),
      hasResult: results.length > 0,
      note: LEAGUE_STANDINGS_NOTES[sport],
    };
  },
});
