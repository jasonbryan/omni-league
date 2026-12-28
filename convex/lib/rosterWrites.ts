// The only writer of `teams`, `rosterEntries`, `teamInvites`, `freeAgents`, `waitlistEntries`, `teams.rosterCount`,
// `teams.pendingInviteCount`, `seasons.teamCount`, `seasons.waitlistCount`, `seasons.maxTeams`, `seasons.maxRosterSize`,
// `tournaments.teamCount`, and `tournaments.waitlistCount` once the season or tournament exists, so the counters, the team and roster limits, the
// one-place-per-season-or-tournament rule, and one pending invite per address hold for every way onto a roster.
import { ConvexError } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import {
  assertFreeAgentPayable,
  awaitsFreeAgentPayment,
  freeAgentPaid,
  type FreeAgentPaid,
} from '../payments/freeAgent';
import { attachFreeAgentMark, detachFreeAgentMark } from '../payments/offline';
import { assertEntriesPayable } from '../payments/playerEntry';
import { assertTeamPlacePayable } from '../payments/teamPlace';
import { refreshTeamConfirmation, type EntryPlace } from './feeAssessmentWrites';
import {
  MAX_MINORS_PER_GUARDIAN_IN_SEASON,
  MINOR_MESSAGES,
  minorInMessage,
  minorLimitMessage,
  minorNameKey,
  type MinorScope,
  type MinorInSeasonRefusal,
  type MinorLimitRefusal,
  type NothingChosenRefusal,
} from './minorName';
import { parentFieldsOf } from './parent';
import type { RosterEntrySource } from './rosterEntry';
import { attachFreeAgentPayment, detachFreeAgentPayment } from './paymentWrites';
import { WAITLIST_READ_LIMIT } from './waitlist';
import {
  checkMaxRosterSizeFor,
  SEASON_MESSAGES,
  seasonHasRoom,
  seasonIsFull,
  teamIsFull,
  type SeasonInputError,
} from './seasonInput';
import { deleteStatLinesOfEntry } from './statLineWrites';
import { TEAM_INVITE_MESSAGES, type TeamInviteInputError } from './teamInviteInput';
import { bracketExists } from './tournamentBracket';
import { tournamentHasRoom, tournamentIsFull } from './tournamentInput';
import {
  TEAM_MESSAGES,
  teamSortName,
  type AlreadyFreeAgentRefusal,
  type AlreadyPlacedRefusal,
  type AlreadyPromotedRefusal,
  type BracketCreatedRefusal,
  type FreeAgentUnpaidRefusal,
  type NoRoomRefusal,
  type OnWaitlistRefusal,
  type RosterRefusal,
  type SeasonFullRefusal,
  type TeamFullRefusal,
  type TeamNameError,
  type TournamentFullRefusal,
  type WaitingFreeAgentRefusal,
} from './teamInput';

type ReadCtx = Pick<QueryCtx, 'db'>;

export const BACKFILL_TEAM_COUNT_SCAN_LIMIT = 1000;

/** Reads one person's newest adult entries in a tournament, removed ones included; a rostered one is the newest. */
export const TOURNAMENT_ENTRIES_READ_LIMIT = 100;

// Season rules and counters have no meaning for a tournament team, so a season-only caller that reaches one refuses.
function seasonIdOf(row: { seasonId?: Id<'seasons'> | undefined }): Id<'seasons'> {
  if (row.seasonId === undefined) throw new Error('Not allowed');
  return row.seasonId;
}

export function isMinorEntry(entry: Doc<'rosterEntries'>): boolean {
  return entry.minorName !== undefined;
}

/** A minor's entry carries the guardian's user id, so only an entry without `minorName` places the person themself. */
export async function adultEntryInSeason(
  ctx: ReadCtx,
  seasonId: Id<'seasons'>,
  userId: Id<'users'>,
): Promise<Doc<'rosterEntries'> | null> {
  return ctx.db
    .query('rosterEntries')
    .withIndex('by_seasonId_and_userId_and_minorName_and_status', (q) =>
      q
        .eq('seasonId', seasonId)
        .eq('userId', userId)
        .eq('minorName', undefined)
        .eq('status', 'rostered'),
    )
    .first();
}

export async function adultEntryInTournament(
  ctx: ReadCtx,
  tournamentId: Id<'tournaments'>,
  userId: Id<'users'>,
): Promise<Doc<'rosterEntries'> | null> {
  const entries = await ctx.db
    .query('rosterEntries')
    .withIndex('by_tournamentId_and_userId_and_minorName', (q) =>
      q.eq('tournamentId', tournamentId).eq('userId', userId).eq('minorName', undefined),
    )
    .order('desc')
    .take(TOURNAMENT_ENTRIES_READ_LIMIT);
  return entries.find((entry) => entry.status === 'rostered') ?? null;
}

/** Removed ones included; `addMinorEntry` keeps them within `MAX_MINORS_PER_GUARDIAN_IN_SEASON`, and no adult entry a re-invited guardian piles up can push one out of the read. */
async function minorEntriesInTournament(
  ctx: ReadCtx,
  tournamentId: Id<'tournaments'>,
  guardianUserId: Id<'users'>,
): Promise<Doc<'rosterEntries'>[]> {
  return ctx.db
    .query('rosterEntries')
    .withIndex('by_tournamentId_and_userId_and_minorName', (q) =>
      q.eq('tournamentId', tournamentId).eq('userId', guardianUserId).gte('minorName', ''),
    )
    .take(MAX_MINORS_PER_GUARDIAN_IN_SEASON);
}

export async function rosteredEntriesInTournament(
  ctx: ReadCtx,
  tournamentId: Id<'tournaments'>,
  userId: Id<'users'>,
): Promise<Doc<'rosterEntries'>[]> {
  const adult = await adultEntryInTournament(ctx, tournamentId, userId);
  const minors = await minorEntriesInTournament(ctx, tournamentId, userId);
  const rosteredMinors = minors.filter((entry) => entry.status === 'rostered');
  return adult ? [adult, ...rosteredMinors] : rosteredMinors;
}

export async function adultEntryInTeamParent(
  ctx: ReadCtx,
  team: Doc<'teams'>,
  userId: Id<'users'>,
): Promise<Doc<'rosterEntries'> | null> {
  return team.tournamentId !== undefined
    ? adultEntryInTournament(ctx, team.tournamentId, userId)
    : adultEntryInSeason(ctx, seasonIdOf(team), userId);
}

export async function rosteredEntriesInTeamParent(
  ctx: ReadCtx,
  team: Doc<'teams'>,
  userId: Id<'users'>,
): Promise<Doc<'rosterEntries'>[]> {
  return team.tournamentId !== undefined
    ? rosteredEntriesInTournament(ctx, team.tournamentId, userId)
    : rosteredEntriesInSeason(ctx, seasonIdOf(team), userId);
}

