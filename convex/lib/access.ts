import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { ConvexError } from 'convex/values';
import { COACH_GONE, takesCoaches } from './coachInput';
import { forbidden, forbiddenTournamentTeam } from './forbidden';
import {
  mayInOrganization,
  mayInProgram,
  programRole,
  type OrganizationAction,
  type ProgramAction,
  type ProgramRole,
} from './permissions';
import { coachRowOf } from './programCoaches';
import { isCampRegistration, type RegistrationDoc, type RegistrationRef } from './registrationRef';
import { isMinorEntry, rosteredEntriesInSeason, rosteredEntriesInTournament } from './rosterWrites';
import { getCurrentUser } from './users';

type Ctx = Pick<QueryCtx | MutationCtx, 'auth' | 'db'>;

export interface Authorized {
  user: Doc<'users'>;
  membership: Doc<'memberships'>;
}

export async function requireUser(ctx: Ctx): Promise<Doc<'users'>> {
  const user = await getCurrentUser(ctx);
  if (!user) throw new Error('Sign in required');
  return user;
}

export async function membershipOf(
  ctx: Pick<Ctx, 'db'>,
  userId: Id<'users'>,
  organizationId: Id<'organizations'>,
): Promise<Doc<'memberships'> | null> {
  return ctx.db
    .query('memberships')
    .withIndex('by_userId_and_organizationId', (q) =>
      q.eq('userId', userId).eq('organizationId', organizationId),
    )
    .unique();
}

/** Someone with an organization-wide role that allows the action. */
export async function requireOrgAdmin(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
  action: OrganizationAction,
): Promise<Authorized> {
  const user = await requireUser(ctx);
  const membership = await membershipOf(ctx, user._id, organizationId);
  if (!membership || !mayInOrganization(membership.role, action)) throw new Error('Not allowed');
  return { user, membership };
}

export async function requireOrgAdminOrForbidden(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
  action: OrganizationAction,
): Promise<Authorized> {
  const user = await getCurrentUser(ctx);
  if (!user) throw forbidden();
  const membership = await membershipOf(ctx, user._id, organizationId);
  if (!membership || !mayInOrganization(membership.role, action)) throw forbidden();
  return { user, membership };
}

export async function hasOrgAdminRole(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
  action: OrganizationAction,
): Promise<boolean> {
  const user = await getCurrentUser(ctx);
  if (!user) return false;
  const membership = await membershipOf(ctx, user._id, organizationId);
  return mayInOrganization(membership?.role, action);
}

export async function requireLocationAdmin(
  ctx: Ctx,
  locationId: Id<'locations'>,
): Promise<Authorized & { location: Doc<'locations'> }> {
  const user = await requireUser(ctx);
  const location = await ctx.db.get('locations', locationId);
  if (!location) throw new Error('Not allowed');
  const membership = await membershipOf(ctx, user._id, location.organizationId);
  if (!membership || !mayInOrganization(membership.role, 'manageOrganization')) {
    throw new Error('Not allowed');
  }
  return { user, membership, location };
}

export function mayOrganizeLeague(
  { role, leagueIds }: Doc<'memberships'>,
  leagueId: Id<'leagues'>,
): boolean {
  return mayInProgram(programRole(role, leagueIds.includes(leagueId)), 'manage');
}

/** A manager of the league runs each of its seasons; a manager of one season runs that season alone. */
export function mayOrganizeSeason(
  { role, leagueIds, seasonIds = [] }: Doc<'memberships'>,
  season: Doc<'seasons'>,
): boolean {
  const isAssigned = leagueIds.includes(season.leagueId) || seasonIds.includes(season._id);
  return mayInProgram(programRole(role, isAssigned), 'manage');
}

async function organizesSeason(
  ctx: Ctx,
  userId: Id<'users'>,
  season: Doc<'seasons'>,
): Promise<boolean> {
  const membership = await membershipOf(ctx, userId, season.organizationId);
  return membership !== null && mayOrganizeSeason(membership, season);
}

export interface TeamReader {
  user: Doc<'users'>;
  /** The team the caller plays on in the season, null for a guardian or organizer on no roster. */
  ownTeamId: Id<'teams'> | null;
  /** Every team of the season with the caller's own entry or a minor's entry under them. */
  rosteredTeamIds: ReadonlySet<Id<'teams'>>;
  organizes: boolean;
}

