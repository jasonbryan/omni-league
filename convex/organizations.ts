import { ConvexError, v } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server';
import { attentionValidator, getAttention as readAttention } from './lib/adminAttention';
import { overdueBillsField, overdueBillsValidator } from './lib/billingRestrictions';
import { assignablePrograms, assignableSeasons, programsOfType } from './lib/assignedPrograms';
import {
  hasOrgAdminRole,
  requireOrgAdmin,
  requireOrgAdminOrForbidden,
  requireUser,
} from './lib/access';
import { leagueDivisionLabel } from './lib/leagueDivision';
import { leagueRowSeasons } from './lib/publicLeague';
import {
  detectLogoType,
  isLogoMimeType,
  LOGO_HEAD_BYTES,
  LOGO_MAX_BYTES,
  LOGO_MIME_TYPES,
  LOGO_UPLOAD_MAX_AGE_MS,
  logoError,
  type LogoInputError,
  type LogoMimeType,
} from './lib/logoFile';
import { logoUrlField } from './lib/organizationLogo';
import { insertOwnerMembership } from './lib/memberships';
import { isOrganizationWide, mayInOrganization } from './lib/permissions';
import { coachedProgramsOf } from './lib/programCoaches';
import { assertMayCreateOrganization } from './lib/organizationLimits';
import {
  checkCityState,
  checkOrganizationName,
  checkOrganizationSlug,
  ORGANIZATION_MESSAGES,
  type OrganizationInputError,
} from './lib/organizationInput';
import {
  pageOf,
  pageRows,
  PUBLIC_LIST_MAX_PAGE,
  PUBLIC_LIST_MAX_ROWS,
  PUBLIC_LIST_PAGE_SIZE,
} from './lib/publicList';
import {
  getPublicPageReturns,
  publicLeagueFacetsValidator,
  publicLeaguesValidator,
  publicLocationsValidator,
  type PublicLeagueFacets,
  type PublicLeagues,
  type PublicLocations,
} from './lib/publicPage';
import {
  divisionFilterArgs,
  hasDivisionFilters,
  matchesDivisionFilters,
  scopedFilters,
} from './lib/leagueFilters';
import { roleValidator } from './lib/roles';
import { isChoosableSlug } from './lib/slugs';
import { findOrganizationBySlug } from './lib/seasonLookup';
import { SPORT_NAMES, sportName, sportSegment, sportValidator, type Sport } from './lib/sports';
import {
  insertOrganization,
  organizationSlugTaken,
  sortName,
  updateOrganizationCityState,
} from './lib/tenantWrites';
import { getCurrentUser } from './lib/users';

export { PUBLIC_LIST_MAX_PAGE, PUBLIC_LIST_PAGE_SIZE };

const listArgs = { slug: v.string(), page: v.number() };

const EMPTY_LIST = { rows: [], page: 1, pageCount: 0, total: 0 };

async function sportNamesAt(
  ctx: QueryCtx,
  organizationId: Id<'organizations'>,
  locationId: Id<'locations'>,
): Promise<string[]> {
  const names: string[] = [];
  for (const sport of Object.keys(SPORT_NAMES) as Sport[]) {
    const row = await ctx.db
      .query('sportLocations')
      .withIndex('by_organizationId_and_sport_and_locationId', (q) =>
        q.eq('organizationId', organizationId).eq('sport', sport).eq('locationId', locationId),
      )
      .unique();
    if (row && row.leagueCount > 0) names.push(sportName(sport));
  }
  return names;
}

// eslint-disable-next-line @convex-dev/require-access-control -- deliberately public: an anonymous public page that reads no identity and returns only published fields.
export const getPublicPage = query({
  args: { slug: v.string() },
  returns: getPublicPageReturns,
  handler: async (ctx, { slug }) => {
    const organization = await findOrganizationBySlug(ctx, slug);
    if (!organization) return null;
    const sports = [];
    for (const key of Object.keys(SPORT_NAMES) as Sport[]) {
      const leagueCount = organization.sportLeagueCounts[key] ?? 0;
      if (leagueCount < 1) continue;
      sports.push({
        key,
        segment: sportSegment(key),
        name: sportName(key),
        leagueCount,
        locationCount: organization.sportLocationCounts[key] ?? 0,
      });
    }
    return {
      name: organization.name,
      slug: organization.slug,
      ...(organization.cityState !== undefined && { cityState: organization.cityState }),
      ...(await logoUrlField(ctx, organization)),
      leagueCount: organization.leagueCount,
      locationCount: organization.locationCount,
      sportCount: sports.length,
      sports,
    };
  },
});