/** Removed ones included; `addMinorEntry` keeps them within `MAX_MINORS_PER_GUARDIAN_IN_SEASON`. */
async function minorEntriesInSeason(
  ctx: ReadCtx,
  seasonId: Id<'seasons'>,
  guardianUserId: Id<'users'>,
): Promise<Doc<'rosterEntries'>[]> {
  return ctx.db
    .query('rosterEntries')
    .withIndex('by_seasonId_and_userId_and_minorName_and_status', (q) =>
      q.eq('seasonId', seasonId).eq('userId', guardianUserId).gte('minorName', ''),
    )
    .take(MAX_MINORS_PER_GUARDIAN_IN_SEASON);
}

async function minorEntriesIn(
  ctx: ReadCtx,
  parent: { seasonId?: Id<'seasons'> | undefined; tournamentId?: Id<'tournaments'> | undefined },
  guardianUserId: Id<'users'>,
): Promise<Doc<'rosterEntries'>[]> {
  return parent.tournamentId !== undefined
    ? minorEntriesInTournament(ctx, parent.tournamentId, guardianUserId)
    : minorEntriesInSeason(ctx, seasonIdOf(parent), guardianUserId);
}

const scopeOf = (parent: { tournamentId?: Id<'tournaments'> | undefined }): MinorScope =>
  parent.tournamentId !== undefined ? 'tournament' : 'season';

export async function rosteredEntriesInSeason(
  ctx: ReadCtx,
  seasonId: Id<'seasons'>,
  userId: Id<'users'>,
): Promise<Doc<'rosterEntries'>[]> {
  const adult = await adultEntryInSeason(ctx, seasonId, userId);
  const minors = await minorEntriesInSeason(ctx, seasonId, userId);
  const rosteredMinors = minors.filter((entry) => entry.status === 'rostered');
  return adult ? [adult, ...rosteredMinors] : rosteredMinors;
}

export async function teamWithSortName(
  ctx: ReadCtx,
  seasonId: Id<'seasons'>,
  name: string,
): Promise<Doc<'teams'> | null> {
  return ctx.db
    .query('teams')
    .withIndex('by_seasonId_and_sortName', (q) =>
      q.eq('seasonId', seasonId).eq('sortName', teamSortName(name)),
    )
    .first();
}

export async function freeAgentInSeason(
  ctx: ReadCtx,
  seasonId: Id<'seasons'>,
  userId: Id<'users'>,
): Promise<Doc<'freeAgents'> | null> {
  return ctx.db
    .query('freeAgents')
    .withIndex('by_seasonId_and_userId', (q) => q.eq('seasonId', seasonId).eq('userId', userId))
    .unique();
}

/** Every way onto a roster or a waitlist refuses a waiting captain, so a waiting entry, when there is one, is the caller's newest. */
export async function waitingEntryInSeason(
  ctx: ReadCtx,
  seasonId: Id<'seasons'>,
  userId: Id<'users'>,
): Promise<Doc<'waitlistEntries'> | null> {
  const newest = await ctx.db
    .query('waitlistEntries')
    .withIndex('by_seasonId_and_userId', (q) => q.eq('seasonId', seasonId).eq('userId', userId))
    .order('desc')
    .first();
  return newest?.status === 'waiting' ? newest : null;
}

export async function waitingEntryInTournament(
  ctx: ReadCtx,
  tournamentId: Id<'tournaments'>,
  userId: Id<'users'>,
): Promise<Doc<'waitlistEntries'> | null> {
  const newest = await ctx.db
    .query('waitlistEntries')
    .withIndex('by_tournamentId_and_userId', (q) =>
      q.eq('tournamentId', tournamentId).eq('userId', userId),
    )
    .order('desc')
    .first();
  return newest?.status === 'waiting' ? newest : null;
}

async function waitingEntriesUpTo(
  ctx: ReadCtx,
  entry: Doc<'waitlistEntries'>,
): Promise<Doc<'waitlistEntries'>[]> {
  const { tournamentId } = entry;
  if (tournamentId !== undefined) {
    return ctx.db
      .query('waitlistEntries')
      .withIndex('by_tournamentId_and_status_and_requestedAt', (q) =>
        q
          .eq('tournamentId', tournamentId)
          .eq('status', 'waiting')
          .lte('requestedAt', entry.requestedAt),
      )
      .take(WAITLIST_READ_LIMIT);
  }
  const seasonId = seasonIdOf(entry);
  return ctx.db
    .query('waitlistEntries')
    .withIndex('by_seasonId_and_status_and_requestedAt', (q) =>
      q.eq('seasonId', seasonId).eq('status', 'waiting').lte('requestedAt', entry.requestedAt),
    )
    .take(WAITLIST_READ_LIMIT);
}

/** 1 plus the waiting entries requested before this one; past the read limit it is the limit plus 1. */
export async function waitlistPosition(
  ctx: ReadCtx,
  entry: Doc<'waitlistEntries'>,
): Promise<number> {
  const upTo = await waitingEntriesUpTo(ctx, entry);
  const index = upTo.findIndex((row) => row._id === entry._id);
  return index === -1 ? upTo.length + 1 : index + 1;
}

async function waitingEntryWithSortName(
  ctx: ReadCtx,
  seasonId: Id<'seasons'>,
  name: string,
): Promise<Doc<'waitlistEntries'> | null> {
  const same = await ctx.db
    .query('waitlistEntries')
    .withIndex('by_seasonId_and_sortName', (q) =>
      q.eq('seasonId', seasonId).eq('sortName', teamSortName(name)),
    )
    .order('desc')
    .first();
  return same?.status === 'waiting' ? same : null;
}

async function waitingEntryInTournamentWithSortName(
  ctx: ReadCtx,
  tournamentId: Id<'tournaments'>,
  name: string,
): Promise<Doc<'waitlistEntries'> | null> {
  const same = await ctx.db
    .query('waitlistEntries')
    .withIndex('by_tournamentId_and_sortName', (q) =>
      q.eq('tournamentId', tournamentId).eq('sortName', teamSortName(name)),
    )
    .order('desc')
    .first();
  return same?.status === 'waiting' ? same : null;
}

type Refusal =
  | SeasonFullRefusal
  | TournamentFullRefusal
  | TeamFullRefusal
  | SeasonInputError
  | RosterRefusal
  | TeamNameError
  | TeamInviteInputError
  | WaitingFreeAgentRefusal
  | AlreadyFreeAgentRefusal
  | AlreadyPlacedRefusal
  | FreeAgentUnpaidRefusal
  | OnWaitlistRefusal
  | NoRoomRefusal
  | AlreadyPromotedRefusal
  | BracketCreatedRefusal
  | MinorInSeasonRefusal
  | MinorLimitRefusal
  | NothingChosenRefusal;

function refuse(refusal: Refusal): never {
  // Spread: `ConvexError` data must be a plain object value, which an interface is not.
  throw new ConvexError({ ...refusal });
}

async function assertNotRostered(
  ctx: ReadCtx,
  seasonId: Id<'seasons'>,
  userId: Id<'users'>,
  teamId: Id<'teams'> | null,
): Promise<void> {
  const existing = await adultEntryInSeason(ctx, seasonId, userId);
  if (!existing) return;
  const team = await ctx.db.get('teams', existing.teamId);
  const teamName = team?.name ?? '';
  if (existing.teamId === teamId) {
    refuse({ code: 'alreadyOnTeam', teamName, message: TEAM_MESSAGES.alreadyOnTeam });
  }
  refuse({
    code: 'alreadyOnAnotherTeam',
    teamName,
    message: TEAM_MESSAGES.alreadyOnAnotherTeam(teamName),
  });
}

