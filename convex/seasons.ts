import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { mutation, query } from './_generated/server';
import {
  requireLeagueOrganizer,
  requireSeasonOrganizer,
  requireSeasonOrganizerOrForbidden,
} from './lib/access';
import { requireNotArchived } from './lib/archived';
import { assertBillingNotPaused } from './lib/billingRestrictions';
import {
  checkMaxTeams,
  checkSeasonFields,
  seasonIsFull,
  firstSeasonError,
  SEASON_MESSAGES,
  type SeasonInputError,
} from './lib/seasonInput';
import { organizerTeamFees, teamPriceAdjustmentValidator } from './lib/organizerTeam';
import { publicTeamPrices } from './lib/publicPrices';
import type { TeamPrices } from './lib/teamPricing';
import {
  currentPriceLimits,
  pricesLocked,
  requireNewSeasonPrices,
  requirePublishableSeason,
  setSeasonPrices,
} from './lib/seasonPriceWrites';
import { pageOf, pageRows, PUBLIC_LIST_PAGE_SIZE } from './lib/publicList';
import { organizerLocations } from './lib/organizerLeague';
import { leagueLocationNames, leagueLocations } from './lib/publicLeague';
import { leagueUpcomingSeasons } from './lib/publicSeason';
import {
  getSeasonPublicPageReturns,
  publicOpenSeasonsValidator,
  publicSeasonsValidator,
  type PublicOpenSeasons,
  type PublicSeasonPage,
  type PublicSeasons,
} from './lib/publicPage';
import { leagueDivisionLabel } from './lib/leagueDivision';
import { divisionFilterArgs, matchesDivisionFilters, scopedFilters } from './lib/leagueFilters';
import {
  findLeagueBySlugs,
  findOrganizationBySlug,
  findSeasonBySlugs,
  seasonSlugsValidator,
} from './lib/seasonLookup';
import { leagueStatusValidator } from './lib/leagueStatus';
import { roleValidator } from './lib/roles';
import { seasonStatusValidator } from './lib/seasonStatus';
import { isChoosableSlug } from './lib/slugs';
import { formatLabel } from './lib/divisions';
import { setsPerGameOfSeason } from './lib/leagueResults';
import { setsPerGameLockedFor } from './lib/seasonSetsPerGame';
import {
  SETS_PER_GAME_MESSAGES,
  setsPerGameIsChosen,
  setsPerGameValidator,
  sportName,
  sportValidator,
} from './lib/sports';
import { shownChargeValidator } from './lib/shownCharge';
import { confirmationFields } from './lib/teamConfirmation';
import { insertSeason, publishSeason, seasonSlugTaken } from './lib/tenantWrites';
import { freeAgentStatusValidator } from './lib/freeAgent';
import {
  freeAgentInSeason,
  adultEntryInSeason,
  largestRoster,
  setSeasonMaxRosterSize,
  setSeasonMaxTeams,
  waitingEntryInSeason,
  waitlistPosition,
} from './lib/rosterWrites';
import { getCurrentUser } from './lib/users';
import { paymentsAvailabilityValidator } from './payments/availability';
import { freeAgentCharge, freeAgentPaymentDue, pricedFreeAgents } from './payments/freeAgent';
import { assertCanPublish } from './payments/publishReadiness';
import { teamPlacePayment } from './payments/teamPlace';

export const ORGANIZER_SEASONS_LIMIT = 200;

export const OPEN_SEASONS_READ_LIMIT = 50;

export const ORGANIZER_TEAMS_LIMIT = 200;

function refuse(error: SeasonInputError): never {
  // Spread: `ConvexError` data must be a plain object value, which an interface is not.
  throw new ConvexError({ ...error });
}

export const isSlugAvailable = query({
  args: { leagueId: v.id('leagues'), slug: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    await requireLeagueOrganizer(ctx, args.leagueId);
    return isChoosableSlug(args.slug) && !(await seasonSlugTaken(ctx, args.leagueId, args.slug));
  },
});