async function locationsThroughPage(
  ctx: QueryCtx,
  organization: Doc<'organizations'>,
  requestedPage: number,
): Promise<{ read: Doc<'locations'>[]; total: number }> {
  const total = organization.locationCount;
  const { page } = pageOf(total, requestedPage);
  const read = await ctx.db
    .query('locations')
    .withIndex('by_organizationId_and_sortName', (q) => q.eq('organizationId', organization._id))
    .take(page * PUBLIC_LIST_PAGE_SIZE);
  return { read, total };
}

/** The index orders them by id, so they are read together (at most the most rows a list can reach) and sorted here. */
async function sportLocations(
  ctx: QueryCtx,
  organization: Doc<'organizations'>,
  sport: Sport,
): Promise<{ read: Doc<'locations'>[]; total: number }> {
  const links = await ctx.db
    .query('sportLocations')
    .withIndex('by_organizationId_and_sport_and_locationId', (q) =>
      q.eq('organizationId', organization._id).eq('sport', sport),
    )
    .take(PUBLIC_LIST_MAX_ROWS);
  const read: Doc<'locations'>[] = [];
  for (const link of links) {
    if (link.leagueCount < 1) continue;
    const location = await ctx.db.get('locations', link.locationId);
    if (location?.organizationId === organization._id) read.push(location);
  }
  const key = (location: Doc<'locations'>) => location.sortName;
  read.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return { read, total: read.length };
}

// eslint-disable-next-line @convex-dev/require-access-control -- deliberately public: an anonymous public page that reads no identity and returns only published fields.
export const listPublicLocations = query({
  args: { ...listArgs, sport: v.optional(sportValidator) },
  returns: publicLocationsValidator,
  handler: async (ctx, args): Promise<PublicLocations> => {
    const organization = await findOrganizationBySlug(ctx, args.slug);
    if (!organization) return EMPTY_LIST;
    const { sport } = args;
    const { read, total } =
      sport === undefined
        ? await locationsThroughPage(ctx, organization, args.page)
        : await sportLocations(ctx, organization, sport);
    const { page, pageCount } = pageOf(total, args.page);
    const rows = [];
    for (const location of pageRows(read.slice(0, page * PUBLIC_LIST_PAGE_SIZE), page)) {
      rows.push({
        name: location.name,
        address: location.address,
        sportNames: await sportNamesAt(ctx, organization._id, location._id),
      });
    }
    return { rows, page, pageCount, total };
  },
});

function publishedLeagues(
  ctx: QueryCtx,
  organizationId: Id<'organizations'>,
  sport: Sport | undefined,
) {
  return sport === undefined
    ? ctx.db
        .query('leagues')
        .withIndex('by_organizationId_and_status_and_sortName', (q) =>
          q.eq('organizationId', organizationId).eq('status', 'published'),
        )
    : ctx.db
        .query('leagues')
        .withIndex('by_organizationId_and_sport_and_status_and_sortName', (q) =>
          q.eq('organizationId', organizationId).eq('sport', sport).eq('status', 'published'),
        );
}

async function publicLeagueRow(
  ctx: QueryCtx,
  organization: Doc<'organizations'>,
  league: Doc<'leagues'>,
): Promise<PublicLeagues['rows'][number]> {
  const locationNames: string[] = [];
  for (const id of league.locationIds) {
    const location = await ctx.db.get('locations', id);
    // Only this organization's locations: a league can never name another organization's.
    if (location?.organizationId === organization._id) locationNames.push(location.name);
  }
  const label = await leagueDivisionLabel(ctx, league);
  return {
    name: league.name,
    slug: league.slug,
    sportName: sportName(league.sport),
    locationNames,
    divisionLabel: label,
    seasons: await leagueRowSeasons(ctx, league),
  };
}

