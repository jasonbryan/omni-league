import { ConvexError, v, type Infer } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import {
  canManageTeamOf,
  canManageTournamentTeam,
  requireProgramOrganizerOrForbidden,
  requireSeasonMemberOrOrganizer,
  requireStaffOrForbidden,
  requireTournamentTeamMemberOrAdmin,
  requireUser,
  type TeamReader,
} from './lib/access';
import { setsPerGameOf } from './lib/gameResults';
import { organizerTeamFees, teamPriceAdjustmentValidator } from './lib/organizerTeam';
import type { ParentDoc } from './lib/parent';
import { pageOf, pageRows, PUBLIC_LIST_PAGE_SIZE } from './lib/publicList';
import { publicTeamsValidator, type PublicTeams } from './lib/publicPage';
import { registrationIsOpen } from './lib/registration';
import { rosterEntryName, seesFullMinorNames } from './lib/rosterNames';
import {
  insertTournamentTeamWithCaptain,
  isMinorEntry,
  placementOf,
  registerTeamOrJoinWaitlist,
  registerTournamentTeamOrJoinWaitlist,
} from './lib/rosterWrites';
import {
  findOrganizationBySlug,
  findSeasonBySlugs,
  seasonSlugsValidator,
} from './lib/seasonLookup';
import {
  checkTeamName,
  SEASON_NOT_FOUND_CODE,
  TEAM_MESSAGES,
  TOURNAMENT_NOT_FOUND_CODE,
  type RegistrationClosedError,
} from './lib/teamInput';
import { reportableGameViewsOfTeam } from './lib/scoreReports';
import { scoreValidator, sportValidator } from './lib/sports';
import {
  activeRosterEntryIds,
  confirmationFields,
  playerPriceStates,
  rosteredEntriesOf,
  teamConfirmation,
} from './lib/teamConfirmation';
import { chargesNothing } from './lib/teamPricing';
import { bracketExists } from './lib/tournamentBracket';
import { MAX_MAXIMUM_TEAMS } from './lib/tournamentInput';
import { findTournamentBySlugs, tournamentSlugsValidator } from './lib/tournamentLookup';
import { getCurrentUser } from './lib/users';

/** More than a roster holds, so the page always lists the whole roster. */
export const ROSTER_READ_LIMIT = 200;

/** A season list longer than this shows its first teams by name and the whole total. */
export const SEASON_TEAMS_LIMIT = 200;

/** A user on more teams than this sees the teams of their most recently added entries. */
export const TEAMS_LIST_MINE_LIMIT = 50;

/** A full season puts the team on its waitlist instead (`seasonIsFull`). */
export const register = mutation({
  args: { ...seasonSlugsValidator.fields, name: v.string() },
  returns: v.union(
    v.object({
      status: v.literal('registered'),
      teamId: v.id('teams'),
      /** The captain's own entry. */
      rosterEntryId: v.id('rosterEntries'),
    }),
    v.object({ status: v.literal('waitlisted'), position: v.number() }),
  ),
  handler: async (ctx, { name, ...slugs }) => {
    const user = await requireUser(ctx);
    const found = await findSeasonBySlugs(ctx, slugs);
    // A draft answers like an unknown season, as the register page's query does.
    if (found?.league.status !== 'published' || found.season.status !== 'published') {
      throw new ConvexError({ code: SEASON_NOT_FOUND_CODE });
    }
    const { season } = found;
    if (!registrationIsOpen(season, Date.now())) {
      throw new ConvexError({
        code: 'registrationClosed',
        message: TEAM_MESSAGES.registrationClosed,
      } satisfies RegistrationClosedError);
    }
    const checked = checkTeamName(name);
    if (!checked.ok) throw new ConvexError({ ...checked.error });
    return registerTeamOrJoinWaitlist(ctx, season, {
      name: checked.name,
      captainUserId: user._id,
    });
  },
});