export const create = mutation({
  args: {
    leagueId: v.id('leagues'),
    name: v.string(),
    slug: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    registrationDeadline: v.string(),
    maxTeams: v.optional(v.number()),
    maxRosterSize: v.optional(v.number()),
    teamPriceCents: v.optional(v.number()),
    playerPriceCents: v.optional(v.number()),
  },
  returns: v.object({ seasonId: v.id('seasons') }),
  handler: async (ctx, args) => {
    const { league } = requireNotArchived(await requireLeagueOrganizer(ctx, args.leagueId));
    const minimumRosterSize = league.minimumRosterSize ?? league.playersPerSide;
    const refusal = firstSeasonError(checkSeasonFields({ ...args, minimumRosterSize }));
    if (refusal) refuse(refusal);
    requireNewSeasonPrices(args, minimumRosterSize);
    if (await seasonSlugTaken(ctx, league._id, args.slug)) {
      refuse({
        field: 'slug',
        code: 'slugTaken',
        message: SEASON_MESSAGES.slugTaken(args.slug),
      });
    }
    const seasonId = await insertSeason(ctx, league, {
      name: args.name.trim(),
      slug: args.slug,
      startDate: args.startDate,
      endDate: args.endDate,
      registrationDeadline: args.registrationDeadline,
      playersPerSide: league.playersPerSide,
      minimumRosterSize,
      ...(args.maxTeams !== undefined && { maxTeams: args.maxTeams }),
      ...(args.maxRosterSize !== undefined && { maxRosterSize: args.maxRosterSize }),
      ...(args.teamPriceCents !== undefined && { teamPriceCents: args.teamPriceCents }),
      ...(args.playerPriceCents !== undefined && { playerPriceCents: args.playerPriceCents }),
    });
    return { seasonId };
  },
});

const priceFields = {
  teamPriceCents: v.optional(v.number()),
  playerPriceCents: v.optional(v.number()),
};

const priceLimitsValidator = v.object({
  floorCents: v.number(),
  minimumTeamPriceCents: v.number(),
  minimumPlayerPriceCents: v.number(),
});

function pricesOf({ teamPriceCents, playerPriceCents }: Doc<'seasons'>): TeamPrices {
  return {
    ...(teamPriceCents !== undefined && { teamPriceCents }),
    ...(playerPriceCents !== undefined && { playerPriceCents }),
  };
}

/** What the create form needs before the season exists: the lowest prices, and the latest season's prices to start from. */
export const getPricing = query({
  args: { leagueId: v.id('leagues') },
  returns: v.union(
    v.object({ available: v.literal(false) }),
    v.object({ available: v.literal(true), limits: priceLimitsValidator, ...priceFields }),
  ),
  handler: async (ctx, { leagueId }) => {
    const { league } = await requireLeagueOrganizer(ctx, leagueId);
    const minimumRosterSize = league.minimumRosterSize ?? league.playersPerSide;
    const limits = currentPriceLimits({ minimumRosterSize });
    if (!limits) return { available: false as const };
    const latest = await ctx.db
      .query('seasons')
      .withIndex('by_leagueId_and_startDate', (q) => q.eq('leagueId', leagueId))
      .order('desc')
      .first();
    return { available: true as const, limits, ...(latest && pricesOf(latest)) };
  },
});

const everyPrice = { teamPriceCents: v.number(), playerPriceCents: v.number() };

export const setPrices = mutation({
  args: {
    seasonId: v.id('seasons'),
    ...everyPrice,
    // What the organizer last saw, so a save never replaces a price someone else has set unseen.
    expected: v.object(everyPrice),
  },
  returns: v.null(),
  handler: async (ctx, { seasonId, expected, ...prices }) => {
    const { season } = requireNotArchived(await requireSeasonOrganizer(ctx, seasonId));
    await setSeasonPrices(ctx, season, prices, expected);
    return null;
  },
});

export const setMaxTeams = mutation({
  args: { seasonId: v.id('seasons'), maxTeams: v.union(v.number(), v.null()) },
  returns: v.null(),
  handler: async (ctx, { seasonId, maxTeams }) => {
    requireNotArchived(await requireSeasonOrganizer(ctx, seasonId));
    const refusal = checkMaxTeams(maxTeams ?? undefined);
    if (refusal) refuse(refusal);
    await setSeasonMaxTeams(ctx, seasonId, maxTeams);
    return null;
  },
});