/** Teams in a season see each other's rosters (requirements, Payments, rule 6), as do the season's organizers. A guardian of a minor is on the minor's team. */
export async function requireSeasonMemberOrOrganizer(
  ctx: Ctx,
  team: Doc<'teams'>,
): Promise<TeamReader> {
  const user = await getCurrentUser(ctx);
  const season = team.seasonId && (await ctx.db.get('seasons', team.seasonId));
  if (!user || !season) throw forbidden();
  const entries = await rosteredEntriesInSeason(ctx, season._id, user._id);
  const organizes = await organizesSeason(ctx, user._id, season);
  if (entries.length === 0 && !organizes) throw forbidden();
  return {
    user,
    ownTeamId: entries.find((entry) => !isMinorEntry(entry))?.teamId ?? null,
    rosteredTeamIds: new Set(entries.map((entry) => entry.teamId)),
    organizes,
  };
}

/** Teams in a tournament see each other's rosters, as do the staff who run it. A guardian of a minor is on the minor's team. */
export async function requireTournamentTeamMemberOrAdmin(
  ctx: Ctx,
  team: Doc<'teams'>,
): Promise<TeamReader> {
  const user = await getCurrentUser(ctx);
  if (!user || team.tournamentId === undefined) throw forbidden();
  const entries = await rosteredEntriesInTournament(ctx, team.tournamentId, user._id);
  const organizes = await organizesTournamentTeam(ctx, user._id, team);
  if (entries.length === 0 && !organizes) throw forbiddenTournamentTeam();
  return {
    user,
    ownTeamId: entries.find((entry) => !isMinorEntry(entry))?.teamId ?? null,
    rosteredTeamIds: new Set(entries.map((entry) => entry.teamId)),
    organizes,
  };
}

/** An owner or admin of the organization, or a manager assigned to the tournament's program. */
async function organizesTournamentTeam(
  ctx: Ctx,
  userId: Id<'users'>,
  team: Doc<'teams'>,
): Promise<boolean> {
  const tournament = team.tournamentId ? await ctx.db.get('tournaments', team.tournamentId) : null;
  const program = tournament ? await ctx.db.get('programs', tournament.programId) : null;
  if (program?.organizationId !== team.organizationId) return false;
  const membership = await membershipOf(ctx, userId, team.organizationId);
  return membership !== null && mayOrganizeProgram(membership, program);
}

export async function canManageTournamentTeam(
  ctx: Ctx,
  userId: Id<'users'>,
  team: Doc<'teams'>,
): Promise<boolean> {
  return team.captainUserId === userId || (await organizesTournamentTeam(ctx, userId, team));
}

export async function organizesTeam(
  ctx: Ctx,
  userId: Id<'users'>,
  team: Doc<'teams'>,
): Promise<boolean> {
  if (team.tournamentId !== undefined) return organizesTournamentTeam(ctx, userId, team);
  const season = team.seasonId ? await ctx.db.get('seasons', team.seasonId) : null;
  return season !== null && (await organizesSeason(ctx, userId, season));
}

export async function canManageTeamOf(
  ctx: Ctx,
  userId: Id<'users'>,
  team: Doc<'teams'>,
): Promise<boolean> {
  return team.captainUserId === userId || (await organizesTeam(ctx, userId, team));
}

/** An unknown team and another organization's look alike. */
export async function requireTeamOrganizerOrForbidden(
  ctx: Ctx,
  teamId: Id<'teams'>,
): Promise<{ user: Doc<'users'>; team: Doc<'teams'> }> {
  const user = await requireUser(ctx);
  const team = await ctx.db.get('teams', teamId);
  if (!team || !(await organizesTeam(ctx, user._id, team))) throw forbidden();
  return { user, team };
}

/** For the organizers of the entry's team. */
export async function requireEntryOrganizerOrForbidden(
  ctx: Ctx,
  rosterEntryId: Id<'rosterEntries'>,
): Promise<{ user: Doc<'users'>; team: Doc<'teams'>; entry: Doc<'rosterEntries'> }> {
  await requireUser(ctx);
  const entry = await ctx.db.get('rosterEntries', rosterEntryId);
  if (!entry) throw forbidden();
  return { ...(await requireTeamOrganizerOrForbidden(ctx, entry.teamId)), entry };
}