async function registrableTournament(
  ctx: MutationCtx,
  { orgSlug, tournamentSlug }: Infer<typeof tournamentSlugsValidator>,
): Promise<Doc<'tournaments'>> {
  const organization = await findOrganizationBySlug(ctx, orgSlug);
  const found = organization && (await findTournamentBySlugs(ctx, organization, tournamentSlug));
  // A draft answers like an unknown tournament, as the register page's query does.
  if (found?.program.status !== 'published') {
    throw new ConvexError({ code: TOURNAMENT_NOT_FOUND_CODE });
  }
  const { tournament } = found;
  if (await bracketExists(ctx, tournament._id)) {
    throw new ConvexError({
      code: 'registrationClosed',
      message: TEAM_MESSAGES.tournamentBracketCreated,
    } satisfies RegistrationClosedError);
  }
  if (!registrationIsOpen(tournament, Date.now())) {
    throw new ConvexError({
      code: 'registrationClosed',
      message: TEAM_MESSAGES.tournamentRegistrationClosed,
    } satisfies RegistrationClosedError);
  }
  return tournament;
}

/** A full tournament refuses (`tournamentIsFull`); `registerForTournamentOrWaitlist` puts the team on the waitlist instead. */
export const registerForTournament = mutation({
  args: { ...tournamentSlugsValidator.fields, name: v.string() },
  returns: v.object({ teamId: v.id('teams') }),
  handler: async (ctx, { name, ...slugs }) => {
    const user = await requireUser(ctx);
    const tournament = await registrableTournament(ctx, slugs);
    const checked = checkTeamName(name);
    if (!checked.ok) throw new ConvexError({ ...checked.error });
    const teamId = await insertTournamentTeamWithCaptain(ctx, tournament, {
      name: checked.name,
      captainUserId: user._id,
    });
    return { teamId };
  },
});

/** A full tournament puts the team on its waitlist instead (`tournamentIsFull`). */
export const registerForTournamentOrWaitlist = mutation({
  args: { ...tournamentSlugsValidator.fields, name: v.string() },
  returns: v.union(
    v.object({
      status: v.literal('registered'),
      teamId: v.id('teams'),
      /** The captain's own entry. */
      rosterEntryId: v.optional(v.id('rosterEntries')),
    }),
    v.object({ status: v.literal('waitlisted'), position: v.number() }),
  ),
  handler: async (ctx, { name, ...slugs }) => {
    const user = await requireUser(ctx);
    const tournament = await registrableTournament(ctx, slugs);
    const checked = checkTeamName(name);
    if (!checked.ok) throw new ConvexError({ ...checked.error });
    return registerTournamentTeamOrJoinWaitlist(ctx, tournament, {
      name: checked.name,
      captainUserId: user._id,
    });
  },
});

const EMPTY_LIST = { rows: [], page: 1, pageCount: 0, total: 0 };

// eslint-disable-next-line @convex-dev/require-access-control -- deliberately public: an anonymous public page that reads no identity and returns only the names of a published season's teams.
export const listPublic = query({
  args: { ...seasonSlugsValidator.fields, page: v.number() },
  returns: publicTeamsValidator,
  handler: async (ctx, { page: requested, ...slugs }): Promise<PublicTeams> => {
    const found = await findSeasonBySlugs(ctx, slugs);
    // A draft answers like an unknown season, as the season page's query does.
    if (found?.league.status !== 'published' || found.season.status !== 'published') {
      return EMPTY_LIST;
    }
    const { season } = found;
    const total = season.teamCount;
    const { page, pageCount } = pageOf(total, requested);
    if (pageCount === 0) return EMPTY_LIST;
    const read = await ctx.db
      .query('teams')
      .withIndex('by_seasonId_and_sortName', (q) => q.eq('seasonId', season._id))
      .take(page * PUBLIC_LIST_PAGE_SIZE);
    return {
      rows: pageRows(read, page).map((team) => ({ name: team.name })),
      page,
      pageCount,
      total,
    };
  },
});

const myTeamValidator = v.object({
  teamId: v.id('teams'),
  teamName: v.string(),
  seasonName: v.string(),
  leagueName: v.string(),
  organizationName: v.string(),
  role: v.union(v.literal('captain'), v.literal('player'), v.literal('guardian')),
  seasonStartDate: v.string(),
  seasonEndDate: v.string(),
  registrationDeadline: v.string(),
  minimumRosterSize: v.number(),
  rosterCount: v.number(),
  /** Set for a tournament team, whose `seasonName` and `leagueName` hold the tournament's name and the organization's, as the season fields of the previous frontend read them. */
  tournamentName: v.optional(v.string()),
});