export const setMaxRosterSize = mutation({
  args: { seasonId: v.id('seasons'), maxRosterSize: v.union(v.number(), v.null()) },
  returns: v.null(),
  handler: async (ctx, { seasonId, maxRosterSize }) => {
    const { season } = requireNotArchived(await requireSeasonOrganizer(ctx, seasonId));
    await setSeasonMaxRosterSize(ctx, season, maxRosterSize);
    return null;
  },
});

function refuseSetsPerGame(code: keyof typeof SETS_PER_GAME_MESSAGES): never {
  throw new ConvexError({ code, message: SETS_PER_GAME_MESSAGES[code] });
}

export const setSetsPerGame = mutation({
  args: {
    seasonId: v.id('seasons'),
    setsPerGame: setsPerGameValidator,
    /** The value the page showed, so a choice another organizer made since is not overwritten unseen. */
    expected: setsPerGameValidator,
  },
  returns: v.object({ previous: setsPerGameValidator }),
  handler: async (ctx, { seasonId, setsPerGame, expected }) => {
    const { season, league } = requireNotArchived(await requireSeasonOrganizer(ctx, seasonId));
    if (!setsPerGameIsChosen(league.sport)) refuseSetsPerGame('setsPerGameNotChosen');
    if (await setsPerGameLockedFor(ctx, season)) refuseSetsPerGame('setsPerGameLocked');
    const previous = setsPerGameOfSeason(season);
    if (previous !== expected) refuseSetsPerGame('setsPerGameChanged');
    await ctx.db.patch('seasons', seasonId, { setsPerGame });
    return { previous };
  },
});

export const publish = mutation({
  args: { seasonId: v.id('seasons') },
  returns: v.null(),
  handler: async (ctx, { seasonId }) => {
    const { league, season } = requireNotArchived(await requireSeasonOrganizer(ctx, seasonId));
    if (season.status === 'published') return null;
    if (league.status !== 'published') throw new Error('Publish the league first');
    await assertBillingNotPaused(ctx, season.organizationId);
    await assertCanPublish(ctx, season.organizationId);
    await publishSeason(ctx, season, requirePublishableSeason(season));
    return null;
  },
});

export const listForOrganizer = query({
  args: { leagueId: v.id('leagues') },
  returns: v.array(
    v.object({
      seasonId: v.id('seasons'),
      name: v.string(),
      slug: v.string(),
      startDate: v.string(),
      endDate: v.string(),
      registrationDeadline: v.string(),
      formatName: v.string(),
      minimumRosterSize: v.number(),
      status: seasonStatusValidator,
    }),
  ),
  handler: async (ctx, { leagueId }) => {
    await requireLeagueOrganizer(ctx, leagueId);
    const seasons = await ctx.db
      .query('seasons')
      .withIndex('by_leagueId_and_startDate', (q) => q.eq('leagueId', leagueId))
      .order('desc')
      .take(ORGANIZER_SEASONS_LIMIT);
    return seasons.map((season) => ({
      seasonId: season._id,
      name: season.name,
      slug: season.slug,
      startDate: season.startDate,
      endDate: season.endDate,
      registrationDeadline: season.registrationDeadline,
      formatName: formatLabel(season.playersPerSide),
      minimumRosterSize: season.minimumRosterSize,
      status: season.status,
    }));
  },
});

const organizerTeamValidator = v.object({
  teamId: v.id('teams'),
  name: v.string(),
  captainName: v.string(),
  rosterCount: v.number(),
  pendingInviteCount: v.number(),
  ...confirmationFields,
  /** Absent with no team price. */
  teamPrice: v.optional(
    v.union(
      v.literal('due'),
      v.literal('processing'),
      v.literal('paid'),
      v.literal('paid_offline'),
    ),
  ),
  teamPriceAdjustment: teamPriceAdjustmentValidator,
});