/** For the organizers of the season the person waits in. An unknown free agent and another season's look alike. */
export async function requireFreeAgentOrganizerOrForbidden(
  ctx: Ctx,
  freeAgentId: Id<'freeAgents'>,
): Promise<{ user: Doc<'users'>; freeAgent: Doc<'freeAgents'>; season: Doc<'seasons'> }> {
  const user = await requireUser(ctx);
  const freeAgent = await ctx.db.get('freeAgents', freeAgentId);
  const season = freeAgent && (await ctx.db.get('seasons', freeAgent.seasonId));
  if (!season || !(await organizesSeason(ctx, user._id, season))) throw forbidden();
  return { user, freeAgent, season };
}

/** An unknown team and another organization's look alike. */
export async function requireCaptainOrForbidden(
  ctx: Ctx,
  teamId: Id<'teams'>,
): Promise<{ user: Doc<'users'>; team: Doc<'teams'> }> {
  const user = await getCurrentUser(ctx);
  const team = await ctx.db.get('teams', teamId);
  if (!user || team?.captainUserId !== user._id) throw forbidden();
  return { user, team };
}

/** The adult themself, or a minor's guardian, whose id the entry carries. An unknown entry and another person's look alike. */
export async function requireOwnEntryOrForbidden(
  ctx: Ctx,
  rosterEntryId: Id<'rosterEntries'>,
): Promise<{ user: Doc<'users'>; entry: Doc<'rosterEntries'>; team: Doc<'teams'> }> {
  const user = await getCurrentUser(ctx);
  const entry = await ctx.db.get('rosterEntries', rosterEntryId);
  if (!user || entry?.userId !== user._id) throw forbidden();
  const team = await ctx.db.get('teams', entry.teamId);
  if (!team) throw forbidden();
  return { user, entry, team };
}

function registrationOf(
  ctx: Pick<QueryCtx, 'db'>,
  ref: RegistrationRef,
): Promise<RegistrationDoc | null> {
  return 'campRegistrationId' in ref
    ? ctx.db.get('campRegistrations', ref.campRegistrationId)
    : ctx.db.get('trainingRegistrations', ref.trainingRegistrationId);
}

/** The account holder, for themself or their child. An unknown registration and another person's look alike, also to the program's organizers. */
export async function requireOwnRegistrationOrForbidden(
  ctx: Ctx,
  ref: RegistrationRef,
): Promise<{ user: Doc<'users'>; registration: RegistrationDoc }> {
  const user = await getCurrentUser(ctx);
  const registration = await registrationOf(ctx, ref);
  if (!user || registration?.userId !== user._id) throw forbidden();
  return { user, registration };
}

/** The free agent alone. An unknown id and another person's look alike, also to the season's organizers. */
export async function requireOwnFreeAgentOrForbidden(
  ctx: Ctx,
  freeAgentId: Id<'freeAgents'>,
): Promise<{ user: Doc<'users'>; freeAgent: Doc<'freeAgents'> }> {
  const user = await getCurrentUser(ctx);
  const freeAgent = await ctx.db.get('freeAgents', freeAgentId);
  if (!user || freeAgent?.userId !== user._id) throw forbidden();
  return { user, freeAgent };
}

export async function requireTeamManager(ctx: Ctx, team: Doc<'teams'>): Promise<Doc<'users'>> {
  const user = await requireUser(ctx);
  if (!(await canManageTeamOf(ctx, user._id, team))) throw new Error('Not allowed');
  return user;
}

async function organizerOrForbidden(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
  isDraft: boolean,
  mayOrganize: (membership: Doc<'memberships'>) => boolean,
): Promise<Authorized | null> {
  const user = await getCurrentUser(ctx);
  const membership = user ? await membershipOf(ctx, user._id, organizationId) : null;
  // A draft answers null to anyone outside the staff, so nobody learns that its slug exists.
  if (isDraft && !membership) return null;
  if (!user || !membership || !mayOrganize(membership)) throw forbidden();
  return { user, membership };
}

export async function requireLeagueOrganizerOrForbidden(
  ctx: Ctx,
  league: Doc<'leagues'>,
): Promise<Authorized | null> {
  return organizerOrForbidden(
    ctx,
    league.organizationId,
    league.status !== 'published',
    (membership) => mayOrganizeLeague(membership, league._id),
  );
}

