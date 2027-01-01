import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import {
  authEmailKindValidator,
  authEmailSendStatusValidator,
  authEmailSuppressionReasonValidator,
} from './lib/authEmail';
import { ageGroupValidator, genderValidator, standardLevelValidator } from './lib/divisions';
import { billedFeeFields, billedFeeGroupFields } from './lib/billedFees';
import { connectedAccountFields } from './lib/connectedAccounts';
import { createdByFields } from './lib/createdBy';
import { offlinePaymentFields } from './lib/offlinePayments';
import { platformBillFields } from './lib/platformBills';
import { feeAssessmentFields, paymentFields } from './lib/payments';
import { freeAgentStatusValidator } from './lib/freeAgent';
import { participantValidator } from './lib/individualRegistration';
import { inviteStatusValidator } from './lib/inviteStatus';
import { leagueGameStatusValidator } from './lib/leagueGameInput';
import { leagueStatusValidator, publicationValidator } from './lib/leagueStatus';
import { poolValidator } from './lib/pools';
import { programStatusValidator, programTypeValidator } from './lib/programs';
import { roleValidator } from './lib/roles';
import { rosterEntrySourceValidator, rosterEntryStatusValidator } from './lib/rosterEntry';
import { seasonStatusValidator } from './lib/seasonStatus';
import { statValuesValidator } from './lib/statLineInput';
import { stripeEventFields } from './lib/stripeEvents';
import {
  stripeCallFields,
  testCheckoutSessionFields,
  testInvoiceFields,
} from './lib/testStripeCalls';
import {
  scoreValidator,
  setsPerGameValidator,
  sportCountsValidator,
  sportValidator,
} from './lib/sports';
import {
  bracketTypeValidator,
  grandFinalValidator,
  structureValidator,
} from './lib/tournamentEdit';
import { trainingClassStatusValidator, trainingPatternValidator } from './lib/trainingPattern';
import { waitlistEntryStatusValidator } from './lib/waitlist';

const copiedFeeFields = {
  feePercentBps: v.optional(v.number()),
  feeFloorCents: v.optional(v.number()),
  feeShownToPayer: v.optional(v.boolean()),
};