async function assertNotRosteredInTournament(
  ctx: ReadCtx,
  tournamentId: Id<'tournaments'>,
  userId: Id<'users'>,
  teamId: Id<'teams'> | null,
): Promise<void> {
  const existing = await adultEntryInTournament(ctx, tournamentId, userId);
  if (!existing) return;
  const team = await ctx.db.get('teams', existing.teamId);
  const teamName = team?.name ?? '';
  if (existing.teamId === teamId) {
    refuse({ code: 'alreadyOnTeam', teamName, message: TEAM_MESSAGES.alreadyOnTeam });
  }
  refuse({
    code: 'alreadyOnAnotherTeam',
    teamName,
    message: TEAM_MESSAGES.alreadyOnAnotherTournamentTeam(teamName),
  });
}

async function assertNotWaitingFreeAgent(
  ctx: ReadCtx,
  seasonId: Id<'seasons'>,
  userId: Id<'users'>,
): Promise<void> {
  const freeAgent = await freeAgentInSeason(ctx, seasonId, userId);
  if (freeAgent?.status !== 'waiting') return;
  refuse({ code: 'waitingFreeAgent', message: TEAM_MESSAGES.waitingFreeAgent });
}

/** Only the promotion of the entry passes, because it marks the entry promoted first; so a waiting entry never belongs to someone on a team. */
async function assertNotWaitlisted(
  ctx: ReadCtx,
  seasonId: Id<'seasons'>,
  userId: Id<'users'>,
): Promise<void> {
  const entry = await waitingEntryInSeason(ctx, seasonId, userId);
  if (!entry) return;
  refuse({
    code: 'onWaitlist',
    teamName: entry.teamName,
    position: await waitlistPosition(ctx, entry),
    message: TEAM_MESSAGES.onWaitlist(entry.teamName),
  });
}

async function assertNotWaitlistedInTournament(
  ctx: ReadCtx,
  tournamentId: Id<'tournaments'>,
  userId: Id<'users'>,
): Promise<void> {
  const entry = await waitingEntryInTournament(ctx, tournamentId, userId);
  if (!entry) return;
  refuse({
    code: 'onWaitlist',
    teamName: entry.teamName,
    position: await waitlistPosition(ctx, entry),
    message: TEAM_MESSAGES.onTournamentWaitlist(entry.teamName),
  });
}

/** Read fresh: within one mutation an earlier entry has already raised the count, and concurrent writers conflict on this read and retry. */
async function assertTeamHasRoom(ctx: ReadCtx, teamId: Id<'teams'>): Promise<void> {
  const team = await ctx.db.get('teams', teamId);
  if (!team) throw new Error('No team has this id');
  // A tournament sets no roster maximum.
  if (team.seasonId === undefined) return;
  const season = await ctx.db.get('seasons', team.seasonId);
  if (!season) throw new Error('No season has this id');
  if (teamIsFull(team.rosterCount, season.maxRosterSize)) {
    refuse({ code: 'teamFull', message: TEAM_MESSAGES.teamFull });
  }
}

export interface NewTeam {
  /** Already checked with `checkTeamName`. */
  name: string;
  captainUserId: Id<'users'>;
}

/** `promotedEntryId` is the waiting entry being promoted, whose own name does not refuse it. */
async function assertTeamNameFree(
  ctx: ReadCtx,
  seasonId: Id<'seasons'>,
  name: string,
  promotedEntryId: Id<'waitlistEntries'> | null,
): Promise<void> {
  const team = await teamWithSortName(ctx, seasonId, name);
  const entry = await waitingEntryWithSortName(ctx, seasonId, name);
  const taken = team?.name ?? (entry && entry._id !== promotedEntryId ? entry.teamName : null);
  if (taken !== null) {
    refuse({ field: 'name', code: 'nameTaken', message: TEAM_MESSAGES.nameTaken(taken) });
  }
}

/** The checks a captain's own entry gets, run before a team or a waiting entry is written so a refusal writes nothing. */
async function assertCaptainHasNoPlace(
  ctx: ReadCtx,
  seasonId: Id<'seasons'>,
  captainUserId: Id<'users'>,
): Promise<void> {
  await assertNotRostered(ctx, seasonId, captainUserId, null);
  await assertNotWaitingFreeAgent(ctx, seasonId, captainUserId);
  await assertNotWaitlisted(ctx, seasonId, captainUserId);
}

// Read fresh: a caller's `Doc` may predate teams and waiting entries inserted since. Concurrent writers conflict on this read and retry.
async function currentSeason(ctx: ReadCtx, seasonId: Id<'seasons'>): Promise<Doc<'seasons'>> {
  const season = await ctx.db.get('seasons', seasonId);
  if (!season) throw new Error('No season has this id');
  return season;
}

interface InsertedTeam {
  teamId: Id<'teams'>;
  /** The captain's own entry. */
  rosterEntryId: Id<'rosterEntries'>;
}

async function insertTeam(
  ctx: MutationCtx,
  season: Doc<'seasons'>,
  { name, captainUserId }: NewTeam,
): Promise<InsertedTeam> {
  const teamId = await ctx.db.insert('teams', {
    organizationId: season.organizationId,
    leagueId: season.leagueId,
    seasonId: season._id,
    name,
    sortName: teamSortName(name),
    captainUserId,
    rosterCount: 0,
    pendingInviteCount: 0,
    createdAt: Date.now(),
  });
  await countTeam(ctx, season._id);
  const team = await ctx.db.get('teams', teamId);
  if (!team) throw new Error('No team has this id');
  const rosterEntryId = await addRosterEntry(ctx, team, {
    userId: captainUserId,
    source: 'captain',
    addedByUserId: captainUserId,
  });
  return { teamId, rosterEntryId };
}

/** A full season refuses; `registerTeamOrJoinWaitlist` puts the team on the waitlist instead. */
export async function insertTeamWithCaptain(
  ctx: MutationCtx,
  season: Doc<'seasons'>,
  newTeam: NewTeam,
): Promise<Id<'teams'>> {
  const current = await currentSeason(ctx, season._id);
  if (seasonIsFull(current)) refuse({ code: 'seasonFull', message: TEAM_MESSAGES.seasonFull });
  await assertTeamNameFree(ctx, season._id, newTeam.name, null);
  await assertCaptainHasNoPlace(ctx, season._id, newTeam.captainUserId);
  return (await insertTeam(ctx, current, newTeam)).teamId;
}

async function insertTournamentTeam(
  ctx: MutationCtx,
  tournament: Doc<'tournaments'>,
  { name, captainUserId }: NewTeam,
): Promise<InsertedTeam> {
  const teamId = await ctx.db.insert('teams', {
    organizationId: tournament.organizationId,
    tournamentId: tournament._id,
    name,
    sortName: teamSortName(name),
    captainUserId,
    rosterCount: 0,
    pendingInviteCount: 0,
    createdAt: Date.now(),
  });
  await countTournamentTeam(ctx, tournament._id);
  const team = await ctx.db.get('teams', teamId);
  if (!team) throw new Error('No team has this id');
  const rosterEntryId = await addRosterEntry(ctx, team, {
    userId: captainUserId,
    source: 'captain',
    addedByUserId: captainUserId,
  });
  return { teamId, rosterEntryId };
}

