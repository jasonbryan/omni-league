import { ConvexError, v, type Infer } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import {
  ageGroupValidator,
  customLevelNameKey,
  genderValidator,
  isLevelOfSport,
  isPlayersPerSideOfSport,
  playersPerSideOfSport,
  standardLevelValidator,
  type AgeGroup,
  type Gender,
  type StandardLevel,
} from './divisions';
import { CAMP_SESSIONS_LIMIT } from './campLookup';
import { LEAGUE_MESSAGES, type LeagueInputError } from './leagueInput';
import { classDates, MAX_TRAINING_WEEKS, type TrainingPattern } from './trainingPattern';
import { leagueDivisionSearchWords, type LeagueDivisionFields } from './leagueDivision';
import { leagueStatusValidator, type LeagueStatus } from './leagueStatus';
import { dateAtUtcMinus12 } from './registration';
import { joinSearchText } from './searchQuery';
import {
  DEFAULT_BRACKET_TYPE,
  DEFAULT_STRUCTURE,
  editableOf,
  type BracketType,
  type GrandFinal,
  type Structure,
  type TournamentEditable,
} from './tournamentEdit';
import type { SeasonStatus } from './seasonStatus';
import { isChoosableSlug, isSlug, MAX_SLUG_LENGTH, MIN_SLUG_LENGTH, slugify } from './slugs';
import {
  ROSTER_SIZE_INPUT_MAX,
  sportName,
  sportValidator,
  type Sport,
  type SportCounts,
} from './sports';

export const divisionSeedValidator = v.object({
  gender: genderValidator,
  playersPerSide: v.number(),
  level: standardLevelValidator,
  customLevel: v.optional(v.string()),
  ageGroup: ageGroupValidator,
  minimumRosterSize: v.optional(v.number()),
});

export type DivisionSeed = Infer<typeof divisionSeedValidator>;

export function defaultDivision(sport: Sport): DivisionSeed {
  return {
    gender: 'coed',
    playersPerSide: playersPerSideOfSport(sport)[0],
    level: 'rec',
    ageGroup: 'adult',
  };
}

export const leagueSeedValidator = v.object({
  name: v.string(),
  sport: sportValidator,
  locations: v.array(v.string()),
  status: v.optional(leagueStatusValidator),
  // Optional only because the `testing:` seeds fill in a default.
  division: v.optional(divisionSeedValidator),
});

export const tenantValidator = v.object({
  organization: v.object({ name: v.string(), slug: v.string(), cityState: v.optional(v.string()) }),
  locations: v.array(v.object({ name: v.string(), address: v.string() })),
  leagues: v.array(leagueSeedValidator),
});

export type LeagueSeedInput = Infer<typeof leagueSeedValidator>;
export type LeagueSeed = Omit<LeagueSeedInput, 'division'> & { division: DivisionSeed };
export type LocationSeed = Infer<typeof tenantValidator>['locations'][number];
export type Tenant = Omit<Infer<typeof tenantValidator>, 'leagues'> & { leagues: LeagueSeed[] };

export function sortName(name: string): string {
  return name.toLowerCase();
}

// Compared on the UTC-12 day, as every deadline is, so a program stays current until its last day has ended everywhere.
export function programEndFields(
  type: Doc<'programs'>['type'],
  endDate: string | undefined,
): { current: boolean; endDate: string | undefined } {
  if (type === 'league') return { current: true, endDate: undefined };
  return { current: endDate !== undefined && endDate >= dateAtUtcMinus12(Date.now()), endDate };
}

async function syncProgramEnd(
  ctx: Pick<MutationCtx, 'db'>,
  program: Doc<'programs'>,
  endDate: string | undefined,
): Promise<boolean> {
  const fields = programEndFields(program.type, endDate);
  if (program.endDate === fields.endDate && program.current === fields.current) return false;
  await ctx.db.patch('programs', program._id, fields);
  return true;
}

// An organization's `sortName` and `hasPublishedLeague` feed the organizations list: a writer that renames an organization, or unpublishes or deletes its last published league, must keep both current.
async function markHasPublishedLeague(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
): Promise<void> {
  const organization = await organizationOf(ctx, organizationId);
  if (organization.hasPublishedLeague === true) return;
  await ctx.db.patch('organizations', organizationId, { hasPublishedLeague: true });
}

export const MAX_LEAGUES_SEARCH_UPDATED = 200;

export const MAX_PROGRAMS_SEARCH_UPDATED = 200;

const SEARCHED_PROGRAM_TYPES = ['league', 'tournament', 'camp', 'training'] as const;

type ProgramSearchFields = LeagueDivisionFields & Pick<Doc<'programs'>, 'name' | 'locationIds'>;

async function locationNamesOf(
  ctx: Pick<MutationCtx, 'db'>,
  organization: Doc<'organizations'>,
  locationIds: readonly Id<'locations'>[],
): Promise<string[]> {
  const names: string[] = [];
  for (const id of locationIds) {
    const location = await ctx.db.get('locations', id);
    if (location?.organizationId === organization._id) names.push(location.name);
  }
  return names;
}

// Every writer of a league's or tournament's name, sport, division, or locations, of a camp's or training program's name, sport, or locations, of a location's name, or of an organization's name or City, state keeps `searchText` current through these, so a new writer must too.
async function programSearchText(
  ctx: Pick<MutationCtx, 'db'>,
  organization: Doc<'organizations'>,
  program: ProgramSearchFields,
): Promise<string> {
  return joinSearchText([
    program.name,
    ...(await leagueDivisionSearchWords(ctx, program)),
    organization.name,
    ...(await locationNamesOf(ctx, organization, program.locationIds)),
    organization.cityState,
  ]);
}

// The `programs` row of a camp or training program holds the sport's default division for the schema's sake, so its words stay out and a division search never finds one.
async function divisionlessSearchText(
  ctx: Pick<MutationCtx, 'db'>,
  organization: Doc<'organizations'>,
  program: Pick<Doc<'programs'>, 'name' | 'sport' | 'locationIds'>,
): Promise<string> {
  return joinSearchText([
    program.name,
    sportName(program.sport),
    organization.name,
    ...(await locationNamesOf(ctx, organization, program.locationIds)),
    organization.cityState,
  ]);
}

function searchTextOfProgram(
  ctx: Pick<MutationCtx, 'db'>,
  organization: Doc<'organizations'>,
  program: Doc<'programs'>,
): Promise<string> {
  return program.type === 'camp' || program.type === 'training'
    ? divisionlessSearchText(ctx, organization, program)
    : programSearchText(ctx, organization, program);
}

async function organizationOf(
  ctx: Pick<MutationCtx, 'db'>,
  organizationId: Id<'organizations'>,
): Promise<Doc<'organizations'>> {
  const organization = await ctx.db.get('organizations', organizationId);
  if (!organization) throw new Error('No organization has this id');
  return organization;
}

async function refreshSearchText(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  locationId?: Id<'locations'>,
): Promise<void> {
  await refreshLeaguesSearchText(ctx, organizationId, locationId);
  await refreshProgramsSearchText(ctx, organizationId, locationId);
}