export const getOrganizerView = query({
  args: seasonSlugsValidator.fields,
  returns: v.union(
    v.null(),
    v.object({
      seasonId: v.id('seasons'),
      name: v.string(),
      slug: v.string(),
      status: seasonStatusValidator,
      startDate: v.string(),
      endDate: v.string(),
      registrationDeadline: v.string(),
      formatName: v.string(),
      minimumRosterSize: v.number(),
      teams: v.array(organizerTeamValidator),
      teamCount: v.number(),
      maxTeams: v.optional(v.number()),
      maxRosterSize: v.optional(v.number()),
      largestRoster: v.optional(v.object({ name: v.string(), rosterCount: v.number() })),
      ...priceFields,
      pricesLocked: v.boolean(),
      pricesAvailable: v.boolean(),
      priceLimits: v.optional(priceLimitsValidator),
      /** What the page shows of the league, so it needs no second query. */
      league: v.object({
        name: v.string(),
        slug: v.string(),
        sport: sportValidator,
        status: leagueStatusValidator,
        locations: v.array(v.object({ locationId: v.id('locations'), name: v.string() })),
        organization: v.object({ name: v.string(), slug: v.string() }),
        organizationId: v.id('organizations'),
        role: roleValidator,
      }),
      /** Both set for a sport whose sets per game an organizer chooses. */
      setsPerGame: v.optional(setsPerGameValidator),
      setsPerGameLocked: v.optional(v.boolean()),
    }),
  ),
  handler: async (ctx, slugs) => {
    const found = await findSeasonBySlugs(ctx, slugs);
    if (!found) return null;
    const { organization, league, season } = found;
    const access = await requireSeasonOrganizerOrForbidden(ctx, league, season);
    if (!access) return null;
    const largest = await largestRoster(ctx, season._id);
    const priceLimits = currentPriceLimits(season);
    const teams = await ctx.db
      .query('teams')
      .withIndex('by_seasonId_and_sortName', (q) => q.eq('seasonId', season._id))
      .take(ORGANIZER_TEAMS_LIMIT);
    const rows = [];
    for (const team of teams) {
      const captain = await ctx.db.get('users', team.captainUserId);
      rows.push({
        teamId: team._id,
        name: team.name,
        captainName: captain?.name ?? '',
        rosterCount: team.rosterCount,
        pendingInviteCount: team.pendingInviteCount,
        ...(await organizerTeamFees(ctx, team, season)),
      });
    }
    return {
      seasonId: season._id,
      name: season.name,
      slug: season.slug,
      status: season.status,
      startDate: season.startDate,
      endDate: season.endDate,
      registrationDeadline: season.registrationDeadline,
      formatName: formatLabel(season.playersPerSide),
      minimumRosterSize: season.minimumRosterSize,
      teams: rows,
      teamCount: season.teamCount,
      ...(season.maxTeams !== undefined && { maxTeams: season.maxTeams }),
      ...(season.maxRosterSize !== undefined && { maxRosterSize: season.maxRosterSize }),
      ...(largest && { largestRoster: { name: largest.name, rosterCount: largest.rosterCount } }),
      ...pricesOf(season),
      pricesLocked: await pricesLocked(ctx, season),
      pricesAvailable: priceLimits !== null,
      ...(priceLimits && { priceLimits }),
      league: {
        name: league.name,
        slug: league.slug,
        sport: league.sport,
        status: league.status,
        locations: await organizerLocations(ctx, league),
        organization: { name: organization.name, slug: organization.slug },
        organizationId: organization._id,
        role: access.membership.role,
      },
      ...(setsPerGameIsChosen(league.sport) && {
        setsPerGame: setsPerGameOfSeason(season),
        setsPerGameLocked: await setsPerGameLockedFor(ctx, season),
      }),
    };
  },
});

const EMPTY_LIST = { rows: [], page: 1, pageCount: 0, total: 0 };

// eslint-disable-next-line @convex-dev/require-access-control -- deliberately public: an anonymous public page that reads no identity and returns only published fields.
export const listPublic = query({
  args: { orgSlug: v.string(), leagueSlug: v.string(), page: v.number() },
  returns: publicSeasonsValidator,
  handler: async (ctx, args): Promise<PublicSeasons> => {
    const found = await findLeagueBySlugs(ctx, args);
    if (found?.league.status !== 'published') return EMPTY_LIST;
    const { league } = found;
    const total = league.publishedSeasonCount;
    const { page, pageCount } = pageOf(total, args.page);
    if (pageCount === 0) return EMPTY_LIST;
    const read = await ctx.db
      .query('seasons')
      .withIndex('by_leagueId_and_status_and_startDate', (q) =>
        q.eq('leagueId', league._id).eq('status', 'published'),
      )
      .order('desc')
      .take(page * PUBLIC_LIST_PAGE_SIZE);
    return {
      rows: pageRows(read, page).map((season) => ({
        name: season.name,
        slug: season.slug,
        startDate: season.startDate,
        endDate: season.endDate,
        registrationDeadline: season.registrationDeadline,
        formatName: formatLabel(season.playersPerSide),
        isFull: seasonIsFull(season),
      })),
      page,
      pageCount,
      total,
    };
  },
});