// Read fresh: a caller's `Doc` may predate teams inserted since. Concurrent writers conflict on this read and the patch of `teamCount`, and retry.
async function currentTournament(
  ctx: ReadCtx,
  tournamentId: Id<'tournaments'>,
): Promise<Doc<'tournaments'>> {
  const tournament = await ctx.db.get('tournaments', tournamentId);
  if (!tournament) throw new Error('No tournament has this id');
  return tournament;
}

/** `promotedEntryId` is the waiting entry being promoted, whose own name does not refuse it. */
async function assertTournamentTeamNameFree(
  ctx: ReadCtx,
  tournamentId: Id<'tournaments'>,
  name: string,
  promotedEntryId: Id<'waitlistEntries'> | null,
): Promise<void> {
  const team = await ctx.db
    .query('teams')
    .withIndex('by_tournamentId_and_sortName', (q) =>
      q.eq('tournamentId', tournamentId).eq('sortName', teamSortName(name)),
    )
    .first();
  const entry = await waitingEntryInTournamentWithSortName(ctx, tournamentId, name);
  const taken = team?.name ?? (entry && entry._id !== promotedEntryId ? entry.teamName : null);
  if (taken !== null) {
    refuse({
      field: 'name',
      code: 'nameTaken',
      message: TEAM_MESSAGES.tournamentNameTaken(taken),
    });
  }
}

/** The checks a captain's own entry gets, run before a team or a waiting entry is written so a refusal writes nothing. */
async function assertTournamentCaptainHasNoPlace(
  ctx: ReadCtx,
  tournamentId: Id<'tournaments'>,
  captainUserId: Id<'users'>,
): Promise<void> {
  await assertNotRosteredInTournament(ctx, tournamentId, captainUserId, null);
  await assertNotWaitlistedInTournament(ctx, tournamentId, captainUserId);
}

/** A full tournament refuses; `registerTournamentTeamOrJoinWaitlist` puts the team on the waitlist instead. The registration window is the caller's to check. */
export async function insertTournamentTeamWithCaptain(
  ctx: MutationCtx,
  tournament: Doc<'tournaments'>,
  newTeam: NewTeam,
): Promise<Id<'teams'>> {
  const current = await currentTournament(ctx, tournament._id);
  if (tournamentIsFull(current)) {
    refuse({ code: 'tournamentFull', message: TEAM_MESSAGES.tournamentFull });
  }
  await assertTournamentTeamNameFree(ctx, current._id, newTeam.name, null);
  await assertTournamentCaptainHasNoPlace(ctx, current._id, newTeam.captainUserId);
  await assertTeamPlacePayable(ctx, current);
  return (await insertTournamentTeam(ctx, current, newTeam)).teamId;
}

interface Waitlisted {
  status: 'waitlisted';
  position: number;
}

export type Registration = ({ status: 'registered' } & InsertedTeam) | Waitlisted;

/** The registration window is the caller's to check. */
export async function registerTournamentTeamOrJoinWaitlist(
  ctx: MutationCtx,
  tournament: Doc<'tournaments'>,
  newTeam: NewTeam,
): Promise<Registration> {
  const current = await currentTournament(ctx, tournament._id);
  await assertTournamentTeamNameFree(ctx, current._id, newTeam.name, null);
  await assertTournamentCaptainHasNoPlace(ctx, current._id, newTeam.captainUserId);
  if (!tournamentIsFull(current)) {
    await assertTeamPlacePayable(ctx, current);
    return { status: 'registered', ...(await insertTournamentTeam(ctx, current, newTeam)) };
  }
  const entryId = await ctx.db.insert('waitlistEntries', {
    organizationId: current.organizationId,
    tournamentId: current._id,
    userId: newTeam.captainUserId,
    teamName: newTeam.name,
    sortName: teamSortName(newTeam.name),
    status: 'waiting',
    requestedAt: Date.now(),
  });
  await changeTournamentWaitlistCount(ctx, current._id, 1);
  const entry = await ctx.db.get('waitlistEntries', entryId);
  if (!entry) throw new Error('No waitlist entry has this id');
  return { status: 'waitlisted', position: await waitlistPosition(ctx, entry) };
}

export async function registerTeamOrJoinWaitlist(
  ctx: MutationCtx,
  season: Doc<'seasons'>,
  newTeam: NewTeam,
): Promise<Registration> {
  const current = await currentSeason(ctx, season._id);
  await assertTeamNameFree(ctx, season._id, newTeam.name, null);
  await assertCaptainHasNoPlace(ctx, season._id, newTeam.captainUserId);
  if (!seasonIsFull(current)) {
    await assertTeamPlacePayable(ctx, current);
    return { status: 'registered', ...(await insertTeam(ctx, current, newTeam)) };
  }
  const entryId = await ctx.db.insert('waitlistEntries', {
    organizationId: current.organizationId,
    seasonId: current._id,
    userId: newTeam.captainUserId,
    teamName: newTeam.name,
    sortName: teamSortName(newTeam.name),
    status: 'waiting',
    requestedAt: Date.now(),
  });
  await changeWaitlistCount(ctx, current._id, 1);
  const entry = await ctx.db.get('waitlistEntries', entryId);
  if (!entry) throw new Error('No waitlist entry has this id');
  return { status: 'waitlisted', position: await waitlistPosition(ctx, entry) };
}

/** The registration deadline does not apply: promotion is an organizer's action. */
export async function promoteWaitlistEntry(
  ctx: MutationCtx,
  entryId: Id<'waitlistEntries'>,
  promotedByUserId: Id<'users'>,
): Promise<{ teamId: Id<'teams'>; teamCount: number; maxTeams: number | undefined }> {
  const entry = await ctx.db.get('waitlistEntries', entryId);
  if (!entry) throw new Error('No waitlist entry has this id');
  if (entry.status !== 'waiting') {
    refuse({ code: 'alreadyPromoted', message: TEAM_MESSAGES.alreadyPromoted });
  }
  const season = await currentSeason(ctx, seasonIdOf(entry));
  await assertTeamPlacePayable(ctx, season);
  if (!seasonHasRoom(season)) refuse({ code: 'noRoom', message: TEAM_MESSAGES.noRoom });
  await assertTeamNameFree(ctx, season._id, entry.teamName, entry._id);
  await assertNotRostered(ctx, season._id, entry.userId, null);
  const promotedAt = Date.now();
  // Promoted before the team is written, so the writer's waitlist check passes for this entry only.
  await ctx.db.patch('waitlistEntries', entry._id, {
    status: 'promoted',
    promotedAt,
    promotedByUserId,
  });
  await changeWaitlistCount(ctx, season._id, -1);
  const { teamId } = await insertTeam(ctx, season, {
    name: entry.teamName,
    captainUserId: entry.userId,
  });
  await ctx.db.patch('waitlistEntries', entry._id, { promotedTeamId: teamId });
  const after = await currentSeason(ctx, season._id);
  return { teamId, teamCount: after.teamCount, maxTeams: after.maxTeams };
}