async function refreshLeaguesSearchText(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  locationId?: Id<'locations'>,
): Promise<void> {
  const organization = await organizationOf(ctx, organizationId);
  const leagues = await ctx.db
    .query('leagues')
    .withIndex('by_organizationId_and_name', (q) => q.eq('organizationId', organizationId))
    .take(MAX_LEAGUES_SEARCH_UPDATED + 1);
  if (leagues.length > MAX_LEAGUES_SEARCH_UPDATED) {
    throw new Error(
      `Organization ${JSON.stringify(organization.slug)} has more than ${MAX_LEAGUES_SEARCH_UPDATED} leagues, so their search text cannot be rewritten in one change`,
    );
  }
  for (const league of leagues) {
    if (locationId !== undefined && !league.locationIds.includes(locationId)) continue;
    const searchText = await programSearchText(ctx, organization, league);
    if (league.searchText !== searchText) {
      await ctx.db.patch('leagues', league._id, { searchText });
    }
  }
}

async function refreshProgramsSearchText(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  locationId?: Id<'locations'>,
): Promise<void> {
  const organization = await organizationOf(ctx, organizationId);
  const programs: Doc<'programs'>[] = [];
  for (const type of SEARCHED_PROGRAM_TYPES) {
    const ofType = await ctx.db
      .query('programs')
      .withIndex('by_organizationId_and_type_and_status_and_sortName', (q) =>
        q.eq('organizationId', organizationId).eq('type', type),
      )
      .take(MAX_PROGRAMS_SEARCH_UPDATED + 1);
    if (ofType.length > MAX_PROGRAMS_SEARCH_UPDATED) {
      throw new Error(
        `Organization ${JSON.stringify(organization.slug)} has more than ${MAX_PROGRAMS_SEARCH_UPDATED} ${type} programs, so their search text cannot be rewritten in one change`,
      );
    }
    programs.push(...ofType);
  }
  for (const program of programs) {
    if (locationId !== undefined && !program.locationIds.includes(locationId)) continue;
    const searchText = await searchTextOfProgram(ctx, organization, program);
    if (program.searchText !== searchText) {
      await ctx.db.patch('programs', program._id, { searchText });
    }
  }
}

type Counter = 'leagueCount' | 'locationCount';

// An unset counter stays unset: the `seed:demo` backfill recounts it and skips a set one.
async function increment(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  counter: Counter,
): Promise<void> {
  const organization: Doc<'organizations'> | null = await ctx.db.get(
    'organizations',
    organizationId,
  );
  if (!organization) throw new Error('No organization has this id');
  const count = organization[counter];
  if (count === undefined) return;
  await ctx.db.patch('organizations', organizationId, { [counter]: count + 1 });
}

export async function recountDraftLeagues(
  ctx: Pick<QueryCtx, 'db'>,
  organizationId: Id<'organizations'>,
): Promise<number> {
  const drafts = await ctx.db
    .query('leagues')
    .withIndex('by_organizationId_and_status_and_sortName', (q) =>
      q.eq('organizationId', organizationId).eq('status', 'draft'),
    )
    .take(BACKFILL_SCAN_LIMIT);
  return drafts.length;
}

// Every league that enters or leaves `draft` goes through here, so `organizations.draftLeagueCount` stays equal to their count; a new writer does too.
// Called after the row changed, so an unset counter's recount already includes the change.
async function changeDraftLeagueCount(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  change: 1 | -1,
): Promise<void> {
  const organization = await organizationOf(ctx, organizationId);
  const draftLeagueCount =
    organization.draftLeagueCount === undefined
      ? await recountDraftLeagues(ctx, organizationId)
      : Math.max(0, organization.draftLeagueCount + change);
  await ctx.db.patch('organizations', organizationId, { draftLeagueCount });
}

export async function backfillDraftLeagueCounts(ctx: MutationCtx): Promise<number> {
  let backfilled = 0;
  for (const organization of await ctx.db.query('organizations').take(BACKFILL_SCAN_LIMIT)) {
    if (organization.draftLeagueCount !== undefined) continue;
    await ctx.db.patch('organizations', organization._id, {
      draftLeagueCount: await recountDraftLeagues(ctx, organization._id),
    });
    backfilled++;
  }
  return backfilled;
}

export async function organizationSlugTaken(
  ctx: Pick<QueryCtx, 'db'>,
  slug: string,
): Promise<boolean> {
  const taken = await ctx.db
    .query('organizations')
    .withIndex('by_slug', (q) => q.eq('slug', slug))
    .first();
  return taken !== null;
}

async function assertSlugFree(ctx: MutationCtx, slug: string): Promise<void> {
  if (!isSlug(slug)) {
    throw new Error(
      `Organization slug ${JSON.stringify(slug)} is not a slug (lowercase letters and digits ` +
        `joined by single hyphens, ${MIN_SLUG_LENGTH} to ${MAX_SLUG_LENGTH} characters)`,
    );
  }
  if (await organizationSlugTaken(ctx, slug)) {
    throw new Error(`Organization slug ${JSON.stringify(slug)} is taken`);
  }
}

export async function insertOrganization(
  ctx: MutationCtx,
  organization: { name: string; slug: string; cityState?: string | undefined },
): Promise<Id<'organizations'>> {
  const { name, slug, cityState } = organization;
  // Reserved slugs are allowed: the demo seeds use them.
  await assertSlugFree(ctx, slug);
  return ctx.db.insert('organizations', {
    name,
    slug,
    ...(cityState !== undefined && { cityState }),
    sortName: sortName(name),
    hasPublishedLeague: false,
    leagueCount: 0,
    draftLeagueCount: 0,
    locationCount: 0,
    staffCount: 0,
    pendingInviteCount: 0,
    sportLeagueCounts: {},
    sportLocationCounts: {},
  });
}

export async function updateOrganizationCityState(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  cityState: string | null,
): Promise<void> {
  await ctx.db.patch('organizations', organizationId, { cityState: cityState ?? undefined });
  await refreshSearchText(ctx, organizationId);
}

export async function insertTenant(ctx: MutationCtx, tenant: Tenant): Promise<Id<'organizations'>> {
  await assertSlugFree(ctx, tenant.organization.slug);

  const locationNames = new Set<string>();
  for (const location of tenant.locations) {
    if (locationNames.has(location.name)) {
      throw new Error(`Location ${JSON.stringify(location.name)} is listed twice`);
    }
    locationNames.add(location.name);
  }
  for (const league of tenant.leagues) {
    for (const location of league.locations) {
      if (!locationNames.has(location)) {
        throw new Error(
          `League ${JSON.stringify(league.name)} names the unknown location ${JSON.stringify(location)}`,
        );
      }
    }
  }

  const organizationId = await insertOrganization(ctx, tenant.organization);
  for (const location of tenant.locations) {
    await insertLocation(ctx, organizationId, location);
  }
  for (const league of tenant.leagues) {
    await insertLeague(ctx, organizationId, league);
  }
  return organizationId;
}