type MyTeamRole = 'captain' | 'player' | 'guardian';

// eslint-disable-next-line @convex-dev/require-access-control -- the caller's own roster entries only, found from ctx.auth (getCurrentUser); no argument names a user, and an anonymous caller gets [].
export const listMine = query({
  args: {},
  returns: v.array(myTeamValidator),
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const entries = await ctx.db
      .query('rosterEntries')
      .withIndex('by_userId_and_status', (q) => q.eq('userId', user._id).eq('status', 'rostered'))
      .order('desc')
      .take(TEAMS_LIST_MINE_LIMIT);
    const roles = new Map<Id<'teams'>, MyTeamRole>();
    for (const entry of entries) {
      if (!isMinorEntry(entry)) roles.set(entry.teamId, 'player');
      else if (!roles.has(entry.teamId)) roles.set(entry.teamId, 'guardian');
    }
    const rows = [];
    for (const [teamId, entryRole] of roles) {
      const team = await ctx.db.get('teams', teamId);
      if (!team) continue;
      const role =
        entryRole === 'player' && team.captainUserId === user._id ? 'captain' : entryRole;
      const organization = await ctx.db.get('organizations', team.organizationId);
      if (!organization) continue;
      if (team.tournamentId !== undefined) {
        const tournament = await ctx.db.get('tournaments', team.tournamentId);
        const program = tournament && (await ctx.db.get('programs', tournament.programId));
        if (!tournament || !program) continue;
        rows.push({
          startDate: tournament.startDate,
          row: {
            teamId: team._id,
            teamName: team.name,
            tournamentName: program.name,
            seasonName: program.name,
            leagueName: organization.name,
            organizationName: organization.name,
            role,
            seasonStartDate: tournament.startDate,
            seasonEndDate: tournament.endDate,
            registrationDeadline: tournament.registrationDeadline,
            minimumRosterSize: tournament.minimumRosterSize,
            rosterCount: team.rosterCount,
          },
        });
        continue;
      }
      const [season, league] = await Promise.all([
        team.seasonId && ctx.db.get('seasons', team.seasonId),
        team.leagueId && ctx.db.get('leagues', team.leagueId),
      ]);
      if (!season || !league) continue;
      rows.push({
        startDate: season.startDate,
        row: {
          teamId: team._id,
          teamName: team.name,
          seasonName: season.name,
          leagueName: league.name,
          organizationName: organization.name,
          role,
          seasonStartDate: season.startDate,
          seasonEndDate: season.endDate,
          registrationDeadline: season.registrationDeadline,
          minimumRosterSize: season.minimumRosterSize,
          rosterCount: team.rosterCount,
        },
      });
    }
    return rows.sort(newestSeasonFirst).map(({ row }) => row);
  },
});

function newestSeasonFirst(a: { startDate: string }, b: { startDate: string }): number {
  return a.startDate < b.startDate ? 1 : a.startDate > b.startDate ? -1 : 0;
}

const rosterRowValidator = v.object({
  rosterEntryId: v.id('rosterEntries'),
  /** A minor's name reaches players on other teams only shortened, and their row is not marked as a minor's. */
  name: v.string(),
  isCaptain: v.boolean(),
  isViewer: v.boolean(),
  minor: v.union(v.null(), v.object({ guardianName: v.string() })),
  viewerCanRename: v.boolean(),
  viewerCanRemove: v.boolean(),
  /** Set for the season's organizers, on an entry whose player price is due; a captain may not mark it. */
  viewerCanMarkOffline: v.optional(v.literal(true)),
  /** Set for those who manage the team, on a placed free agent, who waits again once removed. `takesPayment` says that what they paid leaves with them. */
  placement: v.optional(v.object({ takesPayment: v.boolean() })),
});