// eslint-disable-next-line @convex-dev/require-access-control -- deliberately public: an anonymous public page that reads no identity and returns only published fields.
export const listPublicLeagues = query({
  args: { ...listArgs, sport: v.optional(sportValidator), ...divisionFilterArgs },
  returns: publicLeaguesValidator,
  handler: async (ctx, args): Promise<PublicLeagues> => {
    const organization = await findOrganizationBySlug(ctx, args.slug);
    if (!organization) return EMPTY_LIST;
    const { sport } = args;
    const filters = scopedFilters(organization.sportLeagueCounts, sport, args);
    const leagues = publishedLeagues(ctx, organization._id, sport);
    const matched = hasDivisionFilters(filters)
      ? (await leagues.take(PUBLIC_LIST_MAX_ROWS)).filter((league) =>
          matchesDivisionFilters(league, filters),
        )
      : undefined;
    const total =
      matched?.length ??
      (sport === undefined
        ? organization.leagueCount
        : (organization.sportLeagueCounts[sport] ?? 0));
    const { page, pageCount } = pageOf(total, args.page);
    if (pageCount === 0) return EMPTY_LIST;
    const read = matched ?? (await leagues.take(page * PUBLIC_LIST_PAGE_SIZE));
    const rows = [];
    for (const league of pageRows(read.slice(0, page * PUBLIC_LIST_PAGE_SIZE), page)) {
      rows.push(await publicLeagueRow(ctx, organization, league));
    }
    return { rows, page, pageCount, total };
  },
});

// eslint-disable-next-line @convex-dev/require-access-control -- deliberately public: an anonymous public page that reads no identity and returns only the division values of published leagues, never their names.
export const listPublicLeagueFacets = query({
  args: { slug: v.string(), sport: v.optional(sportValidator) },
  returns: publicLeagueFacetsValidator,
  handler: async (ctx, { slug, sport }): Promise<PublicLeagueFacets> => {
    const organization = await findOrganizationBySlug(ctx, slug);
    if (!organization) return [];
    const leagues = await publishedLeagues(ctx, organization._id, sport).take(PUBLIC_LIST_MAX_ROWS);
    return leagues.map(({ gender, playersPerSide, level, ageGroup }) => ({
      gender,
      playersPerSide,
      level,
      ageGroup,
    }));
  },
});

export const getAdminContext = query({
  args: { slug: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      organizationId: v.id('organizations'),
      name: v.string(),
      slug: v.string(),
      /** The caller's own. */
      role: roleValidator,
      cityState: v.optional(v.string()),
      logoUrl: v.optional(v.string()),
      overdueBills: v.optional(overdueBillsValidator),
    }),
  ),
  handler: async (ctx, { slug }) => {
    const organization = await findOrganizationBySlug(ctx, slug);
    // Null for any caller: the public page already shows whether the organization exists.
    if (!organization) return null;
    const { membership } = await requireOrgAdminOrForbidden(
      ctx,
      organization._id,
      'manageOrganization',
    );
    const mayPay = mayInOrganization(membership.role, 'payPlatformBill');
    return {
      organizationId: organization._id,
      name: organization.name,
      slug: organization.slug,
      role: membership.role,
      ...(organization.cityState !== undefined && { cityState: organization.cityState }),
      ...(await logoUrlField(ctx, organization)),
      ...(await overdueBillsField(ctx, organization._id, mayPay)),
    };
  },
});

export const getAttention = query({
  args: { organizationId: v.id('organizations') },
  returns: attentionValidator,
  handler: async (ctx, { organizationId }) => {
    await requireOrgAdmin(ctx, organizationId, 'manageOrganization');
    return await readAttention(ctx, organizationId);
  },
});

export const viewerIsOrgAdmin = query({
  args: { slug: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { slug }) => {
    const organization = await findOrganizationBySlug(ctx, slug);
    if (!organization) return false;
    return await hasOrgAdminRole(ctx, organization._id, 'manageOrganization');
  },
});

export const LIST_MINE_LIMIT = 100;

export const LIST_MINE_LEAGUES_LIMIT = 100;

async function assignedLeagues(
  ctx: QueryCtx,
  membership: Doc<'memberships'>,
  budget: number,
): Promise<{ leagues: { name: string; slug: string }[]; reads: number }> {
  if (isOrganizationWide(membership.role)) return { leagues: [], reads: 0 };
  const ids = [...new Set(membership.leagueIds)].slice(0, budget);
  const leagues = [];
  for (const leagueId of ids) {
    const league = await ctx.db.get('leagues', leagueId);
    if (league?.organizationId !== membership.organizationId) continue;
    leagues.push({
      name: league.name,
      slug: league.slug,
      sortKey: league.sortName,
    });
  }
  leagues.sort((x, y) => (x.sortKey < y.sortKey ? -1 : x.sortKey > y.sortKey ? 1 : 0));
  return { leagues: leagues.map(({ name, slug }) => ({ name, slug })), reads: ids.length };
}