export async function insertLocation(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  location: LocationSeed,
): Promise<Id<'locations'>> {
  const locationId = await ctx.db.insert('locations', {
    organizationId,
    name: location.name,
    address: location.address,
    sortName: sortName(location.name),
  });
  await increment(ctx, organizationId, 'locationCount');
  return locationId;
}

export async function updateLocation(
  ctx: MutationCtx,
  location: Doc<'locations'>,
  change: LocationSeed,
): Promise<void> {
  await ctx.db.patch('locations', location._id, {
    name: change.name,
    address: change.address,
    sortName: sortName(change.name),
  });
  await refreshSearchText(ctx, location.organizationId, location._id);
}

export async function insertLeague(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  league: LeagueSeed,
): Promise<{ leagueId: Id<'leagues'>; slug: string }> {
  const locationIds: Id<'locations'>[] = [];
  for (const name of league.locations) {
    const location = await ctx.db
      .query('locations')
      .withIndex('by_organizationId_and_name', (q) =>
        q.eq('organizationId', organizationId).eq('name', name),
      )
      .first();
    if (!location) {
      throw new Error(
        `League ${JSON.stringify(league.name)} names the unknown location ${JSON.stringify(name)}`,
      );
    }
    locationIds.push(location._id);
  }
  const slug = await nextFreeSlug(ctx, organizationId, slugify(league.name));
  const division = await resolveDivision(ctx, organizationId, league.sport, league.division);
  const leagueId = await insertLeagueRow(
    ctx,
    organizationId,
    { name: league.name, slug, sport: league.sport, locationIds, division },
    league.status ?? 'published',
  );
  return { leagueId, slug };
}

export interface LeagueDivision {
  gender: Gender;
  playersPerSide: number;
  level: StandardLevel;
  customLevelId?: Id<'customLevels'>;
  ageGroup: AgeGroup;
  minimumRosterSize?: number;
}

export interface NewLeague {
  name: string;
  slug: string;
  sport: Sport;
  locationIds: Id<'locations'>[];
  division: LeagueDivision;
}

async function resolveDivision(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  sport: Sport,
  { customLevel, ...division }: DivisionSeed,
): Promise<LeagueDivision> {
  if (customLevel === undefined) return division;
  const found = await findCustomLevel(ctx, organizationId, sport, customLevel);
  if (!found) {
    throw new Error(`No custom level ${JSON.stringify(customLevel)} exists for ${sport}`);
  }
  if (found.standardLevel !== division.level) {
    throw new Error(
      `Custom level ${JSON.stringify(customLevel)} maps to ${found.standardLevel}, not ${division.level}`,
    );
  }
  return { ...division, customLevelId: found._id };
}

export interface NewCustomLevel {
  sport: Sport;
  name: string;
  standardLevel: StandardLevel;
}

export async function findCustomLevel(
  ctx: Pick<MutationCtx, 'db'>,
  organizationId: Id<'organizations'>,
  sport: Sport,
  name: string,
): Promise<Doc<'customLevels'> | null> {
  return ctx.db
    .query('customLevels')
    .withIndex('by_organizationId_and_sport_and_nameKey', (q) =>
      q
        .eq('organizationId', organizationId)
        .eq('sport', sport)
        .eq('nameKey', customLevelNameKey(name)),
    )
    .unique();
}

// The caller has checked access and that the name is free.
export async function insertCustomLevel(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  level: NewCustomLevel,
): Promise<Id<'customLevels'>> {
  if (!isLevelOfSport(level.sport, level.standardLevel)) {
    throw new Error(`Level ${level.standardLevel} is not a level of ${level.sport}`);
  }
  return ctx.db.insert('customLevels', {
    organizationId,
    sport: level.sport,
    name: level.name,
    nameKey: customLevelNameKey(level.name),
    standardLevel: level.standardLevel,
    createdAt: Date.now(),
  });
}

// The caller has checked access and that no program uses it.
export async function deleteCustomLevel(
  ctx: MutationCtx,
  customLevelId: Id<'customLevels'>,
): Promise<void> {
  await ctx.db.delete('customLevels', customLevelId);
}

export async function insertDraftLeague(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  league: NewLeague,
): Promise<Id<'leagues'>> {
  return insertLeagueRow(ctx, organizationId, league, 'draft');
}

export interface NewTournament {
  name: string;
  slug: string;
  sport: Sport;
  locationIds: Id<'locations'>[];
  division: Omit<LeagueDivision, 'minimumRosterSize'>;
  startDate: string;
  endDate: string;
  registrationDeadline: string;
  maximumTeams: number;
  structure?: Structure;
  bracketType?: BracketType;
  grandFinal?: GrandFinal;
}

// The caller has checked access, the input, and that the slug is free. The minimum roster size is the division's players per side, which a tournament cannot raise.
export async function insertDraftTournament(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  tournament: NewTournament,
): Promise<Id<'tournaments'>> {
  const { division } = tournament;
  assertDivision(tournament.sport, division);
  const searchText = await programSearchText(ctx, await organizationOf(ctx, organizationId), {
    organizationId,
    name: tournament.name,
    sport: tournament.sport,
    locationIds: tournament.locationIds,
    ...division,
  });
  const programId = await ctx.db.insert('programs', {
    organizationId,
    type: 'tournament',
    name: tournament.name,
    sortName: sortName(tournament.name),
    slug: tournament.slug,
    sport: tournament.sport,
    status: 'draft',
    locationIds: tournament.locationIds,
    ...divisionFields(division),
    searchText,
    ...programEndFields('tournament', tournament.endDate),
  });
  return ctx.db.insert('tournaments', {
    programId,
    organizationId,
    status: 'draft',
    sport: tournament.sport,
    startDate: tournament.startDate,
    endDate: tournament.endDate,
    registrationDeadline: tournament.registrationDeadline,
    maximumTeams: tournament.maximumTeams,
    minimumRosterSize: division.playersPerSide,
    structure: tournament.structure ?? DEFAULT_STRUCTURE,
    bracketType: tournament.bracketType ?? DEFAULT_BRACKET_TYPE,
    ...(tournament.grandFinal && { grandFinal: tournament.grandFinal }),
  });
}

export interface NewCamp {
  name: string;
  slug: string;
  sport: Sport;
  locationIds: Id<'locations'>[];
  minimumAge: number;
  maximumAge: number;
}

// The caller has checked access, the input, and that the slug is free. `programs` requires a division, which a camp has none of, so its row holds the sport's default and nothing reads it for a camp.
export async function insertDraftCamp(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  camp: NewCamp,
): Promise<Id<'camps'>> {
  const searchText = await divisionlessSearchText(
    ctx,
    await organizationOf(ctx, organizationId),
    camp,
  );
  const programId = await ctx.db.insert('programs', {
    organizationId,
    type: 'camp',
    name: camp.name,
    sortName: sortName(camp.name),
    slug: camp.slug,
    sport: camp.sport,
    status: 'draft',
    locationIds: camp.locationIds,
    ...defaultDivision(camp.sport),
    searchText,
    current: false,
  });
  return ctx.db.insert('camps', {
    programId,
    organizationId,
    status: 'draft',
    sport: camp.sport,
    minimumAge: camp.minimumAge,
    maximumAge: camp.maximumAge,
  });
}