/** The registration deadline does not apply: promotion is an organizer's action. */
export async function promoteTournamentWaitlistEntry(
  ctx: MutationCtx,
  entryId: Id<'waitlistEntries'>,
  promotedByUserId: Id<'users'>,
): Promise<{ teamId: Id<'teams'>; teamCount: number; maximumTeams: number }> {
  const entry = await ctx.db.get('waitlistEntries', entryId);
  if (!entry?.tournamentId) throw new Error('No tournament waitlist entry has this id');
  if (entry.status !== 'waiting') {
    refuse({ code: 'alreadyPromoted', message: TEAM_MESSAGES.alreadyPromoted });
  }
  const tournament = await currentTournament(ctx, entry.tournamentId);
  if (await bracketExists(ctx, tournament._id)) {
    refuse({ code: 'bracketCreated', message: TEAM_MESSAGES.promoteBracketCreated });
  }
  await assertTeamPlacePayable(ctx, tournament);
  if (!tournamentHasRoom(tournament)) {
    refuse({ code: 'noRoom', message: TEAM_MESSAGES.noRoomInTournament });
  }
  await assertTournamentTeamNameFree(ctx, tournament._id, entry.teamName, entry._id);
  await assertNotRosteredInTournament(ctx, tournament._id, entry.userId, null);
  // Promoted before the team is written, so the writer's waitlist check passes for this entry only.
  await ctx.db.patch('waitlistEntries', entry._id, {
    status: 'promoted',
    promotedAt: Date.now(),
    promotedByUserId,
  });
  await changeTournamentWaitlistCount(ctx, tournament._id, -1);
  const { teamId } = await insertTournamentTeam(ctx, tournament, {
    name: entry.teamName,
    captainUserId: entry.userId,
  });
  await ctx.db.patch('waitlistEntries', entry._id, { promotedTeamId: teamId });
  const after = await currentTournament(ctx, tournament._id);
  return { teamId, teamCount: after.teamCount ?? 0, maximumTeams: after.maximumTeams };
}

export interface NewRosterEntry {
  userId: Id<'users'>;
  source: RosterEntrySource;
  addedByUserId: Id<'users'>;
}

export async function addRosterEntry(
  ctx: MutationCtx,
  team: Doc<'teams'>,
  entry: NewRosterEntry,
): Promise<Id<'rosterEntries'>> {
  const entryId = await insertRosterEntry(ctx, team, entry);
  await refreshTeamConfirmation(ctx, team._id);
  return entryId;
}

/** The caller refreshes the team's confirmation, once everything that pays for the entry is written. */
async function insertRosterEntry(
  ctx: MutationCtx,
  team: Doc<'teams'>,
  entry: NewRosterEntry,
): Promise<Id<'rosterEntries'>> {
  if (team.tournamentId !== undefined) {
    await assertNotRosteredInTournament(ctx, team.tournamentId, entry.userId, team._id);
    await assertNotWaitlistedInTournament(ctx, team.tournamentId, entry.userId);
  } else {
    const seasonId = seasonIdOf(team);
    await assertNotRostered(ctx, seasonId, entry.userId, team._id);
    // Placement is how a waiting free agent gets onto a roster.
    if (entry.source !== 'placement') {
      await assertNotWaitingFreeAgent(ctx, seasonId, entry.userId);
    }
    await assertNotWaitlisted(ctx, seasonId, entry.userId);
  }
  await assertTeamHasRoom(ctx, team._id);
  const entryId = await ctx.db.insert('rosterEntries', {
    organizationId: team.organizationId,
    ...parentFieldsOf(team),
    teamId: team._id,
    userId: entry.userId,
    status: 'rostered',
    source: entry.source,
    addedAt: Date.now(),
    addedByUserId: entry.addedByUserId,
  });
  await changeRosterCount(ctx, team._id, 1);
  return entryId;
}

export interface NewMinorEntry {
  guardianUserId: Id<'users'>;
  /** Already checked with `checkMinorName`. */
  minorName: string;
  source: RosterEntrySource;
  addedByUserId: Id<'users'>;
}

// A minor has no identity beyond its guardian and name, so the check cannot match minors across guardians.
async function assertMinorNotIn(
  ctx: ReadCtx,
  scope: MinorScope,
  minors: Doc<'rosterEntries'>[],
  minorName: string,
  renamedEntryId: Id<'rosterEntries'> | null,
): Promise<void> {
  const key = minorNameKey(minorName);
  const same = minors.find(
    (entry) =>
      entry._id !== renamedEntryId &&
      entry.status === 'rostered' &&
      entry.minorName !== undefined &&
      minorNameKey(entry.minorName) === key,
  );
  if (!same?.minorName) return;
  const team = await ctx.db.get('teams', same.teamId);
  const teamName = team?.name ?? '';
  refuse({
    field: 'minorName',
    code: 'minorInSeason',
    minorName: same.minorName,
    teamName,
    ...(scope === 'tournament' && { inTournament: true as const }),
    message: minorInMessage(scope, same.minorName, teamName),
  });
}

/** The one-team and free-agent rules cover the guardian's own entry only, so neither applies here. */
export async function addMinorEntry(
  ctx: MutationCtx,
  team: Doc<'teams'>,
  entry: NewMinorEntry,
): Promise<Id<'rosterEntries'>> {
  const parent = parentFieldsOf(team);
  if ('seasonId' in parent) {
    await assertNotWaitlisted(ctx, parent.seasonId, entry.guardianUserId);
  } else {
    await assertNotWaitlistedInTournament(ctx, parent.tournamentId, entry.guardianUserId);
  }
  const minors = await minorEntriesIn(ctx, parent, entry.guardianUserId);
  const scope = scopeOf(team);
  await assertMinorNotIn(ctx, scope, minors, entry.minorName, null);
  // Removed entries count too, so adding and removing cannot grow a guardian's entries past the read window.
  if (minors.length >= MAX_MINORS_PER_GUARDIAN_IN_SEASON) {
    refuse({ field: 'minorName', code: 'minorLimit', message: minorLimitMessage(scope) });
  }
  await assertTeamHasRoom(ctx, team._id);
  const entryId = await ctx.db.insert('rosterEntries', {
    organizationId: team.organizationId,
    ...parent,
    teamId: team._id,
    userId: entry.guardianUserId,
    minorName: entry.minorName,
    status: 'rostered',
    source: entry.source,
    addedAt: Date.now(),
    addedByUserId: entry.addedByUserId,
  });
  await changeRosterCount(ctx, team._id, 1);
  await refreshTeamConfirmation(ctx, team._id);
  return entryId;
}

export async function renameMinorEntry(
  ctx: MutationCtx,
  entry: Doc<'rosterEntries'>,
  /** Already checked with `checkMinorName`. */
  minorName: string,
): Promise<void> {
  if (!isMinorEntry(entry) || entry.status !== 'rostered') {
    throw new Error('Only a rostered minor can be renamed');
  }
  const minors = await minorEntriesIn(ctx, entry, entry.userId);
  await assertMinorNotIn(ctx, scopeOf(entry), minors, minorName, entry._id);
  await ctx.db.patch('rosterEntries', entry._id, { minorName });
}

