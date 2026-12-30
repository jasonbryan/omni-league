import { ConvexError, v, type Infer } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { mutation, query, type QueryCtx } from './_generated/server';
import {
  requireSeasonMemberOrOrganizer,
  requireStatLineEditor,
  type TeamReader,
} from './lib/access';
import { requireNotArchived } from './lib/archived';
import { forbidden } from './lib/forbidden';
import { resultViewOf } from './lib/leagueGameResults';
import { minorNameKey } from './lib/minorName';
import { rosterEntryName, seesFullMinorNames } from './lib/rosterNames';
import type { StatField } from './lib/sports';
import {
  STAT_LINE_MESSAGES,
  checkStatValues,
  gameTakesNoStatLines,
  shownStatValues,
  statFieldValidator,
  statFieldsOf,
  statLinesLockAt,
  statValuesValidator,
} from './lib/statLineInput';
import { enteredAtOf, saveStatLines, statLinesOfGame } from './lib/statLineWrites';
import { activeRosterEntryIds, rosteredEntriesOf } from './lib/teamConfirmation';

type ReadCtx = Pick<QueryCtx, 'db'>;
type Entry = Doc<'rosterEntries'>;

const lineValidator = v.object({
  rosterEntryId: v.id('rosterEntries'),
  values: statValuesValidator,
});

type Line = Infer<typeof lineValidator>;

const editorValidator = v.object({
  /** The first moment a save is refused. The page compares it with its own clock, because a query is not rerun as time passes. */
  lockAt: v.number(),
  /** The team's rostered players, the captain first. Only an active one may have a new line. */
  entries: v.array(
    v.object({ rosterEntryId: v.id('rosterEntries'), name: v.string(), active: v.boolean() }),
  ),
});

const teamStatLinesValidator = v.object({
  teamId: v.id('teams'),
  name: v.string(),
  /** What a save sends back as `expected`; `null` while the team has no line. */
  enteredAt: v.union(v.null(), v.number()),
  /** Also of players who have left the roster since. */
  lines: v.array(
    v.object({
      rosterEntryId: v.id('rosterEntries'),
      name: v.string(),
      values: statValuesValidator,
    }),
  ),
  /** Set on the team whose captain the caller is, and on both for an organizer. */
  editor: v.optional(editorValidator),
});

type TeamStatLines = Infer<typeof teamStatLinesValidator>;

const gameStatLinesValidator = v.object({
  /** The sport's stats, in the order they show. With none, a line says only who played. */
  fields: v.array(statFieldValidator),
  teams: v.array(teamStatLinesValidator),
});

function captainFirst({ captainUserId }: Doc<'teams'>, entries: readonly Entry[]): Entry[] {
  const isCaptain = ({ userId, minorName }: Entry) =>
    userId === captainUserId && minorName === undefined;
  return [...entries].sort(
    (a, b) => Number(isCaptain(b)) - Number(isCaptain(a)) || a._creationTime - b._creationTime,
  );
}

async function teamStatLines(
  ctx: ReadCtx,
  team: Doc<'teams'>,
  {
    reader,
    fields,
    stored,
    lockAt,
  }: {
    reader: TeamReader;
    fields: readonly StatField[];
    stored: readonly Doc<'statLines'>[];
    /** `null` for a caller who may not edit the team's lines. */
    lockAt: number | null;
  },
): Promise<TeamStatLines> {
  const own = stored.filter(({ teamId }) => teamId === team._id);
  const valuesOf = new Map(own.map(({ rosterEntryId, values }) => [rosterEntryId, values]));
  const named = async (entry: Entry) => ({
    rosterEntryId: entry._id,
    name: await rosterEntryName(ctx, entry, {
      fullMinorNames: seesFullMinorNames(reader, team._id),
    }),
  });
  const lined = await Promise.all(
    [...valuesOf.keys()].map((id) => ctx.db.get('rosterEntries', id)),
  );
  const lines = [];
  for (const entry of captainFirst(
    team,
    lined.filter((each) => each !== null),
  )) {
    lines.push({
      ...(await named(entry)),
      values: shownStatValues(fields, valuesOf.get(entry._id) ?? {}),
    });
  }
  const shown = { teamId: team._id, name: team.name, enteredAt: enteredAtOf(own), lines };
  if (lockAt === null) return shown;
  const active = await activeRosterEntryIds(ctx, team);
  const entries = [];
  for (const entry of captainFirst(team, await rosteredEntriesOf(ctx, team._id))) {
    entries.push({ ...(await named(entry)), active: active.has(entry._id) });
  }
  return { ...shown, editor: { lockAt, entries } };
}