const teamForMemberValidator = v.object({
  name: v.string(),
  organization: v.object({ name: v.string(), slug: v.string() }),
  /** A tournament team's `season` and `league` are stand-ins for the previous frontend; `tournament` marks the team. */
  league: v.optional(v.object({ name: v.string(), slug: v.string() })),
  season: v.optional(
    v.object({
      name: v.string(),
      slug: v.string(),
      /** Absent on a tournament team's stand-in. */
      startDate: v.optional(v.string()),
      /** The earliest date any of its games has had while published. */
      earliestPublishedGameDate: v.optional(v.string()),
      hasPrice: v.optional(v.literal(true)),
    }),
  ),
  tournament: v.optional(
    v.object({
      name: v.string(),
      slug: v.string(),
      startDate: v.optional(v.string()),
      hasPrice: v.optional(v.literal(true)),
      /** Set once a pool or bracket game has been made, also when none is left. */
      gamesCreated: v.optional(v.literal(true)),
      /** Set once a start date that has come moved later. */
      startMoved: v.optional(v.literal(true)),
      sport: v.optional(sportValidator),
      setsPerGame: v.optional(v.number()),
      /** What the previous frontend reads: the length of `reportableGames`. */
      reportableGameCount: v.optional(v.number()),
      /** The games the captain's Report score panel lists, with the text it draws, which it holds space for while it loads; `[]` for any other viewer. */
      reportableGames: v.optional(
        v.array(
          v.object({
            stage: v.union(v.literal('bracket'), v.literal('pool')),
            roundName: v.string(),
            teams: v.array(v.object({ name: v.string() })),
            report: v.union(v.null(), v.object({ score: scoreValidator })),
          }),
        ),
      ),
    }),
  ),
  minimumRosterSize: v.number(),
  maxRosterSize: v.optional(v.number()),
  rosterCount: v.number(),
  roster: v.array(rosterRowValidator),
  /** The rostered players whose place is not paid for. A viewer who does not manage the team gets only their own and their minors'. */
  inactiveEntryIds: v.array(v.id('rosterEntries')),
  viewerIsCaptain: v.boolean(),
  /** Set only for the captain of a team whose season or tournament has a team price, so no other page asks for a payment. */
  hasTeamPayment: v.optional(v.literal(true)),
  /** Set only for a viewer who may read `payments.playerPayments`, on a team whose season or tournament has a player price. */
  hasPlayerPrice: v.optional(v.literal(true)),
  viewerCanManage: v.boolean(),
  /** Set while the league or tournament is archived: it has no public page, and nothing but payments and a guardian's own minors can change. */
  archived: v.optional(v.literal(true)),
  /** The caller has their own entry or a minor's entry on this team. */
  viewerOnTeam: v.boolean(),
  viewerTeamName: v.union(v.null(), v.string()),
  /** Set only for the captain and for those who run the season or tournament. */
  confirmation: v.optional(v.object(confirmationFields)),
});

async function teamById(ctx: Pick<QueryCtx, 'db'>, rawTeamId: string) {
  const teamId = ctx.db.normalizeId('teams', rawTeamId);
  return teamId ? ctx.db.get('teams', teamId) : null;
}

/** A tournament team has no league, so it answers null. */
async function teamAndLeague(ctx: Pick<QueryCtx, 'db'>, rawTeamId: string) {
  const team = await teamById(ctx, rawTeamId);
  const league = team?.leagueId ? await ctx.db.get('leagues', team.leagueId) : null;
  return team && league ? { team, league } : null;
}

async function ownTeamName(ctx: Pick<QueryCtx, 'db'>, reader: TeamReader) {
  const own = reader.ownTeamId ? await ctx.db.get('teams', reader.ownTeamId) : null;
  return own?.name ?? null;
}

type TeamForMember = Infer<typeof teamForMemberValidator>;

interface TeamViewer {
  userId: Id<'users'>;
  isCaptain: boolean;
  canManage: boolean;
  onTeam: boolean;
}

/** The part of the team page that follows the prices, the same for a season and a tournament. */
async function teamFeesFor(
  ctx: Pick<QueryCtx, 'db'>,
  team: Doc<'teams'>,
  parent: ParentDoc,
  viewer: TeamViewer,
): Promise<
  Pick<TeamForMember, 'inactiveEntryIds' | 'hasTeamPayment' | 'hasPlayerPrice' | 'confirmation'>
> {
  return {
    inactiveEntryIds: await inactiveEntryIdsFor(ctx, team, viewer),
    ...(viewer.isCaptain && parent.teamPriceCents !== undefined && { hasTeamPayment: true }),
    ...((viewer.onTeam || viewer.canManage) &&
      parent.playerPriceCents !== undefined && { hasPlayerPrice: true }),
    ...(viewer.canManage && { confirmation: await teamConfirmation(ctx, team, parent) }),
  };
}