export default defineSchema({
  users: defineTable({
    authUserId: v.string(),
    name: v.string(),
    adultConfirmedAt: v.number(),
    passwordChangedAt: v.optional(v.number()),
  }).index('by_authUserId', ['authUserId']),

  minors: defineTable({
    guardianUserId: v.id('users'),
    name: v.string(),
    nameKey: v.string(),
    createdAt: v.number(),
    removedAt: v.optional(v.number()),
  })
    .index('by_guardianUserId_and_nameKey', ['guardianUserId', 'nameKey'])
    .index('by_guardianUserId_and_removedAt_and_nameKey', [
      'guardianUserId',
      'removedAt',
      'nameKey',
    ]),

  signInFailures: defineTable({
    email: v.string(),
    failures: v.number(),
    blockedUntil: v.number(),
  }).index('by_email', ['email']),

  ipRateLimits: defineTable({
    key: v.string(),
    count: v.number(),
    lastRequest: v.number(),
    expiresAt: v.number(),
  })
    .index('by_key', ['key'])
    .index('by_expiresAt', ['expiresAt']),

  organizations: defineTable({
    name: v.string(),
    slug: v.string(),
    cityState: v.optional(v.string()),
    leagueCount: v.number(),
    draftLeagueCount: v.number(),
    locationCount: v.number(),
    staffCount: v.number(),
    pendingInviteCount: v.number(),
    sportLeagueCounts: sportCountsValidator,
    sportLocationCounts: sportCountsValidator,
    sortName: v.string(),
    hasPublishedLeague: v.boolean(),
    logoStorageId: v.optional(v.id('_storage')),
    ...createdByFields,
  })
    .index('by_slug', ['slug'])
    .index('by_createdByUserId_and_createdAt', ['createdByUserId', 'createdAt'])
    .index('by_hasPublishedLeague_and_sortName', ['hasPublishedLeague', 'sortName'])
    .index('by_logoStorageId', ['logoStorageId']),

  memberships: defineTable({
    userId: v.id('users'),
    organizationId: v.id('organizations'),
    role: roleValidator,
    leagueIds: v.array(v.id('leagues')),
    programIds: v.optional(v.array(v.id('programs'))),
  })
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index('by_organizationId', ['organizationId'])
    .index('by_organizationId_and_role', ['organizationId', 'role'])
    .index('by_userId_and_organizationId', ['userId', 'organizationId']),

  invites: defineTable({
    organizationId: v.id('organizations'),
    email: v.string(),
    role: roleValidator,
    leagueIds: v.array(v.id('leagues')),
    programIds: v.optional(v.array(v.id('programs'))),
    tokenHash: v.string(),
    expiresAt: v.number(),
    status: inviteStatusValidator,
    revokedAt: v.optional(v.number()),
  })
    .index('by_organizationId_and_status', ['organizationId', 'status'])
    .index('by_organizationId_and_email_and_status', ['organizationId', 'email', 'status'])
    .index('by_tokenHash', ['tokenHash']),

  locations: defineTable({
    organizationId: v.id('organizations'),
    name: v.string(),
    address: v.string(),
    sortName: v.string(),
  })
    .index('by_organizationId_and_name', ['organizationId', 'name'])
    .index('by_organizationId_and_sortName', ['organizationId', 'sortName']),

  leagues: defineTable({
    organizationId: v.id('organizations'),
    name: v.string(),
    slug: v.string(),
    sport: sportValidator,
    locationIds: v.array(v.id('locations')),
    sortName: v.string(),
    status: leagueStatusValidator,
    publishedSeasonCount: v.number(),
    programId: v.id('programs'),
    gender: genderValidator,
    playersPerSide: v.number(),
    level: standardLevelValidator,
    customLevelId: v.optional(v.id('customLevels')),
    ageGroup: ageGroupValidator,
    minimumRosterSize: v.optional(v.number()),
    searchText: v.string(),
  })
    .index('by_organizationId_and_name', ['organizationId', 'name'])
    .index('by_organizationId_and_slug', ['organizationId', 'slug'])
    .index('by_organizationId_and_status_and_sortName', ['organizationId', 'status', 'sortName'])
    .index('by_organizationId_and_sport_and_status_and_sortName', [
      'organizationId',
      'sport',
      'status',
      'sortName',
    ])
    .index('by_status_and_sport_and_sortName', ['status', 'sport', 'sortName'])
    .searchIndex('search_searchText', {
      searchField: 'searchText',
      filterFields: ['status', 'sport'],
    }),

  programs: defineTable({
    organizationId: v.id('organizations'),
    type: programTypeValidator,
    name: v.string(),
    sortName: v.string(),
    slug: v.string(),
    sport: sportValidator,
    status: programStatusValidator,
    archivedFrom: v.optional(publicationValidator),
    archivedAutomatically: v.optional(v.literal(true)),
    keptFinishDay: v.optional(v.string()),
    locationIds: v.array(v.id('locations')),
    gender: genderValidator,
    playersPerSide: v.number(),
    level: standardLevelValidator,
    customLevelId: v.optional(v.id('customLevels')),
    ageGroup: ageGroupValidator,
    leagueId: v.optional(v.id('leagues')),
    searchText: v.string(),
    endDate: v.optional(v.string()),
    current: v.boolean(),
  })
    .index('by_organizationId_and_slug', ['organizationId', 'slug'])
    .index('by_customLevelId', ['customLevelId'])
    .index('by_organizationId_and_type_and_status_and_sortName', [
      'organizationId',
      'type',
      'status',
      'sortName',
    ])
    .index('by_status_and_type_and_sport_and_sortName', ['status', 'type', 'sport', 'sortName'])
    .index('by_status_and_type_and_sport_and_current_and_sortName', [
      'status',
      'type',
      'sport',
      'current',
      'sortName',
    ])
    .index('by_current_and_endDate', ['current', 'endDate'])
    .index('by_status_and_type_and_endDate', ['status', 'type', 'endDate'])
    .searchIndex('search_searchText', {
      searchField: 'searchText',
      filterFields: ['status', 'type', 'sport', 'current'],
    }),

  tournaments: defineTable({
    programId: v.id('programs'),
    organizationId: v.id('organizations'),
    status: programStatusValidator,
    sport: sportValidator,
    startDate: v.string(),
    endDate: v.string(),
    registrationDeadline: v.string(),
    maximumTeams: v.number(),
    teamCount: v.optional(v.number()),
    waitlistCount: v.optional(v.number()),
    minimumRosterSize: v.number(),
    structure: structureValidator,
    bracketType: bracketTypeValidator,
    grandFinal: v.optional(grandFinalValidator),
    setsPerGame: v.optional(setsPerGameValidator),
    firstGameAt: v.optional(v.number()),
    firstStartAt: v.optional(v.number()),
    dueStartDate: v.optional(v.string()),
    teamPriceCents: v.optional(v.number()),
    playerPriceCents: v.optional(v.number()),
    ...copiedFeeFields,
  })
    .index('by_programId', ['programId'])
    .index('by_organizationId_and_status_and_endDate', ['organizationId', 'status', 'endDate'])
    .index('by_organizationId_and_sport_and_status_and_endDate', [
      'organizationId',
      'sport',
      'status',
      'endDate',
    ])
    .index('by_organizationId_and_status_and_registrationDeadline', [
      'organizationId',
      'status',
      'registrationDeadline',
    ])
    .index('by_organizationId_and_sport_and_status_and_registrationDeadline', [
      'organizationId',
      'sport',
      'status',
      'registrationDeadline',
    ]),

  tournamentGames: defineTable({
    tournamentId: v.id('tournaments'),
    stage: v.union(
      v.literal('bracket'),
      v.literal('losers'),
      v.literal('grandFinal'),
      v.literal('pool'),
    ),
    pool: v.optional(poolValidator),
    round: v.number(),
    slot: v.number(),
    teamIds: v.array(v.union(v.id('teams'), v.null())),
    winnerTeamId: v.optional(v.id('teams')),
    nextGameId: v.optional(v.id('tournamentGames')),
    nextSide: v.optional(v.union(v.literal(0), v.literal(1))),
    loserNextGameId: v.optional(v.id('tournamentGames')),
    loserNextSide: v.optional(v.union(v.literal(0), v.literal(1))),
    score: v.optional(scoreValidator),
    forfeitTeamId: v.optional(v.id('teams')),
    resultEnteredAt: v.optional(v.number()),
    resultEnteredBy: v.optional(v.id('users')),
  }).index('by_tournamentId_and_stage_and_round_and_slot', [
    'tournamentId',
    'stage',
    'round',
    'slot',
  ]),

  scoreReports: defineTable({
    gameId: v.id('tournamentGames'),
    teamId: v.id('teams'),
    reportedByUserId: v.id('users'),
    score: scoreValidator,
    reportedAt: v.number(),
  }).index('by_gameId_and_teamId', ['gameId', 'teamId']),

  camps: defineTable({
    programId: v.id('programs'),
    organizationId: v.id('organizations'),
    minimumAge: v.number(),
    maximumAge: v.number(),
    sessionCount: v.number(),
    status: programStatusValidator,
    sport: sportValidator,
    lastSessionEndDate: v.optional(v.string()),
    ...copiedFeeFields,
  })
    .index('by_programId', ['programId'])
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index('by_organizationId_and_status', ['organizationId', 'status'])
    .index('by_organizationId_and_status_and_lastSessionEndDate', [
      'organizationId',
      'status',
      'lastSessionEndDate',
    ])
    .index('by_organizationId_and_sport_and_status_and_lastSessionEndDate', [
      'organizationId',
      'sport',
      'status',
      'lastSessionEndDate',
    ]),

  campSessions: defineTable({
    campId: v.id('camps'),
    organizationId: v.id('organizations'),
    name: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    dailyStartTime: v.optional(v.string()),
    dailyEndTime: v.optional(v.string()),
    places: v.number(),
    registrationDeadline: v.string(),
    registeredCount: v.number(),
    waitlistCount: v.number(),
    priceCents: v.optional(v.number()),
  }).index('by_campId_and_startDate', ['campId', 'startDate']),

  campRegistrations: defineTable({
    sessionId: v.id('campSessions'),
    campId: v.id('camps'),
    organizationId: v.id('organizations'),
    userId: v.id('users'),
    participant: participantValidator,
    participantKey: v.string(),
    ageConfirmedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index('by_sessionId_and_userId_and_participantKey', ['sessionId', 'userId', 'participantKey'])
    .index('by_participant_minorId', ['participant.minorId'])
    .index('by_userId', ['userId']),

  campWaitlistEntries: defineTable({
    sessionId: v.id('campSessions'),
    campId: v.id('camps'),
    organizationId: v.id('organizations'),
    userId: v.id('users'),
    participant: participantValidator,
    participantKey: v.string(),
    ageConfirmedAt: v.optional(v.number()),
    status: waitlistEntryStatusValidator,
    requestedAt: v.number(),
    promotedAt: v.optional(v.number()),
    registrationId: v.optional(v.id('campRegistrations')),
  })
    .index('by_sessionId_and_status_and_requestedAt', ['sessionId', 'status', 'requestedAt'])
    .index('by_sessionId_and_userId_and_participantKey', ['sessionId', 'userId', 'participantKey'])
    .index('by_participant_minorId', ['participant.minorId'])
    .index('by_userId', ['userId']),

  programCoaches: defineTable({
    organizationId: v.id('organizations'),
    programId: v.id('programs'),
    name: v.string(),
    position: v.number(),
    userId: v.optional(v.id('users')),
    inviteId: v.optional(v.id('invites')),
  })
    .index('by_programId_and_position', ['programId', 'position'])
    .index('by_inviteId_and_programId', ['inviteId', 'programId'])
    .index('by_userId_and_organizationId_and_programId', ['userId', 'organizationId', 'programId']),

  trainings: defineTable({
    programId: v.id('programs'),
    organizationId: v.id('organizations'),
    minimumAge: v.optional(v.number()),
    maximumAge: v.optional(v.number()),
    pattern: v.optional(trainingPatternValidator),
    status: programStatusValidator,
    sport: sportValidator,
    lastClassDate: v.optional(v.string()),
    seriesPriceCents: v.optional(v.number()),
    classPriceCents: v.optional(v.number()),
    ...copiedFeeFields,
  })
    .index('by_programId', ['programId'])
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index('by_organizationId_and_status', ['organizationId', 'status'])
    .index('by_organizationId_and_status_and_lastClassDate', [
      'organizationId',
      'status',
      'lastClassDate',
    ])
    .index('by_organizationId_and_sport_and_status_and_lastClassDate', [
      'organizationId',
      'sport',
      'status',
      'lastClassDate',
    ]),

  trainingClasses: defineTable({
    trainingId: v.id('trainings'),
    organizationId: v.id('organizations'),
    date: v.string(),
    startTime: v.string(),
    endTime: v.string(),
    places: v.number(),
    registeredCount: v.number(),
    status: trainingClassStatusValidator,
  }).index('by_trainingId_and_date', ['trainingId', 'date']),

  trainingRegistrations: defineTable({
    trainingId: v.id('trainings'),
    classId: v.optional(v.id('trainingClasses')),
    organizationId: v.id('organizations'),
    userId: v.id('users'),
    participant: participantValidator,
    participantKey: v.string(),
    ageConfirmedAt: v.optional(v.number()),
    creditCents: v.optional(v.number()),
    floorCovered: v.optional(v.literal(true)),
    createdAt: v.number(),
  })
    .index('by_trainingId_and_userId_and_participantKey', [
      'trainingId',
      'userId',
      'participantKey',
    ])
    .index('by_participant_minorId', ['participant.minorId'])
    .index('by_userId', ['userId'])
    .index('by_trainingId_and_classId', ['trainingId', 'classId']),

  trainingWaitlistEntries: defineTable({
    trainingId: v.id('trainings'),
    classId: v.optional(v.id('trainingClasses')),
    organizationId: v.id('organizations'),
    userId: v.id('users'),
    participant: participantValidator,
    participantKey: v.string(),
    ageConfirmedAt: v.optional(v.number()),
    status: waitlistEntryStatusValidator,
    requestedAt: v.number(),
    promotedAt: v.optional(v.number()),
    registrationId: v.optional(v.id('trainingRegistrations')),
  })
    .index('by_trainingId_and_classId_and_status_and_requestedAt', [
      'trainingId',
      'classId',
      'status',
      'requestedAt',
    ])
    .index('by_trainingId_and_userId_and_participantKey', [
      'trainingId',
      'userId',
      'participantKey',
    ])
    .index('by_participant_minorId', ['participant.minorId'])
    .index('by_userId', ['userId']),

  customLevels: defineTable({
    organizationId: v.id('organizations'),
    sport: sportValidator,
    name: v.string(),
    nameKey: v.string(),
    standardLevel: standardLevelValidator,
    createdAt: v.number(),
  }).index('by_organizationId_and_sport_and_nameKey', ['organizationId', 'sport', 'nameKey']),

  sportLocations: defineTable({
    organizationId: v.id('organizations'),
    sport: sportValidator,
    locationId: v.id('locations'),
    leagueCount: v.number(),
  }).index('by_organizationId_and_sport_and_locationId', ['organizationId', 'sport', 'locationId']),

  seasons: defineTable({
    organizationId: v.id('organizations'),
    leagueId: v.id('leagues'),
    name: v.string(),
    slug: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    registrationDeadline: v.string(),
    playersPerSide: v.number(),
    minimumRosterSize: v.number(),
    status: seasonStatusValidator,
    teamCount: v.number(),
    maxTeams: v.optional(v.number()),
    maxRosterSize: v.optional(v.number()),
    waitlistCount: v.number(),
    teamPriceCents: v.optional(v.number()),
    playerPriceCents: v.optional(v.number()),
    ...copiedFeeFields,
    sport: sportValidator,
    earliestPublishedGameDate: v.optional(v.string()),
    setsPerGame: v.optional(setsPerGameValidator),
  })
    .index('by_leagueId_and_slug', ['leagueId', 'slug'])
    .index('by_leagueId_and_startDate', ['leagueId', 'startDate'])
    .index('by_leagueId_and_status_and_startDate', ['leagueId', 'status', 'startDate'])
    .index('by_organizationId_and_status_and_registrationDeadline', [
      'organizationId',
      'status',
      'registrationDeadline',
    ])
    .index('by_organizationId_and_sport_and_status_and_registrationDeadline', [
      'organizationId',
      'sport',
      'status',
      'registrationDeadline',
    ]),

  leagueGames: defineTable({
    organizationId: v.id('organizations'),
    leagueId: v.id('leagues'),
    seasonId: v.id('seasons'),
    teamAId: v.id('teams'),
    teamBId: v.id('teams'),
    date: v.string(),
    startTime: v.string(),
    locationId: v.id('locations'),
    status: leagueGameStatusValidator,
    publishedAt: v.optional(v.number()),
    createdAt: v.number(),
    score: v.optional(scoreValidator),
    winnerTeamId: v.optional(v.id('teams')),
    forfeitTeamId: v.optional(v.id('teams')),
    resultEnteredAt: v.optional(v.number()),
    resultEnteredBy: v.optional(v.id('users')),
  })
    .index('by_seasonId_and_date_and_startTime', ['seasonId', 'date', 'startTime'])
    .index('by_seasonId_and_status_and_date_and_startTime', [
      'seasonId',
      'status',
      'date',
      'startTime',
    ])
    .index('by_teamAId_and_date', ['teamAId', 'date'])
    .index('by_teamBId_and_date', ['teamBId', 'date']),

  leagueScoreReports: defineTable({
    organizationId: v.id('organizations'),
    seasonId: v.id('seasons'),
    gameId: v.id('leagueGames'),
    teamId: v.id('teams'),
    reportedByUserId: v.id('users'),
    score: scoreValidator,
    reportedAt: v.number(),
  })
    .index('by_gameId_and_teamId', ['gameId', 'teamId'])
    .index('by_seasonId', ['seasonId']),

  statLines: defineTable({
    organizationId: v.id('organizations'),
    seasonId: v.id('seasons'),
    gameId: v.id('leagueGames'),
    teamId: v.id('teams'),
    rosterEntryId: v.id('rosterEntries'),
    values: statValuesValidator,
    enteredByUserId: v.id('users'),
    enteredAt: v.number(),
  })
    .index('by_gameId_and_teamId', ['gameId', 'teamId'])
    .index('by_rosterEntryId', ['rosterEntryId']),

  teams: defineTable({
    organizationId: v.id('organizations'),
    leagueId: v.optional(v.id('leagues')),
    seasonId: v.optional(v.id('seasons')),
    tournamentId: v.optional(v.id('tournaments')),
    name: v.string(),
    sortName: v.string(),
    captainUserId: v.id('users'),
    rosterCount: v.number(),
    pendingInviteCount: v.number(),
    confirmedAt: v.optional(v.number()),
    unpaidEntryCount: v.optional(v.number()),
    createdAt: v.number(),
    seed: v.optional(v.number()),
    pool: v.optional(poolValidator),
  })
    .index('by_seasonId_and_sortName', ['seasonId', 'sortName'])
    .index('by_tournamentId_and_sortName', ['tournamentId', 'sortName'])
    .index('by_seasonId_and_rosterCount', ['seasonId', 'rosterCount'])
    .index('by_captainUserId', ['captainUserId']),

  rosterEntries: defineTable({
    organizationId: v.id('organizations'),
    seasonId: v.optional(v.id('seasons')),
    tournamentId: v.optional(v.id('tournaments')),
    teamId: v.id('teams'),
    userId: v.id('users'),
    minorId: v.optional(v.id('minors')),
    minorName: v.optional(v.string()),
    status: rosterEntryStatusValidator,
    source: rosterEntrySourceValidator,
    addedAt: v.number(),
    addedByUserId: v.id('users'),
    removedAt: v.optional(v.number()),
    removedByUserId: v.optional(v.id('users')),
  })
    .index('by_teamId_and_status', ['teamId', 'status'])
    .index('by_seasonId_and_userId_and_minorName_and_status', [
      'seasonId',
      'userId',
      'minorName',
      'status',
    ])
    .index('by_tournamentId_and_userId_and_minorName', ['tournamentId', 'userId', 'minorName'])
    .index('by_minorId', ['minorId'])
    .index('by_userId_and_status', ['userId', 'status']),

  teamInvites: defineTable({
    organizationId: v.id('organizations'),
    seasonId: v.optional(v.id('seasons')),
    teamId: v.id('teams'),
    email: v.string(),
    tokenHash: v.string(),
    expiresAt: v.number(),
    status: inviteStatusValidator,
    invitedByUserId: v.id('users'),
    createdAt: v.number(),
  })
    .index('by_teamId_and_status', ['teamId', 'status'])
    .index('by_teamId_and_email', ['teamId', 'email'])
    .index('by_tokenHash', ['tokenHash']),

  freeAgents: defineTable({
    organizationId: v.id('organizations'),
    seasonId: v.id('seasons'),
    userId: v.id('users'),
    status: freeAgentStatusValidator,
    registeredAt: v.number(),
    placedTeamId: v.optional(v.id('teams')),
    placedAt: v.optional(v.number()),
  })
    .index('by_seasonId_and_status_and_registeredAt', ['seasonId', 'status', 'registeredAt'])
    .index('by_seasonId_and_userId', ['seasonId', 'userId'])
    .index('by_userId_and_status', ['userId', 'status']),

  waitlistEntries: defineTable({
    organizationId: v.id('organizations'),
    seasonId: v.optional(v.id('seasons')),
    tournamentId: v.optional(v.id('tournaments')),
    userId: v.id('users'),
    teamName: v.string(),
    sortName: v.string(),
    status: waitlistEntryStatusValidator,
    requestedAt: v.number(),
    promotedTeamId: v.optional(v.id('teams')),
    promotedAt: v.optional(v.number()),
    promotedByUserId: v.optional(v.id('users')),
  })
    .index('by_seasonId_and_status_and_requestedAt', ['seasonId', 'status', 'requestedAt'])
    .index('by_seasonId_and_userId', ['seasonId', 'userId'])
    .index('by_seasonId_and_sortName', ['seasonId', 'sortName'])
    .index('by_tournamentId_and_status_and_requestedAt', ['tournamentId', 'status', 'requestedAt'])
    .index('by_tournamentId_and_userId', ['tournamentId', 'userId'])
    .index('by_tournamentId_and_sortName', ['tournamentId', 'sortName'])
    .index('by_userId', ['userId']),

  pushSubscriptions: defineTable({
    userId: v.id('users'),
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
    expirationTime: v.optional(v.number()),
    createdAt: v.number(),
    lastSeenAt: v.number(),
    lastSuccessAt: v.optional(v.number()),
    failureCount: v.number(),
  })
    .index('by_endpoint', ['endpoint'])
    .index('by_userId', ['userId'])
    .index('by_lastSeenAt', ['lastSeenAt']),

  pushVapidTokens: defineTable({
    origin: v.string(),
    publicKey: v.string(),
    subject: v.string(),
    authorization: v.string(),
    expiresAt: v.number(),
  })
    .index('by_origin', ['origin'])
    .index('by_expiresAt', ['expiresAt']),

  pushTestSends: defineTable({
    userId: v.id('users'),
    sentAt: v.number(),
  }).index('by_userId_and_sentAt', ['userId', 'sentAt']),

  authEmailSends: defineTable({
    kind: authEmailKindValidator,
    recipientHash: v.string(),
    status: authEmailSendStatusValidator,
    countsTowardLimits: v.boolean(),
    emailId: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index('by_recipientHash_and_countsTowardLimits_and_createdAt', [
      'recipientHash',
      'countsTowardLimits',
      'createdAt',
    ])
    .index('by_emailId', ['emailId'])
    .index('by_status_and_createdAt', ['status', 'createdAt'])
    .index('by_createdAt', ['createdAt']),

  authEmailSuppressions: defineTable({
    recipientHash: v.string(),
    reason: authEmailSuppressionReasonValidator,
    createdAt: v.number(),
  }).index('by_recipientHash', ['recipientHash']),

  authEmailDailyCounts: defineTable({
    utcDate: v.string(),
    count: v.number(),
  }).index('by_utcDate', ['utcDate']),

  testEmailOutbox: defineTable({
    kind: authEmailKindValidator,
    to: v.string(),
    url: v.string(),
    createdAt: v.number(),
  }).index('by_to_and_kind', ['to', 'kind']),

  connectedAccounts: defineTable(connectedAccountFields)
    .index('by_organizationId', ['organizationId'])
    .index('by_stripeAccountId', ['stripeAccountId'])
    .index('by_createdByUserId_and_createdAt', ['createdByUserId', 'createdAt']),

  stripeEvents: defineTable(stripeEventFields)
    .index('by_eventId', ['eventId'])
    .index('by_receivedAt', ['receivedAt'])
    .index('by_outcome_and_receivedAt', ['outcome', 'receivedAt']),

  payments: defineTable(paymentFields)
    .index('by_teamId_and_kind_and_status', ['teamId', 'kind', 'status'])
    .index('by_rosterEntryId_and_status', ['rosterEntryId', 'status'])
    .index('by_freeAgentId_and_status', ['freeAgentId', 'status'])
    .index('by_seasonId_and_teamId_and_status', ['seasonId', 'teamId', 'status'])
    .index('by_campRegistrationId_and_status', ['campRegistrationId', 'status'])
    .index('by_trainingRegistrationId_and_status', ['trainingRegistrationId', 'status'])
    .index('by_organizationId_and_status', ['organizationId', 'status'])
    .index('by_organizationId_and_disputeStatus_and_disputeEvidenceDueBy', [
      'organizationId',
      'disputeStatus',
      'disputeEvidenceDueBy',
    ])
    .index('by_checkoutSessionId', ['checkoutSessionId'])
    .index('by_paymentIntentId', ['paymentIntentId']),

  offlinePayments: defineTable(offlinePaymentFields)
    .index('by_teamId_and_kind', ['teamId', 'kind'])
    .index('by_rosterEntryId', ['rosterEntryId'])
    .index('by_freeAgentId', ['freeAgentId'])
    .index('by_campRegistrationId', ['campRegistrationId'])
    .index('by_trainingRegistrationId', ['trainingRegistrationId']),

  feeAssessments: defineTable(feeAssessmentFields)
    .index('by_rosterEntryId', ['rosterEntryId'])
    .index('by_paymentId', ['paymentId'])
    .index('by_teamId_and_status', ['teamId', 'status']),

  billedFees: defineTable(billedFeeFields)
    .index('by_rosterEntryId', ['rosterEntryId'])
    .index('by_paymentId', ['paymentId'])
    .index('by_campRegistrationId', ['campRegistrationId'])
    .index('by_trainingRegistrationId', ['trainingRegistrationId'])
    .index('by_groupId', ['groupId']),

  billedFeeGroups: defineTable(billedFeeGroupFields)
    .index('by_organizationId_and_status', ['organizationId', 'status'])
    .index('by_seasonId_and_reason_and_status', ['seasonId', 'reason', 'status'])
    .index('by_tournamentId_and_reason_and_status', ['tournamentId', 'reason', 'status'])
    .index('by_campId_and_reason_and_status', ['campId', 'reason', 'status'])
    .index('by_trainingId_and_reason_and_status', ['trainingId', 'reason', 'status'])
    .index('by_platformBillId', ['platformBillId']),

  platformBills: defineTable(platformBillFields)
    .index('by_organizationId_and_period', ['organizationId', 'period'])
    .index('by_organizationId_and_status', ['organizationId', 'status'])
    .index('by_stripeInvoiceId', ['stripeInvoiceId'])
    .index('by_status', ['status']),

  testStripeCalls: defineTable(stripeCallFields)
    .index('by_operation_and_account', ['operation', 'account'])
    .index('by_idempotencyKey', ['idempotencyKey']),

  testCheckoutSessions: defineTable(testCheckoutSessionFields).index('by_sessionId', ['sessionId']),

  testInvoices: defineTable(testInvoiceFields)
    .index('by_invoiceId', ['invoiceId'])
    .index('by_idempotencyKey', ['idempotencyKey']),
});