/** Both teams' lines of a game, team A's first, for everyone in the season. None shows while the game has no result or a forfeit. */
export const forGame = query({
  args: { gameId: v.id('leagueGames') },
  returns: gameStatLinesValidator,
  handler: async (ctx, { gameId }): Promise<Infer<typeof gameStatLinesValidator>> => {
    const game = await ctx.db.get('leagueGames', gameId);
    const league = game && (await ctx.db.get('leagues', game.leagueId));
    const season = game && (await ctx.db.get('seasons', game.seasonId));
    const teamA = game && (await ctx.db.get('teams', game.teamAId));
    const teamB = game && (await ctx.db.get('teams', game.teamBId));
    if (!game || !league || !season || !teamA || !teamB) throw forbidden();
    const reader = await requireSeasonMemberOrOrganizer(ctx, teamA);
    if (game.status !== 'published') throw forbidden();
    const { organizes, user } = reader;
    const fields = statFieldsOf(league.sport);
    const result = resultViewOf(game);
    if (result === null || gameTakesNoStatLines(result)) {
      const none = ({ _id: teamId, name }: Doc<'teams'>) => ({
        teamId,
        name,
        enteredAt: null,
        lines: [],
      });
      return { fields: [...fields], teams: [none(teamA), none(teamB)] };
    }
    const { resultEnteredAt } = result;
    const stored = await statLinesOfGame(ctx, gameId);
    const teams = [];
    for (const team of [teamA, teamB]) {
      const mayEdit =
        league.status !== 'archived' && (organizes || team.captainUserId === user._id);
      const lockAt = mayEdit
        ? statLinesLockAt({ resultEnteredAt, seasonEndDate: season.endDate, organizes })
        : null;
      teams.push(await teamStatLines(ctx, team, { reader, fields, stored, lockAt }));
    }
    return { fields: [...fields], teams };
  },
});

function refuse(refusal: {
  code: string;
  message: string;
  field?: string;
  rosterEntryId?: Id<'rosterEntries'>;
}): never {
  throw new ConvexError({ ...refusal });
}

/** One key for every entry a person has had: a guardian's minors are told apart by name. */
const personOf = ({ userId, minorName }: Entry): string =>
  minorName === undefined ? userId : `${userId} ${minorNameKey(minorName)}`;

/** The team's own entries, in the order of the lines. */
async function entriesOfLines(
  ctx: ReadCtx,
  teamId: Id<'teams'>,
  lines: readonly Line[],
): Promise<Entry[]> {
  const entries = [];
  for (const { rosterEntryId } of lines) {
    const entry = await ctx.db.get('rosterEntries', rosterEntryId);
    if (entry?.teamId !== teamId) throw new Error('Not allowed');
    entries.push(entry);
  }
  if (new Set(entries.map(({ _id }) => _id)).size < entries.length) throw new Error('Not allowed');
  return entries;
}

/** The people who have one of `lines`. */
async function peopleWith(ctx: ReadCtx, lines: readonly Doc<'statLines'>[]): Promise<Set<string>> {
  const people = new Set<string>();
  for (const { rosterEntryId } of lines) {
    const entry = await ctx.db.get('rosterEntries', rosterEntryId);
    if (entry) people.add(personOf(entry));
  }
  return people;
}

/** Replaces the team's lines of the game. The line of a player who is not active any more is kept as it is. */
export const save = mutation({
  args: {
    gameId: v.id('leagueGames'),
    teamId: v.id('teams'),
    /** The team's `enteredAt` the page was shown, absent when it had no line. */
    expected: v.optional(v.number()),
    lines: v.array(lineValidator),
  },
  returns: v.object({
    /** What Undo sends back as `expected`; `null` when no line is left. */
    enteredAt: v.union(v.null(), v.number()),
    /** The lines this replaced, which Undo puts back. */
    earlier: v.array(lineValidator),
  }),
  handler: async (ctx, { gameId, teamId, expected, lines }) => {
    const access = requireNotArchived(await requireStatLineEditor(ctx, { gameId, teamId }));
    const { game, season, league, team, user, organizes } = access;
    const entries = await entriesOfLines(ctx, teamId, lines);

    const result = resultViewOf(game);
    const closed = gameTakesNoStatLines(result);
    if (closed) refuse(closed);
    const { resultEnteredAt } = result!;
    const lockAt = statLinesLockAt({ resultEnteredAt, seasonEndDate: season.endDate, organizes });
    if (Date.now() >= lockAt) {
      refuse({ code: 'statLinesLocked', message: STAT_LINE_MESSAGES.statLinesLocked });
    }
    const stored = await statLinesOfGame(ctx, gameId);
    const own = stored.filter((line) => line.teamId === teamId);
    if ((expected ?? null) !== enteredAtOf(own)) {
      refuse({ code: 'statLinesChanged', message: STAT_LINE_MESSAGES.statLinesChanged });
    }

    const active = await activeRosterEntryIds(ctx, team);
    const replaced = own.filter(({ rosterEntryId }) => active.has(rosterEntryId));
    const people = await peopleWith(
      ctx,
      stored.filter((line) => !replaced.includes(line)),
    );
    const fields = statFieldsOf(league.sport);
    for (const [index, entry] of entries.entries()) {
      const rosterEntryId = entry._id;
      const refuseEntry = async (
        code: 'entryNotRostered' | 'entryNotActive' | 'alreadyHasLine',
      ) => {
        const name = await rosterEntryName(ctx, entry, { fullMinorNames: false });
        return refuse({ code, message: STAT_LINE_MESSAGES[code](name), rosterEntryId });
      };
      if (entry.status !== 'rostered') await refuseEntry('entryNotRostered');
      if (!active.has(rosterEntryId)) await refuseEntry('entryNotActive');
      const person = personOf(entry);
      if (people.has(person)) await refuseEntry('alreadyHasLine');
      people.add(person);
      const invalid = checkStatValues(fields, lines[index].values);
      if (invalid) refuse({ ...invalid, rosterEntryId });
    }

    const enteredAt = await saveStatLines(ctx, game, {
      teamId,
      enteredByUserId: user._id,
      lines,
      replaced,
      kept: own.filter((line) => !replaced.includes(line)),
    });
    const earlier = replaced.map(({ rosterEntryId, values }) => ({
      rosterEntryId,
      values: shownStatValues(fields, values),
    }));
    return { enteredAt, earlier };
  },
});