/** As `requireLeagueOrganizerOrForbidden`, with a draft season of a published league kept from outsiders too. */
export async function requireSeasonOrganizerOrForbidden(
  ctx: Ctx,
  league: Doc<'leagues'>,
  season: Doc<'seasons'>,
): Promise<Authorized | null> {
  return organizerOrForbidden(
    ctx,
    season.organizationId,
    league.status !== 'published' || season.status !== 'published',
    (membership) => mayOrganizeSeason(membership, season),
  );
}

export async function requireLeagueOrganizer(
  ctx: Ctx,
  leagueId: Id<'leagues'>,
): Promise<Authorized & { league: Doc<'leagues'> }> {
  const user = await requireUser(ctx);
  const league = await ctx.db.get('leagues', leagueId);
  if (!league) throw new Error('Not allowed');
  const membership = await membershipOf(ctx, user._id, league.organizationId);
  if (!membership || !mayOrganizeLeague(membership, leagueId)) throw new Error('Not allowed');
  return { user, membership, league };
}

export interface SeasonAccess extends Authorized {
  league: Doc<'leagues'>;
  season: Doc<'seasons'>;
}

/** Signed in first, so a season that does not exist and another organization's look alike. Throws on a draft season too, unlike `requireSeasonOrganizerOrForbidden`. */
export async function requireSeasonOrganizer(
  ctx: Ctx,
  seasonId: Id<'seasons'>,
): Promise<SeasonAccess> {
  const user = await requireUser(ctx);
  const season = await ctx.db.get('seasons', seasonId);
  if (!season) throw new Error('Not allowed');
  const league = await ctx.db.get('leagues', season.leagueId);
  if (league?.organizationId !== season.organizationId) throw new Error('Not allowed');
  const membership = await membershipOf(ctx, user._id, season.organizationId);
  if (!membership || !mayOrganizeSeason(membership, season)) throw new Error('Not allowed');
  return { user, membership, league, season };
}

/** Signed in first, so a game that does not exist and another organization's look alike. */
export async function requireLeagueGameOrganizer(
  ctx: Ctx,
  gameId: Id<'leagueGames'>,
): Promise<SeasonAccess & { game: Doc<'leagueGames'> }> {
  await requireUser(ctx);
  const game = await ctx.db.get('leagueGames', gameId);
  if (!game) throw new Error('Not allowed');
  const access = await requireSeasonOrganizer(ctx, game.seasonId);
  if (game.leagueId !== access.league._id || game.organizationId !== access.season.organizationId) {
    throw new Error('Not allowed');
  }
  return { ...access, game };
}

/** The game team's captain, or the season's organizers. Signed in first, so a game that does not exist, a team that is not in it, and another organization's look alike. */
export async function requireStatLineEditor(
  ctx: Ctx,
  { gameId, teamId }: { gameId: Id<'leagueGames'>; teamId: Id<'teams'> },
): Promise<{
  user: Doc<'users'>;
  game: Doc<'leagueGames'>;
  team: Doc<'teams'>;
  season: Doc<'seasons'>;
  league: Doc<'leagues'>;
  organizes: boolean;
}> {
  const user = await requireUser(ctx);
  const game = await ctx.db.get('leagueGames', gameId);
  if (!game || (teamId !== game.teamAId && teamId !== game.teamBId)) throw new Error('Not allowed');
  const team = await ctx.db.get('teams', teamId);
  const season = await ctx.db.get('seasons', game.seasonId);
  const league = await ctx.db.get('leagues', game.leagueId);
  if (!team || !season || !league) throw new Error('Not allowed');
  const organizes = await organizesSeason(ctx, user._id, season);
  if (!organizes && team.captainUserId !== user._id) throw new Error('Not allowed');
  return { user, game, team, season, league, organizes };
}

function mayOrganizeProgram(
  { role, programIds = [] }: Doc<'memberships'>,
  program: Doc<'programs'>,
): boolean {
  return mayInProgram(programRole(role, programIds.includes(program._id)), 'manage');
}

/** A league's program is run through `requireLeagueOrganizer`, so a program of the league type is refused here. */
export async function requireProgramOrganizer(
  ctx: Ctx,
  programId: Id<'programs'>,
): Promise<Authorized & { program: Doc<'programs'> }> {
  const user = await requireUser(ctx);
  const program = await ctx.db.get('programs', programId);
  if (!program || program.type === 'league') throw new Error('Not allowed');
  const membership = await membershipOf(ctx, user._id, program.organizationId);
  if (!membership || !mayOrganizeProgram(membership, program)) throw new Error('Not allowed');
  return { user, membership, program };
}