// eslint-disable-next-line @convex-dev/require-access-control -- deliberately public: an anonymous public page that reads no identity and returns only published fields.
export const getPublicPage = query({
  args: seasonSlugsValidator.fields,
  returns: getSeasonPublicPageReturns,
  handler: async (ctx, args): Promise<PublicSeasonPage | null> => {
    const found = await findSeasonBySlugs(ctx, args);
    // A draft answers like an unknown season, so nothing public says whether its slug exists.
    if (found?.league.status !== 'published' || found.season.status !== 'published') return null;
    const { organization, league, season } = found;
    const divisionLabel = await leagueDivisionLabel(ctx, league);
    return {
      organization: { name: organization.name, slug: organization.slug },
      league: {
        name: league.name,
        slug: league.slug,
        sportName: sportName(league.sport),
        locationNames: await leagueLocationNames(ctx, organization, league),
        divisionLabel,
        locations: await leagueLocations(ctx, organization, league),
        upcomingSeasons: await leagueUpcomingSeasons(ctx, league),
      },
      name: season.name,
      slug: season.slug,
      startDate: season.startDate,
      endDate: season.endDate,
      registrationDeadline: season.registrationDeadline,
      formatName: formatLabel(season.playersPerSide),
      minimumRosterSize: season.minimumRosterSize,
      isFull: seasonIsFull(season),
      ...(season.maxTeams !== undefined && { maxTeams: season.maxTeams }),
      ...publicTeamPrices(season),
    };
  },
});

/**
 * The page keeps the seasons whose registration is open (`registrationIsOpen`) at the viewer's time. The query reads no clock: it would
 * neither rerun as time passes nor reuse its cache.
 */
// eslint-disable-next-line @convex-dev/require-access-control -- deliberately public: an anonymous public page that reads no identity and returns only published fields.
export const listOpenForOrganization = query({
  args: { orgSlug: v.string(), sport: v.optional(sportValidator), ...divisionFilterArgs },
  returns: publicOpenSeasonsValidator,
  handler: async (ctx, { orgSlug, sport, ...requested }): Promise<PublicOpenSeasons> => {
    const organization = await findOrganizationBySlug(ctx, orgSlug);
    if (!organization) return [];
    const filters = scopedFilters(organization.sportLeagueCounts, sport, requested);
    const seasonsQuery = ctx.db.query('seasons');
    const indexed =
      sport === undefined
        ? seasonsQuery.withIndex('by_organizationId_and_status_and_registrationDeadline', (q) =>
            q.eq('organizationId', organization._id).eq('status', 'published'),
          )
        : seasonsQuery.withIndex(
            'by_organizationId_and_sport_and_status_and_registrationDeadline',
            (q) =>
              q.eq('organizationId', organization._id).eq('sport', sport).eq('status', 'published'),
          );
    const seasons = await indexed.order('desc').take(OPEN_SEASONS_READ_LIMIT);
    const leagues = new Map<Id<'leagues'>, PublicOpenSeasons[number]['league'] | null>();
    const cards: PublicOpenSeasons = [];
    for (const season of seasons) {
      if (!leagues.has(season.leagueId)) {
        const league = await ctx.db.get('leagues', season.leagueId);
        const shown =
          league?.organizationId === organization._id &&
          league.status === 'published' &&
          (sport === undefined || league.sport === sport) &&
          matchesDivisionFilters(league, filters);
        leagues.set(
          season.leagueId,
          shown
            ? {
                name: league.name,
                slug: league.slug,
                sportName: sportName(league.sport),
                divisionLabel: await leagueDivisionLabel(ctx, league),
                locationNames: await leagueLocationNames(ctx, organization, league),
              }
            : null,
        );
      }
      const league = leagues.get(season.leagueId);
      if (!league) continue;
      cards.push({
        name: season.name,
        slug: season.slug,
        startDate: season.startDate,
        endDate: season.endDate,
        registrationDeadline: season.registrationDeadline,
        minimumRosterSize: season.minimumRosterSize,
        isFull: seasonIsFull(season),
        ...publicTeamPrices(season),
        league,
      });
    }
    return cards;
  },
});