interface NamedSeason {
  name: string;
  slug: string;
  leagueName: string;
  leagueSlug: string;
}

/** Each season's league is read too. */
const READS_PER_SEASON = 2;

/** Newest first. */
async function assignedSeasons(
  ctx: QueryCtx,
  membership: Doc<'memberships'>,
  budget: number,
): Promise<{ seasons: NamedSeason[]; reads: number }> {
  if (isOrganizationWide(membership.role)) return { seasons: [], reads: 0 };
  const ids = (membership.seasonIds ?? []).slice(0, Math.floor(budget / READS_PER_SEASON));
  const assigned = await assignableSeasons(ctx, membership.organizationId, ids);
  assigned.sort((x, y) => y.season.startDate.localeCompare(x.season.startDate));
  return {
    seasons: assigned.map(({ season, league }) => ({
      name: season.name,
      slug: season.slug,
      leagueName: league.name,
      leagueSlug: league.slug,
    })),
    reads: ids.length * READS_PER_SEASON,
  };
}

interface NamedProgram {
  name: string;
  slug: string;
}

interface CoachableProgram extends NamedProgram {
  coached?: true;
}

const coachableProgramValidator = v.object({
  name: v.string(),
  slug: v.string(),
  /** The caller is one of its coaches, whether or not they manage it too. */
  coached: v.optional(v.literal(true)),
});

/** A coached program and the row that names its coach are both read. */
const READS_PER_COACHED_PROGRAM = 2;

/** The programs that a manager runs, and those that a coach sees. */
async function staffedPrograms(
  ctx: QueryCtx,
  membership: Doc<'memberships'>,
  budget: number,
): Promise<{
  tournaments: NamedProgram[];
  camps: CoachableProgram[];
  trainings: CoachableProgram[];
  reads: number;
}> {
  if (isOrganizationWide(membership.role)) {
    return { tournaments: [], camps: [], trainings: [], reads: 0 };
  }
  const ids = [...new Set(membership.programIds ?? [])].slice(0, budget);
  const assigned = await assignablePrograms(ctx, membership.organizationId, ids);
  const coached = await coachedProgramsOf(
    ctx,
    membership.userId,
    membership.organizationId,
    Math.floor((budget - ids.length) / READS_PER_COACHED_PROGRAM),
  );
  const coachedIds = new Set(coached.map(({ _id }) => _id));
  const programs = [...assigned.filter(({ _id }) => !coachedIds.has(_id)), ...coached];
  programs.sort((x, y) => (x.sortName < y.sortName ? -1 : x.sortName > y.sortName ? 1 : 0));
  const named = (type: Doc<'programs'>['type']): NamedProgram[] =>
    programsOfType(programs, type).map(({ name, slug }) => ({ name, slug }));
  const coachable = (type: Doc<'programs'>['type']): CoachableProgram[] =>
    programsOfType(programs, type).map(({ _id, name, slug }) => ({
      name,
      slug,
      ...(coachedIds.has(_id) && { coached: true }),
    }));
  return {
    tournaments: named('tournament'),
    camps: coachable('camp'),
    trainings: coachable('training'),
    reads: ids.length + coached.length * READS_PER_COACHED_PROGRAM,
  };
}