export interface NewTraining {
  name: string;
  slug: string;
  sport: Sport;
  locationIds: Id<'locations'>[];
  coachName: string;
  minimumAge?: number;
  maximumAge?: number;
}

// The caller has checked access, the input, and that the slug is free. `programs` requires a division, which a training program has none of, so its row holds the sport's default and nothing reads it for a training program.
export async function insertDraftTraining(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  training: NewTraining,
): Promise<Id<'trainings'>> {
  const searchText = await divisionlessSearchText(
    ctx,
    await organizationOf(ctx, organizationId),
    training,
  );
  const programId = await ctx.db.insert('programs', {
    organizationId,
    type: 'training',
    name: training.name,
    sortName: sortName(training.name),
    slug: training.slug,
    sport: training.sport,
    status: 'draft',
    locationIds: training.locationIds,
    ...defaultDivision(training.sport),
    searchText,
    current: false,
  });
  return ctx.db.insert('trainings', {
    programId,
    organizationId,
    status: 'draft',
    sport: training.sport,
    coachName: training.coachName,
    ...(training.minimumAge !== undefined && { minimumAge: training.minimumAge }),
    ...(training.maximumAge !== undefined && { maximumAge: training.maximumAge }),
  });
}

// The caller has checked access, the input, and that the training program has no class yet.
export async function insertTrainingClasses(
  ctx: MutationCtx,
  training: Doc<'trainings'>,
  pattern: TrainingPattern,
): Promise<number> {
  const dates = classDates(pattern.firstDate, pattern.weeks);
  for (const date of dates) {
    await ctx.db.insert('trainingClasses', {
      trainingId: training._id,
      organizationId: training.organizationId,
      date,
      startTime: pattern.startTime,
      endTime: pattern.endTime,
      places: pattern.placesPerClass,
      registeredCount: 0,
      status: 'scheduled',
    });
  }
  await ctx.db.patch('trainings', training._id, { pattern });
  await refreshTraining(ctx, training._id);
  return dates.length;
}

// The seed's way to change a scheduled demo program; no organizer function edits the pattern once the classes exist.
export async function setTrainingSingleRegistration(
  ctx: MutationCtx,
  training: Doc<'trainings'>,
  allowed: boolean,
): Promise<boolean> {
  const { pattern } = training;
  if (pattern === undefined || pattern.allowSingleRegistration === allowed) return false;
  await ctx.db.patch('trainings', training._id, {
    pattern: { ...pattern, allowSingleRegistration: allowed },
  });
  return true;
}

// Read again: a caller that schedules classes holds a training row whose fields are already out of date.
async function refreshTraining(ctx: MutationCtx, trainingId: Id<'trainings'>): Promise<boolean> {
  const training = await ctx.db.get('trainings', trainingId);
  if (!training) throw new Error(`Training ${trainingId} does not exist`);
  const program = await ctx.db.get('programs', training.programId);
  if (program?.organizationId !== training.organizationId) {
    throw new Error(`Training ${trainingId} has no program of its organization`);
  }
  const classes = await ctx.db
    .query('trainingClasses')
    .withIndex('by_trainingId_and_date', (q) => q.eq('trainingId', trainingId))
    .take(MAX_TRAINING_WEEKS);
  const lastClassDate = classes.reduce<string | undefined>(
    (latest, { date, status }) =>
      status === 'scheduled' && (latest === undefined || date > latest) ? date : latest,
    undefined,
  );
  await syncProgramEnd(ctx, program, lastClassDate);
  const unchanged =
    training.status === program.status &&
    training.sport === program.sport &&
    training.lastClassDate === lastClassDate;
  if (unchanged) return false;
  await ctx.db.patch('trainings', trainingId, {
    status: program.status,
    sport: program.sport,
    lastClassDate,
  });
  return true;
}

export async function setTrainingClassStatus(
  ctx: MutationCtx,
  trainingClass: Doc<'trainingClasses'>,
  status: Doc<'trainingClasses'>['status'],
): Promise<void> {
  await ctx.db.patch('trainingClasses', trainingClass._id, { status });
  await refreshTraining(ctx, trainingClass.trainingId);
}

export async function publishTraining(ctx: MutationCtx, training: Doc<'trainings'>): Promise<void> {
  const program = await ctx.db.get('programs', training.programId);
  if (program?.organizationId !== training.organizationId) {
    throw new Error(`Training ${training._id} has no program of its organization`);
  }
  const searchText = await divisionlessSearchText(
    ctx,
    await organizationOf(ctx, program.organizationId),
    program,
  );
  if (program.status !== 'published' || program.searchText !== searchText) {
    await ctx.db.patch('programs', program._id, { status: 'published', searchText });
  }
  await refreshTraining(ctx, training._id);
}

// Recomputed for every row, because a write by a release that did not keep the fields leaves them stale on a row that has them.
export function backfillTrainingFields(
  ctx: MutationCtx,
  training: Doc<'trainings'>,
): Promise<boolean> {
  return refreshTraining(ctx, training._id);
}

async function endDateOfProgram(
  ctx: Pick<MutationCtx, 'db'>,
  program: Doc<'programs'>,
): Promise<string | undefined> {
  const programId = program._id;
  if (program.type === 'tournament') {
    const tournament = await ctx.db
      .query('tournaments')
      .withIndex('by_programId', (q) => q.eq('programId', programId))
      .unique();
    return tournament?.endDate;
  }
  if (program.type === 'camp') {
    const camp = await ctx.db
      .query('camps')
      .withIndex('by_programId', (q) => q.eq('programId', programId))
      .unique();
    return camp?.lastSessionEndDate;
  }
  if (program.type === 'training') {
    const training = await ctx.db
      .query('trainings')
      .withIndex('by_programId', (q) => q.eq('programId', programId))
      .unique();
    return training?.lastClassDate;
  }
  return undefined;
}

// Recomputed for every row, because a release that did not keep the fields leaves them missing or stale; the camp and training passes run first, so their type rows are current.
export async function backfillProgramEndFields(
  ctx: MutationCtx,
  program: Doc<'programs'>,
): Promise<boolean> {
  return syncProgramEnd(ctx, program, await endDateOfProgram(ctx, program));
}

export async function backfillAllProgramEndFields(ctx: MutationCtx): Promise<number> {
  let backfilled = 0;
  for (const program of await ctx.db.query('programs').take(BACKFILL_SCAN_LIMIT)) {
    if (await backfillProgramEndFields(ctx, program)) backfilled++;
  }
  return backfilled;
}

export async function backfillAllTrainingFields(ctx: MutationCtx): Promise<number> {
  let backfilled = 0;
  for (const training of await ctx.db.query('trainings').take(BACKFILL_SCAN_LIMIT)) {
    if (await backfillTrainingFields(ctx, training)) backfilled++;
  }
  return backfilled;
}

export interface NewCampSession {
  name: string;
  startDate: string;
  endDate: string;
  dailyStartTime?: string | undefined;
  dailyEndTime?: string | undefined;
  places: number;
  registrationDeadline: string;
}