async function tournamentTeamForMember(
  ctx: Pick<QueryCtx, 'db' | 'auth'>,
  team: Doc<'teams'>,
): Promise<TeamForMember | null> {
  const reader = await requireTournamentTeamMemberOrAdmin(ctx, team);
  const tournament = team.tournamentId && (await ctx.db.get('tournaments', team.tournamentId));
  const program = tournament && (await ctx.db.get('programs', tournament.programId));
  const organization = await ctx.db.get('organizations', team.organizationId);
  if (!tournament || !program || !organization) return null;
  const viewerCanManage = await canManageTournamentTeam(ctx, reader.user._id, team);
  const viewerIsCaptain = team.captainUserId === reader.user._id;
  const viewerOnTeam = reader.rosteredTeamIds.has(team._id);
  const archived = program.status === 'archived';
  const reportableGames =
    viewerIsCaptain && !archived
      ? await reportableGameViewsOfTeam(ctx, tournament._id, team._id)
      : [];
  return {
    name: team.name,
    organization: { name: organization.name, slug: organization.slug },
    tournament: {
      name: program.name,
      slug: program.slug,
      startDate: tournament.startDate,
      ...(!chargesNothing(tournament) && { hasPrice: true }),
      ...(tournament.firstGameAt !== undefined && { gamesCreated: true }),
      ...(tournament.firstStartAt !== undefined && { startMoved: true }),
      sport: tournament.sport,
      setsPerGame: setsPerGameOf(tournament),
      reportableGameCount: reportableGames.length,
      reportableGames: reportableGames.map((game) => ({
        stage: game.stage,
        roundName: game.roundName,
        teams: game.teams.map(({ name }) => ({ name })),
        report: game.report && { score: game.report.score },
      })),
    },
    // The previous frontend reads `season` and `league` without a check, so a tournament team answers with stand-ins.
    season: { name: program.name, slug: program.slug },
    league: { name: organization.name, slug: organization.slug },
    minimumRosterSize: tournament.minimumRosterSize,
    rosterCount: team.rosterCount,
    roster: await rosterOf(ctx, team, reader, { viewerCanManage, archived }, tournament),
    ...(await teamFeesFor(ctx, team, tournament, {
      userId: reader.user._id,
      isCaptain: viewerIsCaptain,
      canManage: viewerCanManage,
      onTeam: viewerOnTeam,
    })),
    viewerIsCaptain,
    viewerCanManage,
    ...(archived && { archived }),
    viewerOnTeam,
    viewerTeamName: await ownTeamName(ctx, reader),
  };
}

/** `teamId` is a string so a malformed id answers `null`, as an unknown one does, never a validator error. */
export const getForMember = query({
  args: { teamId: v.string() },
  returns: v.union(v.null(), teamForMemberValidator),
  handler: async (ctx, args): Promise<TeamForMember | null> => {
    const team = await teamById(ctx, args.teamId);
    if (team?.tournamentId !== undefined) return tournamentTeamForMember(ctx, team);
    const found = await teamAndLeague(ctx, args.teamId);
    if (!found) return null;
    const { team: seasonTeam, league } = found;
    const reader = await requireSeasonMemberOrOrganizer(ctx, seasonTeam);
    const { user } = reader;
    const season = seasonTeam.seasonId && (await ctx.db.get('seasons', seasonTeam.seasonId));
    const organization = await ctx.db.get('organizations', seasonTeam.organizationId);
    if (!season || !organization) return null;
    const viewerCanManage = await canManageTeamOf(ctx, user._id, seasonTeam);
    const viewerIsCaptain = seasonTeam.captainUserId === user._id;
    const viewerOnTeam = reader.rosteredTeamIds.has(seasonTeam._id);
    const archived = league.status === 'archived';
    return {
      name: seasonTeam.name,
      organization: { name: organization.name, slug: organization.slug },
      league: { name: league.name, slug: league.slug },
      season: {
        name: season.name,
        slug: season.slug,
        startDate: season.startDate,
        ...(season.earliestPublishedGameDate !== undefined && {
          earliestPublishedGameDate: season.earliestPublishedGameDate,
        }),
        ...(!chargesNothing(season) && { hasPrice: true }),
      },
      minimumRosterSize: season.minimumRosterSize,
      ...(season.maxRosterSize !== undefined && { maxRosterSize: season.maxRosterSize }),
      rosterCount: seasonTeam.rosterCount,
      roster: await rosterOf(ctx, seasonTeam, reader, { viewerCanManage, archived }, season),
      ...(await teamFeesFor(ctx, seasonTeam, season, {
        userId: user._id,
        isCaptain: viewerIsCaptain,
        canManage: viewerCanManage,
        onTeam: viewerOnTeam,
      })),
      viewerIsCaptain,
      viewerCanManage,
      ...(archived && { archived }),
      viewerOnTeam,
      viewerTeamName: await ownTeamName(ctx, reader),
    };
  },
});