// eslint-disable-next-line @convex-dev/require-access-control -- the caller's own memberships only, found from ctx.auth (getCurrentUser); no argument names a user, and an anonymous caller gets [].
export const listMine = query({
  args: {},
  returns: v.array(
    v.object({
      name: v.string(),
      slug: v.string(),
      role: roleValidator,
      leagues: v.array(v.object({ name: v.string(), slug: v.string() })),
      seasons: v.optional(
        v.array(
          v.object({
            name: v.string(),
            slug: v.string(),
            leagueName: v.string(),
            leagueSlug: v.string(),
          }),
        ),
      ),
      tournaments: v.optional(v.array(v.object({ name: v.string(), slug: v.string() }))),
      camps: v.optional(v.array(coachableProgramValidator)),
      trainings: v.optional(v.array(coachableProgramValidator)),
    }),
  ),
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const memberships = await ctx.db
      .query('memberships')
      .withIndex('by_userId_and_organizationId', (q) => q.eq('userId', user._id))
      .take(LIST_MINE_LIMIT);
    const organizations = [];
    for (const membership of memberships) {
      const organization = await ctx.db.get('organizations', membership.organizationId);
      if (organization) organizations.push({ membership, organization });
    }
    // The order the rows come back in, so the league budget goes to the first rows.
    organizations.sort((x, y) => {
      const a = sortName(x.organization.name);
      const b = sortName(y.organization.name);
      return a < b ? -1 : a > b ? 1 : 0;
    });
    let budget = LIST_MINE_LEAGUES_LIMIT;
    const rows = [];
    for (const { membership, organization } of organizations) {
      const { leagues, reads } = await assignedLeagues(ctx, membership, budget);
      budget -= reads;
      const { seasons, reads: seasonReads } = await assignedSeasons(ctx, membership, budget);
      budget -= seasonReads;
      const {
        tournaments,
        camps,
        trainings,
        reads: programReads,
      } = await staffedPrograms(ctx, membership, budget);
      budget -= programReads;
      rows.push({
        name: organization.name,
        slug: organization.slug,
        role: membership.role,
        leagues,
        ...(seasons.length > 0 && { seasons }),
        ...(tournaments.length > 0 && { tournaments }),
        ...(camps.length > 0 && { camps }),
        ...(trainings.length > 0 && { trainings }),
      });
    }
    return rows;
  },
});

function refuse(error: OrganizationInputError | LogoInputError): never {
  // Spread: `ConvexError` data must be a plain object value, which an interface is not.
  throw new ConvexError({ ...error });
}

export const isSlugAvailable = query({
  args: { slug: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    await requireUser(ctx);
    return isChoosableSlug(args.slug) && !(await organizationSlugTaken(ctx, args.slug));
  },
});

export const create = mutation({
  args: { name: v.string(), slug: v.string(), cityState: v.optional(v.string()) },
  returns: v.object({ slug: v.string() }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    await assertMayCreateOrganization(ctx, user._id);
    const name = checkOrganizationName(args.name);
    if (!name.ok) refuse(name.error);
    const cityState = checkCityState(args.cityState ?? '');
    if (!cityState.ok) refuse(cityState.error);
    const slugError = checkOrganizationSlug(args.slug);
    if (slugError) refuse(slugError);
    if (await organizationSlugTaken(ctx, args.slug)) {
      refuse({
        field: 'slug',
        code: 'slugTaken',
        message: ORGANIZATION_MESSAGES.slugTaken(args.slug),
      });
    }
    const organizationId = await insertOrganization(ctx, {
      name: name.name,
      slug: args.slug,
      cityState: cityState.value ?? undefined,
      createdByUserId: user._id,
    });
    await insertOwnerMembership(ctx, user._id, organizationId);
    return { slug: args.slug };
  },
});