// The caller has checked access and the input.
export async function insertCampSession(
  ctx: MutationCtx,
  camp: Doc<'camps'>,
  session: NewCampSession,
): Promise<Id<'campSessions'>> {
  const { dailyStartTime, dailyEndTime, ...fixed } = session;
  const id = await ctx.db.insert('campSessions', {
    ...fixed,
    ...(dailyStartTime !== undefined && { dailyStartTime }),
    ...(dailyEndTime !== undefined && { dailyEndTime }),
    campId: camp._id,
    organizationId: camp.organizationId,
    registeredCount: 0,
  });
  await refreshCamp(ctx, camp._id, 1);
  return id;
}

// The caller has checked access and that the session has no registrations.
export async function deleteCampSession(
  ctx: MutationCtx,
  session: Doc<'campSessions'>,
): Promise<void> {
  await ctx.db.delete('campSessions', session._id);
  await refreshCamp(ctx, session.campId, -1);
}

// With no counter yet, the sessions read here are the count, so the change is already in them.
async function refreshCamp(
  ctx: MutationCtx,
  campId: Id<'camps'>,
  sessionChange: -1 | 0 | 1,
): Promise<void> {
  // Read again: a caller that inserts several sessions holds a camp whose counter is already out of date.
  const camp = await ctx.db.get('camps', campId);
  if (!camp) throw new Error(`Camp ${campId} does not exist`);
  const program = await ctx.db.get('programs', camp.programId);
  if (program?.organizationId !== camp.organizationId) {
    throw new Error(`Camp ${campId} has no program of its organization`);
  }
  const sessions = await ctx.db
    .query('campSessions')
    .withIndex('by_campId_and_startDate', (q) => q.eq('campId', campId))
    .take(CAMP_SESSIONS_LIMIT);
  const sessionCount =
    camp.sessionCount === undefined
      ? sessions.length
      : Math.max(0, camp.sessionCount + sessionChange);
  const lastSessionEndDate = sessions.reduce<string | undefined>(
    (latest, { endDate }) => (latest === undefined || endDate > latest ? endDate : latest),
    undefined,
  );
  await ctx.db.patch('camps', campId, {
    sessionCount,
    status: program.status,
    sport: program.sport,
    lastSessionEndDate,
  });
  await syncProgramEnd(ctx, program, lastSessionEndDate);
}

export async function publishCamp(ctx: MutationCtx, camp: Doc<'camps'>): Promise<void> {
  const program = await ctx.db.get('programs', camp.programId);
  if (program?.organizationId !== camp.organizationId) {
    throw new Error(`Camp ${camp._id} has no program of its organization`);
  }
  const searchText = await divisionlessSearchText(
    ctx,
    await organizationOf(ctx, program.organizationId),
    program,
  );
  if (program.status !== 'published' || program.searchText !== searchText) {
    await ctx.db.patch('programs', program._id, { status: 'published', searchText });
  }
  await refreshCamp(ctx, camp._id, 0);
}

export async function backfillCampFields(ctx: MutationCtx, camp: Doc<'camps'>): Promise<boolean> {
  if (camp.status !== undefined && camp.sport !== undefined) return false;
  await refreshCamp(ctx, camp._id, 0);
  return true;
}

export async function backfillAllCampFields(ctx: MutationCtx): Promise<number> {
  let backfilled = 0;
  for (const camp of await ctx.db.query('camps').take(BACKFILL_SCAN_LIMIT)) {
    if (await backfillCampFields(ctx, camp)) backfilled++;
  }
  return backfilled;
}

export async function publishTournament(
  ctx: MutationCtx,
  tournament: Doc<'tournaments'>,
): Promise<void> {
  const program = await ctx.db.get('programs', tournament.programId);
  if (program?.organizationId !== tournament.organizationId) {
    throw new Error(`Tournament ${tournament._id} has no program of its organization`);
  }
  if (program.status === 'published') return;
  await ctx.db.patch('programs', program._id, {
    status: 'published',
    searchText: await programSearchText(
      ctx,
      await organizationOf(ctx, program.organizationId),
      program,
    ),
  });
  await ctx.db.patch('tournaments', tournament._id, { status: 'published' });
}

// The caller has checked access and the input.
export async function updateTournamentDetails(
  ctx: MutationCtx,
  tournament: Doc<'tournaments'>,
  change: TournamentEditable,
): Promise<{ earlier: TournamentEditable; written: TournamentEditable }> {
  const earlier = editableOf(tournament);
  // A patch with an undefined field removes it, which the required fields cannot lose; the optional grand final is removed when the caller sends none, as an Undo does for a tournament that held none.
  const written = {
    ...change,
    structure: change.structure ?? earlier.structure,
    bracketType: change.bracketType ?? earlier.bracketType,
    grandFinal: change.grandFinal,
  };
  await ctx.db.patch('tournaments', tournament._id, written);
  const program = await ctx.db.get('programs', tournament.programId);
  if (program?.organizationId !== tournament.organizationId) {
    throw new Error(`Tournament ${tournament._id} has no program of its organization`);
  }
  await syncProgramEnd(ctx, program, written.endDate);
  return { earlier, written };
}

export const MAX_DRAFT_SEASONS_UPDATED = 200;

export const leagueEarlierValidator = v.object({
  name: v.string(),
  gender: genderValidator,
  playersPerSide: v.number(),
  level: standardLevelValidator,
  customLevelId: v.optional(v.id('customLevels')),
  ageGroup: ageGroupValidator,
  minimumRosterSize: v.optional(v.number()),
});

export const draftSeasonEarlierValidator = v.object({
  seasonId: v.id('seasons'),
  playersPerSide: v.number(),
  minimumRosterSize: v.number(),
});

export const leagueWrittenValidator = v.object({
  name: v.string(),
  gender: genderValidator,
  playersPerSide: v.number(),
  level: standardLevelValidator,
  customLevelId: v.optional(v.id('customLevels')),
  ageGroup: ageGroupValidator,
  minimumRosterSize: v.optional(v.number()),
});

export const leagueUpdateEarlierValidator = v.object({
  league: leagueEarlierValidator,
  draftSeasons: v.array(draftSeasonEarlierValidator),
  written: leagueWrittenValidator,
});

export type LeagueEarlier = Infer<typeof leagueEarlierValidator>;
export type DraftSeasonEarlier = Infer<typeof draftSeasonEarlierValidator>;
export type LeagueWritten = Infer<typeof leagueWrittenValidator>;
export type LeagueUpdateEarlier = Infer<typeof leagueUpdateEarlierValidator>;

export function leagueHolds(league: Doc<'leagues'>, written: LeagueWritten): boolean {
  return (
    league.name === written.name &&
    league.gender === written.gender &&
    league.playersPerSide === written.playersPerSide &&
    league.level === written.level &&
    league.customLevelId === written.customLevelId &&
    league.ageGroup === written.ageGroup &&
    league.minimumRosterSize === written.minimumRosterSize
  );
}

function effectiveMinimum(division: {
  playersPerSide?: number | undefined;
  minimumRosterSize?: number | undefined;
}): number | undefined {
  return division.minimumRosterSize ?? division.playersPerSide;
}