const registrationTeamValidator = v.object({
  teamId: v.id('teams'),
  name: v.string(),
  isCaptain: v.boolean(),
  rosterCount: v.number(),
});

const getForRegistrationReturns = v.union(
  v.null(),
  v.object({
    organizationName: v.string(),
    leagueName: v.string(),
    seasonName: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    registrationDeadline: v.string(),
    formatName: v.string(),
    minimumRosterSize: v.number(),
    isFull: v.boolean(),
    maxTeams: v.optional(v.number()),
    maxRosterSize: v.optional(v.number()),
    team: v.union(v.null(), registrationTeamValidator),
    freeAgent: v.union(
      v.null(),
      v.object({
        status: freeAgentStatusValidator,
        registeredAt: v.number(),
        /** Set while they wait and owe the player price. */
        paymentDue: v.optional(v.literal(true)),
      }),
    ),
    waitlist: v.union(v.null(), v.object({ teamName: v.string(), position: v.number() })),
    teamPayment: v.union(v.null(), shownChargeValidator),
    playerPayment: v.union(v.null(), shownChargeValidator),
    /** What a free agent pays on registering, also beside a team price; absent with no player price. */
    freeAgentPayment: v.optional(shownChargeValidator),
    payments: v.union(v.null(), paymentsAvailabilityValidator),
  }),
);

/** The register routes' one query. It returns no season id: `teams.register` finds the season from the same slugs. */
// eslint-disable-next-line @convex-dev/require-access-control -- deliberately public: a published season's public fields, plus the caller's own team and free-agent registration found from ctx.auth (getCurrentUser); an anonymous caller gets `team: null` and `freeAgent: null`. A signed-in caller also gets the season's team price or player price, what a free agent pays, and a three-value payments availability; a signed-out caller gets none of them.
export const getForRegistration = query({
  args: seasonSlugsValidator.fields,
  returns: getForRegistrationReturns,
  handler: async (ctx, args) => {
    const found = await findSeasonBySlugs(ctx, args);
    // A draft answers like an unknown season, so nothing says whether its slug exists.
    if (found?.league.status !== 'published' || found.season.status !== 'published') return null;
    const { organization, league, season } = found;
    const user = await getCurrentUser(ctx);
    const entry = user ? await adultEntryInSeason(ctx, season._id, user._id) : null;
    const team = entry ? await ctx.db.get('teams', entry.teamId) : null;
    const freeAgent = user ? await freeAgentInSeason(ctx, season._id, user._id) : null;
    const waiting = user ? await waitingEntryInSeason(ctx, season._id, user._id) : null;
    const playerPrice = await pricedFreeAgents(ctx, season);
    return {
      organizationName: organization.name,
      leagueName: league.name,
      seasonName: season.name,
      startDate: season.startDate,
      endDate: season.endDate,
      registrationDeadline: season.registrationDeadline,
      formatName: formatLabel(season.playersPerSide),
      minimumRosterSize: season.minimumRosterSize,
      isFull: seasonIsFull(season),
      ...(season.maxTeams !== undefined && { maxTeams: season.maxTeams }),
      ...(season.maxRosterSize !== undefined && { maxRosterSize: season.maxRosterSize }),
      team:
        team && user
          ? {
              teamId: team._id,
              name: team.name,
              isCaptain: team.captainUserId === user._id,
              rosterCount: team.rosterCount,
            }
          : null,
      freeAgent: freeAgent && {
        status: freeAgent.status,
        registeredAt: freeAgent.registeredAt,
        ...((await freeAgentPaymentDue(ctx, season, freeAgent)) && { paymentDue: true as const }),
      },
      waitlist: waiting && {
        teamName: waiting.teamName,
        position: await waitlistPosition(ctx, waiting),
      },
      ...(user
        ? {
            ...(await teamPlacePayment(ctx, season)),
            ...(playerPrice !== null && { freeAgentPayment: freeAgentCharge(playerPrice) }),
          }
        : { teamPayment: null, playerPayment: null, payments: null }),
    };
  },
});