export interface ProgramReader extends Authorized {
  program: Doc<'programs'>;
  role: ProgramRole;
  may: (action: ProgramAction) => boolean;
}

/** Someone who may at least view a camp or training program: its organizers and its coaches. */
async function programReaderOf(
  ctx: Ctx,
  user: Doc<'users'>,
  program: Doc<'programs'>,
): Promise<ProgramReader | null> {
  const membership = await membershipOf(ctx, user._id, program.organizationId);
  if (!membership || !takesCoaches(program.type)) return null;
  const isAssigned = (membership.programIds ?? []).includes(program._id);
  const role =
    programRole(membership.role, isAssigned) ??
    programRole(membership.role, false, (await coachRowOf(ctx, user._id, program)) !== null);
  if (role === null || !mayInProgram(role, 'view')) return null;
  return { user, membership, program, role, may: (action) => mayInProgram(role, action) };
}

/** For the organizers and coaches of a camp or training program. `may` says which fields of it to answer with. */
export async function requireProgramReader(
  ctx: Ctx,
  programId: Id<'programs'>,
): Promise<ProgramReader> {
  const user = await requireUser(ctx);
  const program = await ctx.db.get('programs', programId);
  const reader = program && (await programReaderOf(ctx, user, program));
  if (!reader) throw new Error('Not allowed');
  return reader;
}

export async function requireProgramReaderOrForbidden(
  ctx: Ctx,
  program: Doc<'programs'>,
): Promise<ProgramReader> {
  const user = await getCurrentUser(ctx);
  const reader = user && (await programReaderOf(ctx, user, program));
  if (!reader) throw forbidden();
  return reader;
}

function requireManage<Reader extends ProgramReader>(reader: Reader): Reader {
  if (!reader.may('manage')) throw new Error('Not allowed');
  return reader;
}

/** Signed in first, so a camp that does not exist and another organization's look alike. */
export async function requireCampReader(
  ctx: Ctx,
  campId: Id<'camps'>,
): Promise<ProgramReader & { camp: Doc<'camps'> }> {
  await requireUser(ctx);
  const camp = await ctx.db.get('camps', campId);
  if (!camp) throw new Error('Not allowed');
  const access = await requireProgramReader(ctx, camp.programId);
  if (access.program.type !== 'camp' || access.program.organizationId !== camp.organizationId) {
    throw new Error('Not allowed');
  }
  return { ...access, camp };
}

export async function requireCampOrganizer(ctx: Ctx, campId: Id<'camps'>) {
  return requireManage(await requireCampReader(ctx, campId));
}

export async function requireCampSessionReader(
  ctx: Ctx,
  campSessionId: Id<'campSessions'>,
): Promise<ProgramReader & { camp: Doc<'camps'>; campSession: Doc<'campSessions'> }> {
  await requireUser(ctx);
  const campSession = await ctx.db.get('campSessions', campSessionId);
  if (!campSession) throw new Error('Not allowed');
  const access = await requireCampReader(ctx, campSession.campId);
  return { ...access, campSession };
}

export async function requireCampSessionOrganizer(ctx: Ctx, campSessionId: Id<'campSessions'>) {
  return requireManage(await requireCampSessionReader(ctx, campSessionId));
}

/** Signed in first, so a training program that does not exist and another organization's look alike. */
export async function requireTrainingReader(
  ctx: Ctx,
  trainingId: Id<'trainings'>,
): Promise<ProgramReader & { training: Doc<'trainings'> }> {
  await requireUser(ctx);
  const training = await ctx.db.get('trainings', trainingId);
  if (!training) throw new Error('Not allowed');
  const access = await requireProgramReader(ctx, training.programId);
  if (
    access.program.type !== 'training' ||
    access.program.organizationId !== training.organizationId
  ) {
    throw new Error('Not allowed');
  }
  return { ...access, training };
}

export async function requireTrainingOrganizer(ctx: Ctx, trainingId: Id<'trainings'>) {
  return requireManage(await requireTrainingReader(ctx, trainingId));
}