// The caller has checked access and the input. Draft seasons follow the league only when its
// players per side or its effective minimum changes, so a rename leaves a season's own minimum.
export async function updateLeague(
  ctx: MutationCtx,
  league: Doc<'leagues'>,
  change: { name: string; division: LeagueDivision },
): Promise<LeagueUpdateEarlier> {
  assertDivision(league.sport, change.division);
  const earlier: LeagueEarlier = {
    name: league.name,
    gender: league.gender,
    playersPerSide: league.playersPerSide,
    level: league.level,
    ageGroup: league.ageGroup,
    ...(league.customLevelId !== undefined && { customLevelId: league.customLevelId }),
    ...(league.minimumRosterSize !== undefined && { minimumRosterSize: league.minimumRosterSize }),
  };
  const seasonsFollow =
    league.playersPerSide !== change.division.playersPerSide ||
    effectiveMinimum(league) !== effectiveMinimum(change.division);
  const draftSeasons: DraftSeasonEarlier[] = [];
  if (seasonsFollow) {
    const drafts = await ctx.db
      .query('seasons')
      .withIndex('by_leagueId_and_status_and_startDate', (q) =>
        q.eq('leagueId', league._id).eq('status', 'draft'),
      )
      .take(MAX_DRAFT_SEASONS_UPDATED + 1);
    if (drafts.length > MAX_DRAFT_SEASONS_UPDATED) {
      throw new ConvexError({
        field: 'format',
        code: 'draftSeasonsTooMany',
        message: LEAGUE_MESSAGES.draftSeasonsTooMany,
      } satisfies LeagueInputError);
    }
    const playersPerSide = change.division.playersPerSide;
    const minimumRosterSize = effectiveMinimum(change.division)!;
    for (const season of drafts) assertMaxRosterSizeHolds(season, minimumRosterSize);
    for (const season of drafts) {
      if (
        season.playersPerSide === playersPerSide &&
        season.minimumRosterSize === minimumRosterSize
      ) {
        continue;
      }
      draftSeasons.push({
        seasonId: season._id,
        playersPerSide: season.playersPerSide,
        minimumRosterSize: season.minimumRosterSize,
      });
      await ctx.db.patch('seasons', season._id, { playersPerSide, minimumRosterSize });
    }
  }
  await ctx.db.patch('leagues', league._id, {
    name: change.name,
    sortName: sortName(change.name),
    searchText: await programSearchText(ctx, await organizationOf(ctx, league.organizationId), {
      ...league,
      name: change.name,
      ...change.division,
      customLevelId: change.division.customLevelId,
    }),
    ...leagueDivisionPatch(change.division),
  });
  await syncProgramOfLeague(ctx, league._id);
  const { customLevelId, minimumRosterSize } = change.division;
  const written: LeagueWritten = {
    name: change.name,
    gender: change.division.gender,
    playersPerSide: change.division.playersPerSide,
    level: change.division.level,
    ...(customLevelId !== undefined && { customLevelId }),
    ageGroup: change.division.ageGroup,
    ...(minimumRosterSize !== undefined && { minimumRosterSize }),
  };
  return { league: earlier, draftSeasons, written };
}

function assertMaxRosterSizeHolds(season: Doc<'seasons'>, minimumRosterSize: number): void {
  if (season.maxRosterSize === undefined || season.maxRosterSize >= minimumRosterSize) return;
  throw new ConvexError({
    field: 'format',
    code: 'draftSeasonMaxRosterSizeLow',
    message: LEAGUE_MESSAGES.draftSeasonMaxRosterSizeLow(
      season.name,
      season.maxRosterSize,
      minimumRosterSize,
    ),
  } satisfies LeagueInputError);
}

function isDraftOf(
  season: Doc<'seasons'> | null,
  league: Doc<'leagues'>,
): season is Doc<'seasons'> {
  return season?.leagueId === league._id && season.status === 'draft';
}

export async function restoreLeague(
  ctx: MutationCtx,
  league: Doc<'leagues'>,
  earlier: LeagueUpdateEarlier,
): Promise<void> {
  const { league: values } = earlier;
  const drafts: DraftSeasonEarlier[] = [];
  for (const draft of earlier.draftSeasons) {
    const season = await ctx.db.get('seasons', draft.seasonId);
    if (!isDraftOf(season, league)) continue;
    assertMaxRosterSizeHolds(season, draft.minimumRosterSize);
    drafts.push(draft);
  }
  await ctx.db.patch('leagues', league._id, {
    name: values.name,
    sortName: sortName(values.name),
    searchText: await programSearchText(ctx, await organizationOf(ctx, league.organizationId), {
      ...league,
      name: values.name,
      gender: values.gender,
      playersPerSide: values.playersPerSide,
      level: values.level,
      customLevelId: values.customLevelId,
      ageGroup: values.ageGroup,
    }),
    gender: values.gender,
    playersPerSide: values.playersPerSide,
    level: values.level,
    customLevelId: values.customLevelId,
    ageGroup: values.ageGroup,
    minimumRosterSize: values.minimumRosterSize,
  });
  await syncProgramOfLeague(ctx, league._id);
  for (const { seasonId, playersPerSide, minimumRosterSize } of drafts) {
    await ctx.db.patch('seasons', seasonId, { playersPerSide, minimumRosterSize });
  }
}

export async function publishLeague(ctx: MutationCtx, league: Doc<'leagues'>): Promise<void> {
  if (league.status === 'published') return;
  await ctx.db.patch('leagues', league._id, {
    status: 'published',
    searchText: await programSearchText(
      ctx,
      await organizationOf(ctx, league.organizationId),
      league,
    ),
  });
  await syncProgramOfLeague(ctx, league._id);
  await markHasPublishedLeague(ctx, league.organizationId);
  if (league.status === 'draft') await changeDraftLeagueCount(ctx, league.organizationId, -1);
  const wasPublicAndCounted = league.status === undefined;
  if (wasPublicAndCounted) return;
  await increment(ctx, league.organizationId, 'leagueCount');
  await countLeagueInSport(ctx, league.organizationId, league.sport, league.locationIds);
}

export interface NewSeason {
  name: string;
  slug: string;
  startDate: string;
  endDate: string;
  registrationDeadline: string;
  playersPerSide: number;
  minimumRosterSize: number;
  maxTeams?: number;
  maxRosterSize?: number;
}

// Values are validated in `seasons.create`, not here, so a seed can hold a deadline on or after the
// start date.
export async function insertSeason(
  ctx: MutationCtx,
  league: Doc<'leagues'>,
  season: NewSeason,
  status: SeasonStatus = 'draft',
): Promise<Id<'seasons'>> {
  const seasonId = await ctx.db.insert('seasons', {
    organizationId: league.organizationId,
    leagueId: league._id,
    name: season.name,
    slug: season.slug,
    startDate: season.startDate,
    endDate: season.endDate,
    registrationDeadline: season.registrationDeadline,
    playersPerSide: season.playersPerSide,
    minimumRosterSize: season.minimumRosterSize,
    status,
    sport: league.sport,
    teamCount: 0,
    waitlistCount: 0,
    ...(season.maxTeams !== undefined && { maxTeams: season.maxTeams }),
    ...(season.maxRosterSize !== undefined && { maxRosterSize: season.maxRosterSize }),
  });
  if (status === 'published') await countPublishedSeason(ctx, league._id);
  return seasonId;
}