const seasonTeamsValidator = v.object({
  rows: v.array(v.object({ teamId: v.id('teams'), name: v.string(), isViewerTeam: v.boolean() })),
  total: v.number(),
});

async function tournamentTeamsForMember(
  ctx: Pick<QueryCtx, 'db' | 'auth'>,
  team: Doc<'teams'>,
): Promise<Infer<typeof seasonTeamsValidator> | null> {
  const { rosteredTeamIds } = await requireTournamentTeamMemberOrAdmin(ctx, team);
  const tournament = team.tournamentId && (await ctx.db.get('tournaments', team.tournamentId));
  if (!tournament) return null;
  const teams = await ctx.db
    .query('teams')
    .withIndex('by_tournamentId_and_sortName', (q) => q.eq('tournamentId', tournament._id))
    .take(SEASON_TEAMS_LIMIT);
  return {
    rows: teams.map((row) => ({
      teamId: row._id,
      name: row.name,
      isViewerTeam: rosteredTeamIds.has(row._id),
    })),
    total: tournament.teamCount ?? teams.length,
  };
}

export const listForSeasonMember = query({
  args: { teamId: v.string() },
  returns: v.union(v.null(), seasonTeamsValidator),
  handler: async (ctx, args) => {
    const named = await teamById(ctx, args.teamId);
    if (named?.tournamentId !== undefined) return tournamentTeamsForMember(ctx, named);
    const found = await teamAndLeague(ctx, args.teamId);
    if (!found) return null;
    const { team } = found;
    const { rosteredTeamIds } = await requireSeasonMemberOrOrganizer(ctx, team);
    const season = team.seasonId && (await ctx.db.get('seasons', team.seasonId));
    if (!season) return null;
    const teams = await ctx.db
      .query('teams')
      .withIndex('by_seasonId_and_sortName', (q) => q.eq('seasonId', season._id))
      .take(SEASON_TEAMS_LIMIT);
    return {
      rows: teams.map((row) => ({
        teamId: row._id,
        name: row.name,
        isViewerTeam: rosteredTeamIds.has(row._id),
      })),
      total: season.teamCount,
    };
  },
});

const tournamentOrganizerTeamsValidator = v.object({
  rows: v.array(
    v.object({
      teamId: v.id('teams'),
      name: v.string(),
      captainName: v.string(),
      rosterCount: v.number(),
      pendingInviteCount: v.number(),
      confirmed: v.optional(confirmationFields.confirmed),
      reasons: v.optional(confirmationFields.reasons),
      /** Set when the tournament has a team price. */
      teamPrice: v.optional(v.union(v.literal('due'), v.literal('processing'), v.literal('paid'))),
      /** Set beside `paid`, which is all the previous frontend reads. */
      teamPricePaidOffline: v.optional(v.literal(true)),
      teamPriceAdjustment: teamPriceAdjustmentValidator,
    }),
  ),
  teamCount: v.number(),
});

async function tournamentTeamFees(
  ctx: Pick<QueryCtx, 'db'>,
  team: Doc<'teams'>,
  tournament: Doc<'tournaments'>,
) {
  const { teamPrice, ...fees } = await organizerTeamFees(ctx, team, tournament);
  const paidOffline = teamPrice === 'paid_offline';
  return {
    ...fees,
    ...(teamPrice && { teamPrice: paidOffline ? ('paid' as const) : teamPrice }),
    ...(paidOffline && { teamPricePaidOffline: true as const }),
  };
}