/** For the owners and admins, who choose the coaches. Signed in first, so a program that does not exist and another organization's look alike. */
export async function requireCoachesEditor(
  ctx: Ctx,
  programId: Id<'programs'>,
): Promise<Authorized & { program: Doc<'programs'> }> {
  await requireUser(ctx);
  const program = await ctx.db.get('programs', programId);
  if (!program || !takesCoaches(program.type)) throw new Error('Not allowed');
  return { ...(await requireOrgAdmin(ctx, program.organizationId, 'manageStaff')), program };
}

/** A coach of another program answers like one who was removed. */
export async function requireCoachEditor(
  ctx: Ctx,
  {
    programId,
    programCoachId,
  }: { programId: Id<'programs'>; programCoachId: Id<'programCoaches'> },
): Promise<Authorized & { program: Doc<'programs'>; coach: Doc<'programCoaches'> }> {
  const access = await requireCoachesEditor(ctx, programId);
  const coach = await ctx.db.get('programCoaches', programCoachId);
  if (coach?.programId !== programId) throw new ConvexError(COACH_GONE);
  return { ...access, coach };
}

export async function requireTrainingClassReader(
  ctx: Ctx,
  trainingClassId: Id<'trainingClasses'>,
): Promise<ProgramReader & { training: Doc<'trainings'>; trainingClass: Doc<'trainingClasses'> }> {
  await requireUser(ctx);
  const trainingClass = await ctx.db.get('trainingClasses', trainingClassId);
  if (!trainingClass) throw new Error('Not allowed');
  const access = await requireTrainingReader(ctx, trainingClass.trainingId);
  return { ...access, trainingClass };
}

export async function requireTrainingClassOrganizer(
  ctx: Ctx,
  trainingClassId: Id<'trainingClasses'>,
) {
  return requireManage(await requireTrainingClassReader(ctx, trainingClassId));
}

/** Signed in first, so a tournament that does not exist and another organization's look alike. */
export async function requireTournamentOrganizer(
  ctx: Ctx,
  tournamentId: Id<'tournaments'>,
): Promise<Authorized & { program: Doc<'programs'>; tournament: Doc<'tournaments'> }> {
  await requireUser(ctx);
  const tournament = await ctx.db.get('tournaments', tournamentId);
  if (!tournament) throw new Error('Not allowed');
  const access = await requireProgramOrganizer(ctx, tournament.programId);
  return { ...access, tournament };
}

export async function requireGameOrganizer(
  ctx: Ctx,
  gameId: Id<'tournamentGames'>,
): Promise<
  Authorized & {
    program: Doc<'programs'>;
    tournament: Doc<'tournaments'>;
    game: Doc<'tournamentGames'>;
  }
> {
  await requireUser(ctx);
  const game = await ctx.db.get('tournamentGames', gameId);
  if (!game) throw new Error('Not allowed');
  const access = await requireTournamentOrganizer(ctx, game.tournamentId);
  return { ...access, game };
}

/** For the organizers of the registration's camp or training program. An unknown registration and another organization's look alike. */
export async function requireRegistrationOrganizerOrForbidden(
  ctx: Ctx,
  ref: RegistrationRef,
): Promise<{ user: Doc<'users'>; registration: RegistrationDoc }> {
  await requireUser(ctx);
  const registration = await registrationOf(ctx, ref);
  const parent =
    registration &&
    (isCampRegistration(registration)
      ? await ctx.db.get('camps', registration.campId)
      : await ctx.db.get('trainings', registration.trainingId));
  const program = parent && (await ctx.db.get('programs', parent.programId));
  if (!registration || program?.organizationId !== registration.organizationId) throw forbidden();
  const { user } = await requireProgramOrganizerOrForbidden(ctx, program);
  return { user, registration };
}

export async function requireStaffOrForbidden(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<Authorized> {
  const user = await getCurrentUser(ctx);
  const membership = user ? await membershipOf(ctx, user._id, organizationId) : null;
  if (!user || !membership) throw forbidden();
  return { user, membership };
}

export async function requireProgramOrganizerOrForbidden(
  ctx: Ctx,
  program: Doc<'programs'>,
): Promise<Authorized> {
  const access = await requireStaffOrForbidden(ctx, program.organizationId);
  if (program.type === 'league' || !mayOrganizeProgram(access.membership, program)) {
    throw forbidden();
  }
  return access;
}