/** Throws when the league is gone, which no app writer causes, so the run stops at the row. */
export async function backfillSeasonSport(
  ctx: MutationCtx,
  season: Doc<'seasons'>,
): Promise<boolean> {
  if (season.sport !== undefined) return false;
  const league = await ctx.db.get('leagues', season.leagueId);
  if (!league) throw new Error(`Season ${season.slug} (${season._id}) has no league`);
  await ctx.db.patch('seasons', season._id, { sport: league.sport });
  return true;
}

export async function backfillAllSeasonSports(ctx: MutationCtx): Promise<number> {
  let backfilled = 0;
  for (const season of await ctx.db.query('seasons').take(BACKFILL_SCAN_LIMIT)) {
    if (await backfillSeasonSport(ctx, season)) backfilled++;
  }
  return backfilled;
}

export async function publishSeason(ctx: MutationCtx, season: Doc<'seasons'>): Promise<void> {
  if (season.status === 'published') return;
  await ctx.db.patch('seasons', season._id, { status: 'published' });
  await countPublishedSeason(ctx, season.leagueId);
}

// Read fresh so a stale `Doc` cannot lose a count. An unset counter is recounted, which already
// includes this season.
async function countPublishedSeason(ctx: MutationCtx, leagueId: Id<'leagues'>): Promise<void> {
  const league = await ctx.db.get('leagues', leagueId);
  if (!league) throw new Error('No league has this id');
  const count =
    league.publishedSeasonCount === undefined
      ? await recountPublishedSeasons(ctx, leagueId)
      : league.publishedSeasonCount + 1;
  await ctx.db.patch('leagues', leagueId, { publishedSeasonCount: count });
}

export async function seasonSlugTaken(
  ctx: Pick<QueryCtx, 'db'>,
  leagueId: Id<'leagues'>,
  slug: string,
): Promise<boolean> {
  const existing = await ctx.db
    .query('seasons')
    .withIndex('by_leagueId_and_slug', (q) => q.eq('leagueId', leagueId).eq('slug', slug))
    .first();
  return existing !== null;
}

async function insertLeagueRow(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  league: NewLeague,
  status: LeagueStatus,
): Promise<Id<'leagues'>> {
  assertDivision(league.sport, league.division);
  const searchText = await programSearchText(ctx, await organizationOf(ctx, organizationId), {
    organizationId,
    name: league.name,
    sport: league.sport,
    locationIds: league.locationIds,
    ...league.division,
  });
  const row = {
    name: league.name,
    sport: league.sport,
    locationIds: league.locationIds,
    status,
    ...divisionFields(league.division),
  };
  const programId = await ctx.db.insert('programs', {
    ...programFieldsOfLeague(row),
    organizationId,
    type: 'league',
    slug: league.slug,
    searchText,
  });
  const leagueId = await ctx.db.insert('leagues', {
    ...row,
    organizationId,
    slug: league.slug,
    sortName: sortName(league.name),
    searchText,
    publishedSeasonCount: 0,
    programId,
  });
  await ctx.db.patch('programs', programId, { leagueId });
  if (status === 'draft') await changeDraftLeagueCount(ctx, organizationId, 1);
  if (status === 'published') {
    await markHasPublishedLeague(ctx, organizationId);
    await increment(ctx, organizationId, 'leagueCount');
    await countLeagueInSport(ctx, organizationId, league.sport, league.locationIds);
  }
  return leagueId;
}

function assertDivision(sport: Sport, division: LeagueDivision): void {
  const { playersPerSide, level, minimumRosterSize } = division;
  if (!isPlayersPerSideOfSport(sport, playersPerSide)) {
    throw new Error(`${playersPerSide} players per side is not a format of ${sport}`);
  }
  if (!isLevelOfSport(sport, level)) {
    throw new Error(`Level ${level} is not a level of ${sport}`);
  }
  if (
    minimumRosterSize !== undefined &&
    !(
      Number.isInteger(minimumRosterSize) &&
      minimumRosterSize >= playersPerSide &&
      minimumRosterSize <= ROSTER_SIZE_INPUT_MAX
    )
  ) {
    throw new Error(
      `Minimum roster size ${minimumRosterSize} must be a whole number from ${playersPerSide} to ${ROSTER_SIZE_INPUT_MAX}`,
    );
  }
}

// Every division field is set, so one the change leaves out is cleared.
function leagueDivisionPatch(division: LeagueDivision) {
  const { customLevelId, minimumRosterSize, ...required } = division;
  return { ...required, customLevelId, minimumRosterSize };
}

function divisionFields(division: LeagueDivision) {
  const { customLevelId, minimumRosterSize, ...required } = division;
  return {
    ...required,
    ...(customLevelId !== undefined && { customLevelId }),
    ...(minimumRosterSize !== undefined && { minimumRosterSize }),
  };
}

export async function programSlugTaken(
  ctx: Pick<QueryCtx, 'db'>,
  organizationId: Id<'organizations'>,
  slug: string,
): Promise<boolean> {
  const existing = await ctx.db
    .query('programs')
    .withIndex('by_organizationId_and_slug', (q) =>
      q.eq('organizationId', organizationId).eq('slug', slug),
    )
    .first();
  return existing !== null;
}

export async function leagueSlugTaken(
  ctx: Pick<QueryCtx, 'db'>,
  organizationId: Id<'organizations'>,
  slug: string,
): Promise<boolean> {
  const existing = await ctx.db
    .query('leagues')
    .withIndex('by_organizationId_and_slug', (q) =>
      q.eq('organizationId', organizationId).eq('slug', slug),
    )
    .first();
  return existing !== null || (await programSlugTaken(ctx, organizationId, slug));
}

// Every writer of a league's name, status, locations, or division calls `syncProgramOfLeague` after the league patch, so a new writer must too.
function programFieldsOfLeague(
  league: Pick<
    Doc<'leagues'>,
    | 'name'
    | 'sport'
    | 'status'
    | 'locationIds'
    | 'gender'
    | 'playersPerSide'
    | 'level'
    | 'customLevelId'
    | 'ageGroup'
  >,
) {
  return {
    name: league.name,
    sortName: sortName(league.name),
    sport: league.sport,
    // A league stored before drafts existed was published.
    status: league.status ?? 'published',
    locationIds: league.locationIds,
    gender: league.gender,
    playersPerSide: league.playersPerSide,
    level: league.level,
    customLevelId: league.customLevelId,
    ageGroup: league.ageGroup,
    current: true,
  };
}

async function syncProgramOfLeague(ctx: MutationCtx, leagueId: Id<'leagues'>): Promise<void> {
  const league = await ctx.db.get('leagues', leagueId);
  if (!league) throw new Error('No league has this id');
  await ctx.db.patch('programs', league.programId, {
    ...programFieldsOfLeague(league),
    searchText: await programSearchText(
      ctx,
      await organizationOf(ctx, league.organizationId),
      league,
    ),
  });
}