export const listForTournamentOrganizer = query({
  args: tournamentSlugsValidator.fields,
  returns: v.union(v.null(), tournamentOrganizerTeamsValidator),
  handler: async (ctx, { orgSlug, tournamentSlug }) => {
    const organization = await findOrganizationBySlug(ctx, orgSlug);
    // Null for any caller: the public page already shows whether the organization exists.
    if (!organization) return null;
    const found = await findTournamentBySlugs(ctx, organization, tournamentSlug);
    if (!found) {
      // Only staff learn that a web address is unused.
      await requireStaffOrForbidden(ctx, organization._id);
      return null;
    }
    await requireProgramOrganizerOrForbidden(ctx, found.program);
    const { tournament } = found;
    const teams = await ctx.db
      .query('teams')
      .withIndex('by_tournamentId_and_sortName', (q) => q.eq('tournamentId', tournament._id))
      .take(MAX_MAXIMUM_TEAMS);
    const captains = await Promise.all(
      teams.map((team) => ctx.db.get('users', team.captainUserId)),
    );
    const fees = await Promise.all(teams.map((team) => tournamentTeamFees(ctx, team, tournament)));
    return {
      rows: teams.map((team, index) => ({
        teamId: team._id,
        name: team.name,
        captainName: captains[index]?.name ?? '',
        rosterCount: team.rosterCount,
        pendingInviteCount: team.pendingInviteCount,
        ...fees[index],
      })),
      teamCount: tournament.teamCount ?? teams.length,
    };
  },
});

async function inactiveEntryIdsFor(
  ctx: Pick<QueryCtx, 'db'>,
  team: Doc<'teams'>,
  viewer: TeamViewer,
): Promise<Id<'rosterEntries'>[]> {
  const active = await activeRosterEntryIds(ctx, team);
  return (await rosteredEntriesOf(ctx, team._id))
    .filter(({ _id, userId }) => !active.has(_id) && (viewer.canManage || userId === viewer.userId))
    .map(({ _id }) => _id);
}

async function rosterOf(
  ctx: Pick<QueryCtx, 'db'>,
  team: Doc<'teams'>,
  reader: TeamReader,
  { viewerCanManage, archived }: { viewerCanManage: boolean; archived: boolean },
  { playerPriceCents }: Pick<ParentDoc, 'playerPriceCents'>,
) {
  const viewerId = reader.user._id;
  const priceStateOf =
    reader.organizes && playerPriceCents ? await playerPriceStates(ctx, team._id) : null;
  const markOfflineOf = ({ _id }: Doc<'rosterEntries'>) =>
    priceStateOf?.(_id) === 'due' && { viewerCanMarkOffline: true as const };
  const seesMinors = seesFullMinorNames(reader, team._id);
  const entries = await ctx.db
    .query('rosterEntries')
    .withIndex('by_teamId_and_status', (q) => q.eq('teamId', team._id).eq('status', 'rostered'))
    .take(ROSTER_READ_LIMIT);
  const rows = [];
  for (const entry of entries) {
    const name = await rosterEntryName(ctx, entry, { fullMinorNames: seesMinors });
    if (isMinorEntry(entry)) {
      const isGuardian = entry.userId === viewerId;
      const guardian = seesMinors ? await ctx.db.get('users', entry.userId) : null;
      rows.push({
        rosterEntryId: entry._id,
        name,
        isCaptain: false,
        isViewer: false,
        minor: seesMinors ? { guardianName: guardian?.name ?? '' } : null,
        viewerCanRename: isGuardian || (reader.organizes && !archived),
        viewerCanRemove: isGuardian || (viewerCanManage && !archived),
        ...markOfflineOf(entry),
      });
      continue;
    }
    const isCaptain = entry.userId === team.captainUserId;
    const placement = viewerCanManage ? await placementOf(ctx, entry) : null;
    rows.push({
      rosterEntryId: entry._id,
      name,
      isCaptain,
      isViewer: entry.userId === viewerId,
      minor: null,
      viewerCanRename: false,
      viewerCanRemove: viewerCanManage && !isCaptain && !archived,
      ...markOfflineOf(entry),
      ...(placement && { placement: { takesPayment: placement.paid !== null } }),
    });
  }
  return rows.sort(captainFirst);
}

function captainFirst(a: { isCaptain: boolean }, b: { isCaptain: boolean }): number {
  return Number(b.isCaptain) - Number(a.isCaptain);
}