/** The registration window is the caller's to check. */
export async function registerFreeAgent(
  ctx: MutationCtx,
  season: Doc<'seasons'>,
  userId: Id<'users'>,
): Promise<Doc<'freeAgents'>> {
  await assertMayWait(ctx, season._id, userId);
  await assertFreeAgentPayable(ctx, season);
  return writeFreeAgent(ctx, season, userId);
}

/** Whether the organization can take the player price is not checked; `registerFreeAgent` does. */
export async function insertFreeAgent(
  ctx: MutationCtx,
  season: Doc<'seasons'>,
  userId: Id<'users'>,
): Promise<Doc<'freeAgents'>> {
  await assertMayWait(ctx, season._id, userId);
  return writeFreeAgent(ctx, season, userId);
}

async function assertMayWait(
  ctx: ReadCtx,
  seasonId: Id<'seasons'>,
  userId: Id<'users'>,
): Promise<void> {
  if (await freeAgentInSeason(ctx, seasonId, userId)) {
    refuse({ code: 'alreadyFreeAgent', message: TEAM_MESSAGES.alreadyFreeAgent });
  }
  await assertNotRostered(ctx, seasonId, userId, null);
  await assertNotWaitlisted(ctx, seasonId, userId);
}

async function writeFreeAgent(
  ctx: MutationCtx,
  season: Doc<'seasons'>,
  userId: Id<'users'>,
): Promise<Doc<'freeAgents'>> {
  const freeAgentId = await ctx.db.insert('freeAgents', {
    organizationId: season.organizationId,
    seasonId: season._id,
    userId,
    status: 'waiting',
    registeredAt: Date.now(),
  });
  const freeAgent = await ctx.db.get('freeAgents', freeAgentId);
  if (!freeAgent) throw new Error('No free agent has this id');
  return freeAgent;
}

/** A free agent already placed on `team`: the roster entry is written first, because the writer refuses a waiting free agent any other. */
export async function insertPlacedFreeAgent(
  ctx: MutationCtx,
  team: Doc<'teams'>,
  userId: Id<'users'>,
): Promise<void> {
  const seasonId = seasonIdOf(team);
  if (await freeAgentInSeason(ctx, seasonId, userId)) {
    refuse({ code: 'alreadyFreeAgent', message: TEAM_MESSAGES.alreadyFreeAgent });
  }
  await addRosterEntry(ctx, team, {
    userId,
    source: 'placement',
    addedByUserId: team.captainUserId,
  });
  const placedAt = Date.now();
  await ctx.db.insert('freeAgents', {
    organizationId: team.organizationId,
    seasonId,
    userId,
    status: 'placed',
    registeredAt: placedAt,
    placedTeamId: team._id,
    placedAt,
  });
}

/** What they paid, online or offline, goes to the entry, so nothing about it is left to charge or to bill. */
export async function placeFreeAgent(
  ctx: MutationCtx,
  freeAgent: Doc<'freeAgents'>,
  team: Doc<'teams'>,
  placedByUserId: Id<'users'>,
): Promise<void> {
  if (team.seasonId !== freeAgent.seasonId) throw new Error('The team is not in this season');
  if (freeAgent.status !== 'waiting') {
    refuse({ code: 'alreadyPlaced', message: TEAM_MESSAGES.alreadyPlaced });
  }
  const paid = await freeAgentPaid(ctx, freeAgent._id);
  if (paid === null) {
    const season = await currentSeason(ctx, freeAgent.seasonId);
    if (await awaitsFreeAgentPayment(ctx, season, freeAgent._id)) {
      refuse({ code: 'freeAgentUnpaid', message: TEAM_MESSAGES.freeAgentUnpaid });
    }
    await assertEntriesPayable(ctx, team, 1);
  }
  const rosterEntryId = await insertRosterEntry(ctx, team, {
    userId: freeAgent.userId,
    source: 'placement',
    addedByUserId: placedByUserId,
  });
  if (paid === null) await refreshTeamConfirmation(ctx, team._id);
  else await attachPaid(ctx, paid, { teamId: team._id, rosterEntryId });
  await ctx.db.patch('freeAgents', freeAgent._id, {
    status: 'placed',
    placedTeamId: team._id,
    placedAt: Date.now(),
  });
}

function attachPaid(ctx: MutationCtx, paid: FreeAgentPaid, place: EntryPlace): Promise<void> {
  return paid.how === 'offline'
    ? attachFreeAgentMark(ctx, paid.row, place)
    : attachFreeAgentPayment(ctx, paid.row, place);
}

function detachPaid(ctx: MutationCtx, paid: FreeAgentPaid, place: EntryPlace): Promise<void> {
  return paid.how === 'offline'
    ? detachFreeAgentMark(ctx, paid.row, place)
    : detachFreeAgentPayment(ctx, paid.row, place);
}

/** A free agent placed on the entry's team waits again, and keeps what they paid, so an organizer can place them on another. */
export async function removeRosterEntry(
  ctx: MutationCtx,
  entry: Doc<'rosterEntries'>,
  removedByUserId: Id<'users'>,
): Promise<void> {
  const current = await ctx.db.get('rosterEntries', entry._id);
  if (current?.status !== 'rostered') return;
  await ctx.db.patch('rosterEntries', entry._id, {
    status: 'removed',
    removedAt: Date.now(),
    removedByUserId,
  });
  await changeRosterCount(ctx, entry.teamId, -1);
  const placement = await placementOf(ctx, entry);
  if (placement === null) {
    await refreshTeamConfirmation(ctx, entry.teamId);
    return;
  }
  const { freeAgent, paid } = placement;
  await ctx.db.patch('freeAgents', freeAgent._id, {
    status: 'waiting',
    placedTeamId: undefined,
    placedAt: undefined,
  });
  if (paid === null) await refreshTeamConfirmation(ctx, entry.teamId);
  else await detachPaid(ctx, paid, { teamId: entry.teamId, rosterEntryId: entry._id });
}

/** The free agent an entry on the team placed, and what they paid that leaves the team with them. */
export async function placementOf(
  ctx: ReadCtx,
  entry: Doc<'rosterEntries'>,
): Promise<{ freeAgent: Doc<'freeAgents'>; paid: FreeAgentPaid | null } | null> {
  const freeAgent = await placedFreeAgentOf(ctx, entry);
  if (freeAgent === null) return null;
  const paid = await freeAgentPaid(ctx, freeAgent._id);
  return { freeAgent, paid: paid?.row.rosterEntryId === entry._id ? paid : null };
}

async function placedFreeAgentOf(
  ctx: ReadCtx,
  entry: Doc<'rosterEntries'>,
): Promise<Doc<'freeAgents'> | null> {
  // A minor's entry carries the guardian's id, and the guardian's own placement is not the minor's.
  // A tournament has no free agents.
  if (isMinorEntry(entry) || entry.seasonId === undefined) return null;
  const freeAgent = await freeAgentInSeason(ctx, entry.seasonId, entry.userId);
  return freeAgent?.status === 'placed' && freeAgent.placedTeamId === entry.teamId
    ? freeAgent
    : null;
}