export const updateDetails = mutation({
  args: { organizationId: v.id('organizations'), cityState: v.union(v.string(), v.null()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireOrgAdmin(ctx, args.organizationId, 'manageOrganization');
    const cityState = checkCityState(args.cityState ?? '');
    if (!cityState.ok) refuse(cityState.error);
    await updateOrganizationCityState(ctx, args.organizationId, cityState.value);
    return null;
  },
});

export const generateLogoUploadUrl = mutation({
  args: { organizationId: v.id('organizations') },
  returns: v.string(),
  handler: async (ctx, args) => {
    await requireOrgAdmin(ctx, args.organizationId, 'manageOrganization');
    return await ctx.storage.generateUploadUrl();
  },
});

const logoRefusalValidator = v.object({
  field: v.literal('logo'),
  code: v.union(
    v.literal('logoType'),
    v.literal('logoSize'),
    v.literal('logoOld'),
    v.literal('logoInUse'),
    v.literal('logoMissing'),
  ),
  message: v.string(),
});

async function organizationHoldingFile(
  ctx: QueryCtx,
  storageId: Id<'_storage'>,
): Promise<Doc<'organizations'> | null> {
  return await ctx.db
    .query('organizations')
    .withIndex('by_logoStorageId', (q) => q.eq('logoStorageId', storageId))
    .first();
}

/** `storage.delete` throws for a file that is already gone, which must not block a replace or a Remove. */
async function deleteFileIfPresent(ctx: MutationCtx, storageId: Id<'_storage'>): Promise<void> {
  if (await ctx.db.system.get('_storage', storageId)) await ctx.storage.delete(storageId);
}

type LogoCheck =
  | { status: 'ok'; contentType: LogoMimeType }
  | { status: 'refused'; error: LogoInputError; deleteFile: boolean };

const logoCheckValidator = v.union(
  v.object({
    status: v.literal('ok'),
    contentType: v.union(...LOGO_MIME_TYPES.map((type) => v.literal(type))),
  }),
  v.object({ status: v.literal('refused'), error: logoRefusalValidator, deleteFile: v.boolean() }),
);

/**
 * Throws for anyone who is not an admin of the organization, before the file is read, so a refused caller deletes nothing.
 * A file some organization already holds is refused without `deleteFile`: it is not this caller's to delete.
 * The file's URL serves the stored Content-Type with no `nosniff` or CSP, so only an image type is allowed: an HTML one would run script.
 */
export const checkLogoUpload = internalQuery({
  args: { organizationId: v.id('organizations'), storageId: v.id('_storage') },
  returns: logoCheckValidator,
  handler: async (ctx, args): Promise<LogoCheck> => {
    await requireOrgAdmin(ctx, args.organizationId, 'manageOrganization');
    if (await organizationHoldingFile(ctx, args.storageId)) {
      return { status: 'refused', error: logoError('logoInUse'), deleteFile: false };
    }
    const file = await ctx.db.system.get('_storage', args.storageId);
    if (!file) return { status: 'refused', error: logoError('logoMissing'), deleteFile: false };
    if (Date.now() - file._creationTime > LOGO_UPLOAD_MAX_AGE_MS) {
      return { status: 'refused', error: logoError('logoOld'), deleteFile: true };
    }
    if (file.size > LOGO_MAX_BYTES) {
      return { status: 'refused', error: logoError('logoSize', file.size), deleteFile: true };
    }
    if (!isLogoMimeType(file.contentType)) {
      return { status: 'refused', error: logoError('logoType'), deleteFile: true };
    }
    return { status: 'ok', contentType: file.contentType };
  },
});

export const applyLogo = internalMutation({
  args: { organizationId: v.id('organizations'), storageId: v.id('_storage') },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireOrgAdmin(ctx, args.organizationId, 'manageOrganization');
    // Checked again here: another call may have taken or removed the file since the action's check.
    if (await organizationHoldingFile(ctx, args.storageId)) refuse(logoError('logoInUse'));
    if (!(await ctx.db.system.get('_storage', args.storageId))) refuse(logoError('logoMissing'));
    const organization = await ctx.db.get('organizations', args.organizationId);
    if (!organization) throw new Error('Not allowed');
    await ctx.db.patch('organizations', args.organizationId, { logoStorageId: args.storageId });
    if (organization.logoStorageId !== undefined) {
      await deleteFileIfPresent(ctx, organization.logoStorageId);
    }
    return null;
  },
});

async function logoTypeOfBytes(blob: Blob): Promise<LogoMimeType | null> {
  const head = new Uint8Array(await blob.slice(0, LOGO_HEAD_BYTES).arrayBuffer());
  return detectLogoType(head);
}

/** An action because it reads the file: the Content-Type stored with an upload is only what the uploader sent, so it must match the type the first bytes show. */
// eslint-disable-next-line @convex-dev/require-access-control -- an action has no database: checkLogoUpload authorizes the caller as an admin of the organization before the file is read or deleted, and applyLogo again inside the transaction that writes.
export const setLogo = action({
  args: { organizationId: v.id('organizations'), storageId: v.id('_storage') },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const check = await ctx.runQuery(internal.organizations.checkLogoUpload, args);
    if (check.status === 'refused') {
      if (check.deleteFile) await ctx.storage.delete(args.storageId);
      refuse(check.error);
    }
    const file = await ctx.storage.get(args.storageId);
    if (!file) refuse(logoError('logoMissing'));
    if ((await logoTypeOfBytes(file)) !== check.contentType) {
      await ctx.storage.delete(args.storageId);
      refuse(logoError('logoType'));
    }
    await ctx.runMutation(internal.organizations.applyLogo, args);
    return null;
  },
});

export const removeLogo = mutation({
  args: { organizationId: v.id('organizations') },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireOrgAdmin(ctx, args.organizationId, 'manageOrganization');
    const organization = await ctx.db.get('organizations', args.organizationId);
    if (organization?.logoStorageId === undefined) return null;
    await ctx.db.patch('organizations', args.organizationId, { logoStorageId: undefined });
    await deleteFileIfPresent(ctx, organization.logoStorageId);
    return null;
  },
});