// A sport counted here for an organization with unset sport counters would be counted twice by the
// backfill, which recounts counters and rows together; such an organization is left alone.
async function countLeagueInSport(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  sport: Sport,
  locationIds: Id<'locations'>[],
): Promise<void> {
  const organization = await ctx.db.get('organizations', organizationId);
  if (!organization) throw new Error('No organization has this id');
  const { sportLeagueCounts, sportLocationCounts } = organization;
  if (sportLeagueCounts === undefined || sportLocationCounts === undefined) return;
  let newLocations = 0;
  for (const locationId of new Set(locationIds)) {
    const row = await ctx.db
      .query('sportLocations')
      .withIndex('by_organizationId_and_sport_and_locationId', (q) =>
        q.eq('organizationId', organizationId).eq('sport', sport).eq('locationId', locationId),
      )
      .unique();
    if (row) {
      await ctx.db.patch('sportLocations', row._id, { leagueCount: row.leagueCount + 1 });
    } else {
      await ctx.db.insert('sportLocations', { organizationId, sport, locationId, leagueCount: 1 });
      newLocations++;
    }
  }
  await ctx.db.patch('organizations', organizationId, {
    sportLeagueCounts: { ...sportLeagueCounts, [sport]: (sportLeagueCounts[sport] ?? 0) + 1 },
    sportLocationCounts:
      newLocations === 0
        ? sportLocationCounts
        : { ...sportLocationCounts, [sport]: (sportLocationCounts[sport] ?? 0) + newLocations },
  });
}

export async function nextFreeSlug(
  ctx: Pick<QueryCtx, 'db'>,
  organizationId: Id<'organizations'>,
  base: string,
): Promise<string> {
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '' : `-${n}`;
    const slug = `${base.slice(0, MAX_SLUG_LENGTH - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (!isChoosableSlug(slug)) continue;
    if (!(await leagueSlugTaken(ctx, organizationId, slug))) return slug;
  }
}

export async function recountPublishedSeasons(
  ctx: MutationCtx,
  leagueId: Id<'leagues'>,
): Promise<number> {
  const published = await ctx.db
    .query('seasons')
    .withIndex('by_leagueId_and_status_and_startDate', (q) =>
      q.eq('leagueId', leagueId).eq('status', 'published'),
    )
    .take(BACKFILL_SCAN_LIMIT);
  return published.length;
}

export const BACKFILL_SCAN_LIMIT = 1000;

/** Throws at the scan limit, because a recount that stops there would be short. */
export async function backfillOrganizationTenantFields(
  ctx: MutationCtx,
  organization: Doc<'organizations'>,
): Promise<boolean> {
  const countersSet =
    organization.leagueCount !== undefined &&
    organization.locationCount !== undefined &&
    organization.sportLeagueCounts !== undefined &&
    organization.sportLocationCounts !== undefined;
  const organizationId = organization._id;
  if (countersSet) return false;
  const locations = await ctx.db
    .query('locations')
    .withIndex('by_organizationId_and_name', (q) => q.eq('organizationId', organizationId))
    .take(BACKFILL_SCAN_LIMIT);
  const leagues = await ctx.db
    .query('leagues')
    .withIndex('by_organizationId_and_name', (q) => q.eq('organizationId', organizationId))
    .take(BACKFILL_SCAN_LIMIT);
  if (locations.length >= BACKFILL_SCAN_LIMIT || leagues.length >= BACKFILL_SCAN_LIMIT) {
    throw new Error(
      `Organization ${JSON.stringify(organization.slug)} has ${BACKFILL_SCAN_LIMIT} or more locations or leagues, so its counters cannot be recounted in one change`,
    );
  }
  // Recount from no rows, so a row left by an earlier partial run is not counted twice.
  const existingRows = await ctx.db
    .query('sportLocations')
    .withIndex('by_organizationId_and_sport_and_locationId', (q) =>
      q.eq('organizationId', organizationId),
    )
    .take(BACKFILL_SCAN_LIMIT);
  if (existingRows.length >= BACKFILL_SCAN_LIMIT) {
    throw new Error(
      `Organization ${JSON.stringify(organization.slug)} has ${BACKFILL_SCAN_LIMIT} or more sport location rows, so its counters cannot be recounted in one change`,
    );
  }
  for (const row of existingRows) await ctx.db.delete('sportLocations', row._id);
  const sportLeagueCounts: SportCounts = {};
  const sportLocationCounts: SportCounts = {};
  const leaguesPerLocation = new Map<string, number>();
  for (const league of leagues) {
    if (league.status !== 'published') continue;
    sportLeagueCounts[league.sport] = (sportLeagueCounts[league.sport] ?? 0) + 1;
    for (const locationId of new Set(league.locationIds)) {
      const key = `${league.sport}/${locationId}`;
      leaguesPerLocation.set(key, (leaguesPerLocation.get(key) ?? 0) + 1);
    }
  }
  for (const [key, leagueCount] of leaguesPerLocation) {
    const [sport, locationId] = key.split('/') as [Sport, Id<'locations'>];
    await ctx.db.insert('sportLocations', { organizationId, sport, locationId, leagueCount });
    sportLocationCounts[sport] = (sportLocationCounts[sport] ?? 0) + 1;
  }
  await ctx.db.patch('organizations', organizationId, {
    leagueCount: leagues.filter((league) => league.status === 'published').length,
    locationCount: locations.length,
    sportLeagueCounts,
    sportLocationCounts,
  });
  return true;
}

export const backfilledValidator = v.object({
  organizations: v.number(),
  locations: v.number(),
  leagues: v.number(),
});

export async function backfillTenantFields(
  ctx: MutationCtx,
): Promise<Infer<typeof backfilledValidator>> {
  const backfilled = { organizations: 0, locations: 0, leagues: 0 };
  for (const location of await ctx.db.query('locations').take(BACKFILL_SCAN_LIMIT)) {
    if (location.sortName !== undefined) continue;
    await ctx.db.patch('locations', location._id, { sortName: sortName(location.name) });
    backfilled.locations++;
  }
  // Runs before the organization pass, whose recount reads each league's status.
  for (const league of await ctx.db.query('leagues').take(BACKFILL_SCAN_LIMIT)) {
    if (
      league.sortName !== undefined &&
      league.status !== undefined &&
      league.publishedSeasonCount !== undefined
    ) {
      continue;
    }
    await ctx.db.patch('leagues', league._id, {
      sortName: league.sortName ?? sortName(league.name),
      status: league.status ?? 'published',
      publishedSeasonCount:
        league.publishedSeasonCount ?? (await recountPublishedSeasons(ctx, league._id)),
    });
    backfilled.leagues++;
  }
  for (const organization of await ctx.db.query('organizations').take(BACKFILL_SCAN_LIMIT)) {
    if (await backfillOrganizationTenantFields(ctx, organization)) backfilled.organizations++;
  }
  return backfilled;
}