/** At most one invite to an address is pending, and it is the newest, since no other could be made after it. */
export async function pendingTeamInvite(
  ctx: ReadCtx,
  teamId: Id<'teams'>,
  email: string,
): Promise<Doc<'teamInvites'> | null> {
  const newest = await ctx.db
    .query('teamInvites')
    .withIndex('by_teamId_and_email', (q) => q.eq('teamId', teamId).eq('email', email))
    .order('desc')
    .first();
  return newest?.status === 'pending' ? newest : null;
}

export interface NewTeamInvite {
  /** Already checked with `checkTeamInviteEmail`. */
  email: string;
  tokenHash: string;
  expiresAt: number;
  invitedByUserId: Id<'users'>;
}

/** An expired invite still counts as pending, so it blocks the address until it is revoked. Pending invites take no place on a full team's roster, so accepting one can still be refused. */
export async function insertTeamInvite(
  ctx: MutationCtx,
  team: Doc<'teams'>,
  invite: NewTeamInvite,
): Promise<Id<'teamInvites'>> {
  const parent = parentFieldsOf(team);
  await assertTeamHasRoom(ctx, team._id);
  if (await pendingTeamInvite(ctx, team._id, invite.email)) {
    refuse({
      field: 'email',
      code: 'alreadyInvited',
      message: TEAM_INVITE_MESSAGES.alreadyInvited(invite.email),
    });
  }
  const inviteId = await ctx.db.insert('teamInvites', {
    organizationId: team.organizationId,
    ...('seasonId' in parent && { seasonId: parent.seasonId }),
    teamId: team._id,
    email: invite.email,
    tokenHash: invite.tokenHash,
    expiresAt: invite.expiresAt,
    status: 'pending',
    invitedByUserId: invite.invitedByUserId,
    createdAt: Date.now(),
  });
  await changePendingInviteCount(ctx, team._id, 1);
  return inviteId;
}

export async function revokeTeamInvite(
  ctx: MutationCtx,
  inviteId: Id<'teamInvites'>,
): Promise<void> {
  const invite = await ctx.db.get('teamInvites', inviteId);
  if (invite?.status !== 'pending') throw new Error('Only a pending invite can be revoked');
  await ctx.db.patch('teamInvites', inviteId, { status: 'revoked' });
  await changePendingInviteCount(ctx, invite.teamId, -1);
}

export interface InviteChoices {
  joinSelf: boolean;
  /** Already checked with `checkMinorName`. */
  minorName: string | null;
}

export interface AcceptedEntries {
  rosterEntryId: Id<'rosterEntries'> | null;
  minorRosterEntryId: Id<'rosterEntries'> | null;
}

/** The person's own entry goes first, so it takes the team's last free slot. A refused roster entry throws, and a mutation that throws writes nothing, so the invite stays pending. */
export async function acceptTeamInvite(
  ctx: MutationCtx,
  inviteId: Id<'teamInvites'>,
  userId: Id<'users'>,
  { joinSelf, minorName }: InviteChoices = { joinSelf: true, minorName: null },
): Promise<AcceptedEntries> {
  if (!joinSelf && minorName === null) {
    refuse({ code: 'nothingChosen', message: MINOR_MESSAGES.nothingChosen });
  }
  const invite = await ctx.db.get('teamInvites', inviteId);
  if (invite?.status !== 'pending') throw new Error('Only a pending invite can be accepted');
  const team = await ctx.db.get('teams', invite.teamId);
  if (!team) throw new Error('No team has this id');
  await assertEntriesPayable(ctx, team, joinSelf && minorName !== null ? 2 : 1);
  const added = { source: 'invite', addedByUserId: invite.invitedByUserId } as const;
  const rosterEntryId = joinSelf ? await addRosterEntry(ctx, team, { ...added, userId }) : null;
  const minorRosterEntryId =
    minorName === null
      ? null
      : await addMinorEntry(ctx, team, { ...added, guardianUserId: userId, minorName });
  await ctx.db.patch('teamInvites', inviteId, { status: 'accepted' });
  await changePendingInviteCount(ctx, team._id, -1);
  return { rosterEntryId, minorRosterEntryId };
}

// Read fresh so a stale `Doc` cannot lose a count.
async function changePendingInviteCount(
  ctx: MutationCtx,
  teamId: Id<'teams'>,
  change: 1 | -1,
): Promise<void> {
  const team = await ctx.db.get('teams', teamId);
  if (!team) throw new Error('No team has this id');
  await ctx.db.patch('teams', teamId, {
    pendingInviteCount: team.pendingInviteCount + change,
  });
}

// Read fresh so a stale `Doc` cannot lose a count.
async function changeRosterCount(
  ctx: MutationCtx,
  teamId: Id<'teams'>,
  change: 1 | -1,
): Promise<void> {
  const team = await ctx.db.get('teams', teamId);
  if (!team) throw new Error('No team has this id');
  await ctx.db.patch('teams', teamId, { rosterCount: team.rosterCount + change });
}

async function countTeam(ctx: MutationCtx, seasonId: Id<'seasons'>): Promise<void> {
  const season = await ctx.db.get('seasons', seasonId);
  if (!season) throw new Error('No season has this id');
  await ctx.db.patch('seasons', seasonId, { teamCount: season.teamCount + 1 });
}

// An unset counter is recounted, which already includes the new team.
async function countTournamentTeam(
  ctx: MutationCtx,
  tournamentId: Id<'tournaments'>,
): Promise<void> {
  const tournament = await currentTournament(ctx, tournamentId);
  const teamCount =
    tournament.teamCount === undefined
      ? await recountTournamentTeams(ctx, tournamentId)
      : tournament.teamCount + 1;
  await ctx.db.patch('tournaments', tournamentId, { teamCount });
}

async function changeWaitlistCount(
  ctx: MutationCtx,
  seasonId: Id<'seasons'>,
  change: 1 | -1,
): Promise<void> {
  const season = await currentSeason(ctx, seasonId);
  await ctx.db.patch('seasons', seasonId, { waitlistCount: season.waitlistCount + change });
}

// An unset counter is recounted, which already includes the change.
async function changeTournamentWaitlistCount(
  ctx: MutationCtx,
  tournamentId: Id<'tournaments'>,
  change: 1 | -1,
): Promise<void> {
  const tournament = await currentTournament(ctx, tournamentId);
  const waitlistCount =
    tournament.waitlistCount === undefined
      ? await recountTournamentWaiting(ctx, tournamentId)
      : tournament.waitlistCount + change;
  await ctx.db.patch('tournaments', tournamentId, { waitlistCount });
}

/** `null` removes the limit. The range is checked by the caller; a limit below the registered teams is refused here. */
export async function setSeasonMaxTeams(
  ctx: MutationCtx,
  seasonId: Id<'seasons'>,
  maxTeams: number | null,
): Promise<void> {
  const season = await ctx.db.get('seasons', seasonId);
  if (!season) throw new Error('No season has this id');
  const { teamCount } = season;
  if (maxTeams !== null && maxTeams < teamCount) {
    refuse({
      field: 'maxTeams',
      code: 'maxTeamsBelowCount',
      message: SEASON_MESSAGES.maxTeamsBelowCount(teamCount),
    });
  }
  await ctx.db.patch('seasons', seasonId, { maxTeams: maxTeams ?? undefined });
}

/** `null` removes the limit. */
export async function setSeasonMaxRosterSize(
  ctx: MutationCtx,
  season: Doc<'seasons'>,
  maxRosterSize: number | null,
): Promise<void> {
  if (maxRosterSize !== null) {
    const largest = await largestRoster(ctx, season._id);
    const refusal = checkMaxRosterSizeFor(
      maxRosterSize,
      season.minimumRosterSize,
      largest && { name: largest.name, rosterCount: largest.rosterCount },
    );
    if (refusal) refuse(refusal);
  }
  await ctx.db.patch('seasons', season._id, { maxRosterSize: maxRosterSize ?? undefined });
}

export async function largestRoster(
  ctx: ReadCtx,
  seasonId: Id<'seasons'>,
): Promise<Doc<'teams'> | null> {
  return ctx.db
    .query('teams')
    .withIndex('by_seasonId_and_rosterCount', (q) => q.eq('seasonId', seasonId))
    .order('desc')
    .first();
}

export async function recountTournamentTeams(
  ctx: ReadCtx,
  tournamentId: Id<'tournaments'>,
): Promise<number> {
  const teams = await ctx.db
    .query('teams')
    .withIndex('by_tournamentId_and_sortName', (q) => q.eq('tournamentId', tournamentId))
    .take(BACKFILL_TEAM_COUNT_SCAN_LIMIT);
  return teams.length;
}

export async function recountTournamentWaiting(
  ctx: ReadCtx,
  tournamentId: Id<'tournaments'>,
): Promise<number> {
  const waiting = await ctx.db
    .query('waitlistEntries')
    .withIndex('by_tournamentId_and_status_and_requestedAt', (q) =>
      q.eq('tournamentId', tournamentId).eq('status', 'waiting'),
    )
    .take(BACKFILL_TEAM_COUNT_SCAN_LIMIT);
  return waiting.length;
}

const USER_ROWS_BATCH = 100;

type DeletionCtx = Pick<MutationCtx, 'db'>;

/** `by_teamId_and_status` returns entries in the order they were written, so the first adult is the one rostered longest. */
async function longestRosteredAdult(
  ctx: DeletionCtx,
  teamId: Id<'teams'>,
  leavingUserId: Id<'users'>,
): Promise<Id<'users'> | null> {
  const rostered = ctx.db
    .query('rosterEntries')
    .withIndex('by_teamId_and_status', (q) => q.eq('teamId', teamId).eq('status', 'rostered'));
  for await (const entry of rostered) {
    if (isMinorEntry(entry) || entry.userId === leavingUserId) continue;
    if (await ctx.db.get('users', entry.userId)) return entry.userId;
  }
  return null;
}

// A team left without an adult keeps the gone id, which matches no one, so its organizers run it.
// Such a team stays in the index, so the read goes by cursor instead of taking the first batch again.
async function handOverCaptainedTeams(ctx: DeletionCtx, userId: Id<'users'>): Promise<void> {
  let cursor: string | null = null;
  for (;;) {
    const page = await ctx.db
      .query('teams')
      .withIndex('by_captainUserId', (q) => q.eq('captainUserId', userId))
      .paginate({ numItems: USER_ROWS_BATCH, cursor });
    for (const team of page.page) {
      const successor = await longestRosteredAdult(ctx, team._id, userId);
      if (successor) await ctx.db.patch('teams', team._id, { captainUserId: successor });
    }
    if (page.isDone) return;
    cursor = page.continueCursor;
  }
}

async function deleteUserRosterEntries(ctx: DeletionCtx, userId: Id<'users'>): Promise<void> {
  const changedTeams = new Set<Id<'teams'>>();
  for (;;) {
    const batch = await ctx.db
      .query('rosterEntries')
      .withIndex('by_userId_and_status', (q) => q.eq('userId', userId))
      .take(USER_ROWS_BATCH);
    for (const entry of batch) {
      await deleteStatLinesOfEntry(ctx, entry._id);
      await ctx.db.delete('rosterEntries', entry._id);
      if (entry.status !== 'rostered') continue;
      // Read per row: several entries of one team each lower its count.
      const team = await ctx.db.get('teams', entry.teamId);
      if (!team) continue;
      await ctx.db.patch('teams', team._id, { rosterCount: Math.max(0, team.rosterCount - 1) });
      changedTeams.add(team._id);
    }
    if (batch.length < USER_ROWS_BATCH) break;
  }
  for (const teamId of changedTeams) await refreshTeamConfirmation(ctx, teamId);
}

async function deleteUserFreeAgents(ctx: DeletionCtx, userId: Id<'users'>): Promise<void> {
  for (;;) {
    const batch = await ctx.db
      .query('freeAgents')
      .withIndex('by_userId_and_status', (q) => q.eq('userId', userId))
      .take(USER_ROWS_BATCH);
    for (const freeAgent of batch) await ctx.db.delete('freeAgents', freeAgent._id);
    if (batch.length < USER_ROWS_BATCH) return;
  }
}

async function lowerWaitlistCount(ctx: DeletionCtx, entry: Doc<'waitlistEntries'>): Promise<void> {
  if (entry.tournamentId !== undefined) {
    const tournament = await ctx.db.get('tournaments', entry.tournamentId);
    // An unset counter stays unset: the next change to it recounts.
    if (tournament?.waitlistCount === undefined) return;
    await ctx.db.patch('tournaments', tournament._id, {
      waitlistCount: Math.max(0, tournament.waitlistCount - 1),
    });
    return;
  }
  if (entry.seasonId === undefined) return;
  const season = await ctx.db.get('seasons', entry.seasonId);
  if (!season) return;
  await ctx.db.patch('seasons', season._id, {
    waitlistCount: Math.max(0, season.waitlistCount - 1),
  });
}

async function deleteUserWaitlistEntries(ctx: DeletionCtx, userId: Id<'users'>): Promise<void> {
  for (;;) {
    const batch = await ctx.db
      .query('waitlistEntries')
      .withIndex('by_userId', (q) => q.eq('userId', userId))
      .take(USER_ROWS_BATCH);
    for (const entry of batch) {
      await ctx.db.delete('waitlistEntries', entry._id);
      if (entry.status === 'waiting') await lowerWaitlistCount(ctx, entry);
    }
    if (batch.length < USER_ROWS_BATCH) return;
  }
}

/** Never throws on a gone team, season, or tournament: it runs inside the account-deletion trigger, where a throw rolls back the deletion. */
export async function deleteUserRosterRows(ctx: DeletionCtx, userId: Id<'users'>): Promise<void> {
  await handOverCaptainedTeams(ctx, userId);
  await deleteUserRosterEntries(ctx, userId);
  await deleteUserFreeAgents(ctx, userId);
  await deleteUserWaitlistEntries(ctx, userId);
}
