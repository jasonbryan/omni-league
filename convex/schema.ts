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

/** The fee settings copied when a season, tournament, camp or training program was published, so a later change never alters it. */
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

  // Written only through `convex/lib/minors.ts`, which keeps one row per name of a guardian. Only the
  // display name of a minor is stored. Deleting the account deletes its rows.
  minors: defineTable({
    guardianUserId: v.id('users'),
    name: v.string(),
    /** `minorNameKey` of `name`, which no other row of the guardian has, a removed one included. */
    nameKey: v.string(),
    createdAt: v.number(),
    /** Set on a minor the guardian removed who has a registration or a waitlist entry, which points at this row. */
    removedAt: v.optional(v.number()),
  })
    .index('by_guardianUserId_and_nameKey', ['guardianUserId', 'nameKey'])
    .index('by_guardianUserId_and_removedAt_and_nameKey', [
      'guardianUserId',
      'removedAt',
      'nameKey',
    ]),

  // A row exists for unknown addresses too, so a throttled sign-in cannot reveal which addresses
  // have accounts.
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
    /** Programs of a type other than league that the organizer runs; absent means none. */
    programIds: v.optional(v.array(v.id('programs'))),
  })
    // The capped staff list keeps the earliest members; sorted by role, it would cut owners first.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index('by_organizationId', ['organizationId'])
    .index('by_organizationId_and_role', ['organizationId', 'role'])
    .index('by_userId_and_organizationId', ['userId', 'organizationId']),

  // Written only through `convex/lib/inviteWrites.ts`, which keeps the organization's `pendingInviteCount`; the one exception is `testing:resetSchemaBatch`, which empties every table, organizations included.
  invites: defineTable({
    organizationId: v.id('organizations'),
    email: v.string(),
    role: roleValidator,
    leagueIds: v.array(v.id('leagues')),
    /** Programs of a type other than league the invite assigns; absent means none. */
    programIds: v.optional(v.array(v.id('programs'))),
    // Only the hash is stored, so a database read cannot reveal a usable invite link.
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
    // `name` lowercased: Convex indexes sort case-sensitively.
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
    // `name` lowercased: Convex indexes sort case-sensitively.
    sortName: v.string(),
    status: leagueStatusValidator,
    publishedSeasonCount: v.number(),
    /** The league's `programs` row, kept in step by `convex/lib/tenantWrites.ts`. */
    programId: v.id('programs'),
    gender: genderValidator,
    playersPerSide: v.number(),
    /** Always a standard level, the value filters use; `customLevelId` is the label shown instead. */
    level: standardLevelValidator,
    customLevelId: v.optional(v.id('customLevels')),
    ageGroup: ageGroupValidator,
    /** Absent means `playersPerSide`; when set it is at least that, and at most `ROSTER_SIZE_INPUT_MAX`. */
    minimumRosterSize: v.optional(v.number()),
    /** The words a search finds the league by: its name, its organization's name, its locations' names, and City, state. */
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

  // The fields every program type shares, so a slug is unique across types and one index lists them. The tenant writers keep a league's row equal to the league.
  programs: defineTable({
    organizationId: v.id('organizations'),
    type: programTypeValidator,
    name: v.string(),
    // `name` lowercased: Convex indexes sort case-sensitively.
    sortName: v.string(),
    slug: v.string(),
    sport: sportValidator,
    status: programStatusValidator,
    /** What the program was before it was archived, which a restore gives back. Set only while `status` is `archived`. */
    archivedFrom: v.optional(publicationValidator),
    /** Set while the program is archived by `convex/programAutoArchive.ts`, not by a person. */
    archivedAutomatically: v.optional(v.literal(true)),
    /** The finish day, `YYYY-MM-DD`, that a restore found already past. The program is not archived by itself for that day or an earlier one. */
    keptFinishDay: v.optional(v.string()),
    locationIds: v.array(v.id('locations')),
    gender: genderValidator,
    playersPerSide: v.number(),
    level: standardLevelValidator,
    customLevelId: v.optional(v.id('customLevels')),
    ageGroup: ageGroupValidator,
    /** Set on a program of the league type. */
    leagueId: v.optional(v.id('leagues')),
    /** The words a search finds the program by: its name, sport, division, organization's name, locations' names, and City, state; a camp's or training program's hold no division words. */
    searchText: v.string(),
    /** The last day, `YYYY-MM-DD`: a tournament's `endDate`, a camp's `lastSessionEndDate`, a training program's `lastClassDate`. Absent on a league, and on a camp or training program with no session or class. */
    endDate: v.optional(v.string()),
    /** Whether the program still has a day left: `true` for a league, otherwise `true` while `endDate` is today or later. Kept by `convex/lib/tenantWrites.ts` and, once the day passes, `convex/programEnds.ts`. */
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

  // The tournament part of a program of type `tournament`; `programs` holds its name, slug, and division. Written only by `convex/lib/tenantWrites.ts`.
  tournaments: defineTable({
    programId: v.id('programs'),
    organizationId: v.id('organizations'),
    /** The program's `status` and `sport`, kept equal to it by the tenant writers so the date indexes can serve the public lists. */
    status: programStatusValidator,
    sport: sportValidator,
    /** Calendar dates, `YYYY-MM-DD`; a one-day tournament ends on its start date. */
    startDate: v.string(),
    endDate: v.string(),
    registrationDeadline: v.string(),
    maximumTeams: v.number(),
    /** Kept by `convex/lib/rosterWrites.ts`; absent on a tournament with no team yet. */
    teamCount: v.optional(v.number()),
    /** The `waiting` waitlist entries, kept by `convex/lib/rosterWrites.ts`; absent on a tournament with none yet. */
    waitlistCount: v.optional(v.number()),
    /** The division's players per side. */
    minimumRosterSize: v.number(),
    /** Pools play a round robin in each pool before the bracket; changes only while no game exists. */
    structure: structureValidator,
    /** Double elimination adds a losers' bracket and a grand final to the games; changes only while no bracket game exists. */
    bracketType: bracketTypeValidator,
    /** Absent reads as `ifNecessary`; changes only until the grand final has a result. */
    grandFinal: v.optional(grandFinalValidator),
    /** Chosen only for beach volleyball; absent reads as 1. */
    setsPerGame: v.optional(setsPerGameValidator),
    /** When the first pool or bracket game was made, kept through games made again; paid places stop passing on then. */
    firstGameAt: v.optional(v.number()),
    /** When a start date first came that has moved later since; paid places stop passing on then. */
    firstStartAt: v.optional(v.number()),
    /** The start date that was still ahead when one that had already come was saved over it. */
    dueStartDate: v.optional(v.string()),
    /** Absent means none. */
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

  // Written only through `convex/lib/tournamentBracket.ts`. A bye is a round 1 game with one team, already its winner.
  tournamentGames: defineTable({
    tournamentId: v.id('tournaments'),
    /** `bracket` is the winners' bracket, which a single-elimination bracket is entirely. */
    stage: v.union(
      v.literal('bracket'),
      v.literal('losers'),
      v.literal('grandFinal'),
      v.literal('pool'),
    ),
    /** The pool of a `pool` game; absent on a bracket game. */
    pool: v.optional(poolValidator),
    /** From 1, the first round played. */
    round: v.number(),
    /** From 1, top to bottom within the round. */
    slot: v.number(),
    /** Two places, `null` for one not filled yet or a bye. */
    teamIds: v.array(v.union(v.id('teams'), v.null())),
    winnerTeamId: v.optional(v.id('teams')),
    /** The game the winner joins, on `nextSide`; both are absent on the Final. */
    nextGameId: v.optional(v.id('tournamentGames')),
    nextSide: v.optional(v.union(v.literal(0), v.literal(1))),
    /** The game the loser joins, in a double-elimination bracket; absent on a bye, a losers' bracket game, and the grand final. */
    loserNextGameId: v.optional(v.id('tournamentGames')),
    loserNextSide: v.optional(v.union(v.literal(0), v.literal(1))),
    /** The result fields are set and cleared together with `winnerTeamId` of a played game; a bye has none. */
    score: v.optional(scoreValidator),
    /** The team that did not play; `score` then holds the sport's forfeit score. */
    forfeitTeamId: v.optional(v.id('teams')),
    resultEnteredAt: v.optional(v.number()),
    resultEnteredBy: v.optional(v.id('users')),
  }).index('by_tournamentId_and_stage_and_round_and_slot', [
    'tournamentId',
    'stage',
    'round',
    'slot',
  ]),

  // A captain's reported score for a game of their team, one row per team and game. Written by `convex/scoreReports.ts`, and deleted with its game or when the game's teams change by `convex/lib/tournamentBracket.ts`.
  scoreReports: defineTable({
    gameId: v.id('tournamentGames'),
    teamId: v.id('teams'),
    reportedByUserId: v.id('users'),
    /** `a` is the game's first team, as in `tournamentGames.score`. */
    score: scoreValidator,
    /** What a confirm sends back as `expected`, so it acts only on the score the organizer saw. */
    reportedAt: v.number(),
  }).index('by_gameId_and_teamId', ['gameId', 'teamId']),

  // The camp part of a program of type `camp`; `programs` holds its name, slug, sport, status, and locations. Written only by `convex/lib/tenantWrites.ts`.
  camps: defineTable({
    programId: v.id('programs'),
    organizationId: v.id('organizations'),
    /** Whole years, `MIN_CAMP_AGE` to `MAX_CAMP_AGE`, with `minimumAge` no higher than `maximumAge`. */
    minimumAge: v.number(),
    maximumAge: v.number(),
    /** Kept by `insertCampSession` and `deleteCampSession`. */
    sessionCount: v.number(),
    /** The program's `status` and `sport`, kept equal to it by the tenant writers so the date indexes can serve the public lists. */
    status: programStatusValidator,
    sport: sportValidator,
    /** The latest `endDate` of the camp's sessions, `YYYY-MM-DD`; it changes only when a session is added or deleted, never with time. Absent while the camp has no session. */
    lastSessionEndDate: v.optional(v.string()),
    ...copiedFeeFields,
  })
    .index('by_programId', ['programId'])
    // The admin list reads newest first, which the status index below cannot give.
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
    /** Calendar dates (`YYYY-MM-DD`), with `endDate` on or after `startDate` and `registrationDeadline` on or before it. */
    startDate: v.string(),
    endDate: v.string(),
    /** `HH:MM` as stored, in 24-hour time with no time zone; both are set or neither. */
    dailyStartTime: v.optional(v.string()),
    dailyEndTime: v.optional(v.string()),
    /** Whole places, `MIN_CAMP_SESSION_PLACES` to `MAX_CAMP_SESSION_PLACES`. */
    places: v.number(),
    registrationDeadline: v.string(),
    /** The registrations in the session; a session with any cannot be deleted. */
    registeredCount: v.number(),
    /** The `waiting` entries in `campWaitlistEntries`, kept by `convex/lib/campWaitlistWrites.ts`. A session with any takes no new registration. */
    waitlistCount: v.number(),
    /** Absent means none. */
    priceCents: v.optional(v.number()),
  }).index('by_campId_and_startDate', ['campId', 'startDate']),

  // One row per participant in a camp session, written only by `convex/lib/campRegistrationWrites.ts`, which keeps `campSessions.registeredCount`. Deleting the account deletes its rows and frees their places.
  campRegistrations: defineTable({
    sessionId: v.id('campSessions'),
    campId: v.id('camps'),
    organizationId: v.id('organizations'),
    /** The account holder, who is the participant for `self` and the guardian for `minor`. */
    userId: v.id('users'),
    participant: participantValidator,
    /** `self`, or `minor:` and the saved minor's id, so the one-per-participant check is an index read. */
    participantKey: v.string(),
    ageConfirmedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index('by_sessionId_and_userId_and_participantKey', ['sessionId', 'userId', 'participantKey'])
    .index('by_participant_minorId', ['participant.minorId'])
    .index('by_userId', ['userId']),

  // People waiting for a place in a full camp session, written only by `convex/lib/campWaitlistWrites.ts`, which keeps `campSessions.waitlistCount`.
  // A waiting entry holds no place; promotion writes the registration and sets `registrationId`. Deleting the account deletes its rows.
  campWaitlistEntries: defineTable({
    sessionId: v.id('campSessions'),
    campId: v.id('camps'),
    organizationId: v.id('organizations'),
    /** The account holder, who is the participant for `self` and the guardian for `minor`. */
    userId: v.id('users'),
    participant: participantValidator,
    /** As on `campRegistrations`, so the one-per-participant check is an index read. */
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

  // The people who lead a camp or training program. The name is public; `userId` gives that account a coach's access. Written by `convex/programCoaches.ts` and `convex/lib/programCoaches.ts`.
  programCoaches: defineTable({
    organizationId: v.id('organizations'),
    programId: v.id('programs'),
    name: v.string(),
    /** The place in the program's list, from 0. A removal leaves a gap. */
    position: v.number(),
    /** Someone on the organization's staff, on one row of a program at most. Absent for a coach with a name only. */
    userId: v.optional(v.id('users')),
    /** The staff invite that gives the coach access once it is accepted, which moves the link to `userId`. A revoked or expired one gives nothing. */
    inviteId: v.optional(v.id('invites')),
  })
    .index('by_programId_and_position', ['programId', 'position'])
    .index('by_inviteId_and_programId', ['inviteId', 'programId'])
    .index('by_userId_and_organizationId_and_programId', ['userId', 'organizationId', 'programId']),

  // The training part of a program of type `training`; `programs` holds its name, slug, sport, status, and locations. Written only by `convex/lib/tenantWrites.ts`.
  trainings: defineTable({
    programId: v.id('programs'),
    organizationId: v.id('organizations'),
    /** Whole years, `MIN_TRAINING_AGE` to `MAX_TRAINING_AGE`; either bound may be absent, and `minimumAge` is no higher than `maximumAge` when both are set. */
    minimumAge: v.optional(v.number()),
    maximumAge: v.optional(v.number()),
    /** Set once, when the classes are scheduled; `trainingClasses` holds the dated classes it produced. */
    pattern: v.optional(trainingPatternValidator),
    /** The program's `status` and `sport`, kept equal to it by the tenant writers so the date indexes can serve the public lists. */
    status: programStatusValidator,
    sport: sportValidator,
    /** The latest date of the scheduled classes, `YYYY-MM-DD`; it changes only when classes are scheduled, cancelled, or restored, never with time. Absent while no class is scheduled. */
    lastClassDate: v.optional(v.string()),
    /** Absent means none. `classPriceCents` is set only while the pattern allows single-class registration. */
    seriesPriceCents: v.optional(v.number()),
    classPriceCents: v.optional(v.number()),
    ...copiedFeeFields,
  })
    .index('by_programId', ['programId'])
    // The admin list reads newest first, which the status index below cannot give.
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
    /** A calendar date (`YYYY-MM-DD`) on the pattern's weekday. */
    date: v.string(),
    /** `HH:MM` as stored, in 24-hour time with no time zone. */
    startTime: v.string(),
    endTime: v.string(),
    /** Whole places, `MIN_TRAINING_CLASS_PLACES` to `MAX_TRAINING_CLASS_PLACES`. */
    places: v.number(),
    /** The registrations in the class; a class with any cannot be cancelled. */
    registeredCount: v.number(),
    status: trainingClassStatusValidator,
  }).index('by_trainingId_and_date', ['trainingId', 'date']),

  // One row per participant in a training series or in one class, written only by `convex/lib/trainingRegistrationWrites.ts`, which keeps `trainingClasses.registeredCount`. A row without `classId` holds a place in every class of the series.
  // Deleting the account deletes its rows and frees their places.
  trainingRegistrations: defineTable({
    trainingId: v.id('trainings'),
    /** Set for a registration in one class; absent for the series. */
    classId: v.optional(v.id('trainingClasses')),
    organizationId: v.id('organizations'),
    /** The account holder, who is the participant for `self` and the guardian for `minor`. */
    userId: v.id('users'),
    participant: participantValidator,
    /** `self`, or `minor:` and the saved minor's id; for one class, `class:<classId>:` before that. The one-per-participant check is an index read. */
    participantKey: v.string(),
    /** Absent when the program has no age range, which asks no age box. */
    ageConfirmedAt: v.optional(v.number()),
    /** On a series with a price that took the place of paid classes: what comes off the price, fixed when it did. */
    creditCents: v.optional(v.number()),
    /** On a series that took the place of classes for which this person's fee floor was collected, by a payment or a billed fee. */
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
    // `classId` absent reads the series rows and `classId` set reads one class's, so neither count is cut short by rows of the other kind.
    .index('by_trainingId_and_classId', ['trainingId', 'classId']),

  // People waiting for a place in every class of a full training series, written only by `convex/lib/trainingWaitlistWrites.ts`.
  // A waiting entry holds no place; promotion writes the series registration and sets `registrationId`. Deleting the account deletes its rows.
  trainingWaitlistEntries: defineTable({
    trainingId: v.id('trainings'),
    /** Set for a wait for one class; absent for the series. */
    classId: v.optional(v.id('trainingClasses')),
    organizationId: v.id('organizations'),
    /** The account holder, who is the participant for `self` and the guardian for `minor`. */
    userId: v.id('users'),
    participant: participantValidator,
    /** As on `trainingRegistrations`, so the one-per-participant check is an index read. */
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

  // A level an organization names for one sport (a letter class such as "D"), mapped to the
  // standard level that filters use. `nameKey` is `name` trimmed, with inner whitespace collapsed
  // and lower-cased, so names that differ only in case or spacing are one level.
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
    /** The league's players per side when the season was created. */
    playersPerSide: v.number(),
    minimumRosterSize: v.number(),
    status: seasonStatusValidator,
    /** Kept by `convex/lib/rosterWrites.ts`. */
    teamCount: v.number(),
    /** Absent means no limit. */
    maxTeams: v.optional(v.number()),
    /** Absent means no limit; when set it is at least `minimumRosterSize`. */
    maxRosterSize: v.optional(v.number()),
    /** The `waiting` waitlist entries, kept by `convex/lib/rosterWrites.ts`. */
    waitlistCount: v.number(),
    /** Absent means none. A season with neither price is a free season. */
    teamPriceCents: v.optional(v.number()),
    playerPriceCents: v.optional(v.number()),
    ...copiedFeeFields,
    /** The league's sport, which never changes. */
    sport: sportValidator,
    /** The earliest date any game of the season has had while published, written only by `convex/lib/leagueGameWrites.ts`, which only lowers it. Absent until a game is published. */
    earliestPublishedGameDate: v.optional(v.string()),
    /** Absent reads as `DEFAULT_SETS_PER_GAME`; chosen only for beach volleyball. */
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

  // A season's games, written only by `convex/lib/leagueGameWrites.ts`. A published game is public; a draft is the organizers' own.
  leagueGames: defineTable({
    organizationId: v.id('organizations'),
    leagueId: v.id('leagues'),
    seasonId: v.id('seasons'),
    teamAId: v.id('teams'),
    teamBId: v.id('teams'),
    /** A calendar date (`YYYY-MM-DD`). */
    date: v.string(),
    /** `HH:MM` as stored, in 24-hour time with no time zone. */
    startTime: v.string(),
    locationId: v.id('locations'),
    status: leagueGameStatusValidator,
    publishedAt: v.optional(v.number()),
    createdAt: v.number(),
    /** Set and cleared together with the four fields below. `a` is `teamAId`. */
    score: v.optional(scoreValidator),
    /** Absent for a tie. */
    winnerTeamId: v.optional(v.id('teams')),
    /** Set for a forfeit, whose `score` is the sport's forfeit score. */
    forfeitTeamId: v.optional(v.id('teams')),
    /** What a change of the result sends back as `expected`, so it acts only on the result the organizer saw. */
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

  // A captain's reported score for a season's game, one row per team and game. Written only by `convex/lib/leagueGameWrites.ts`, and deleted with its game.
  leagueScoreReports: defineTable({
    organizationId: v.id('organizations'),
    seasonId: v.id('seasons'),
    gameId: v.id('leagueGames'),
    teamId: v.id('teams'),
    reportedByUserId: v.id('users'),
    /** `a` is the game's `teamAId`. */
    score: scoreValidator,
    /** What a confirm sends back as `expected`, so it acts only on the score the organizer saw. */
    reportedAt: v.number(),
  })
    .index('by_gameId_and_teamId', ['gameId', 'teamId'])
    .index('by_seasonId', ['seasonId']),

  // Written only through `convex/lib/statLineWrites.ts`. A line says that the player played in the game.
  // It is kept when the player leaves the roster or the game's result is cleared.
  statLines: defineTable({
    organizationId: v.id('organizations'),
    seasonId: v.id('seasons'),
    gameId: v.id('leagueGames'),
    teamId: v.id('teams'),
    rosterEntryId: v.id('rosterEntries'),
    values: statValuesValidator,
    enteredByUserId: v.id('users'),
    /** The same on all the team's lines of the game. What a save sends back as `expected`, so it replaces only the lines the page showed. */
    enteredAt: v.number(),
  })
    .index('by_gameId_and_teamId', ['gameId', 'teamId'])
    .index('by_rosterEntryId', ['rosterEntryId']),

  // Written only through `convex/lib/rosterWrites.ts`, which keeps `rosterCount` and the parent's `teamCount`.
  // A team has exactly one parent: `leagueId` with `seasonId`, or `tournamentId`.
  // Deleting the captain's account passes the captaincy to the adult rostered longest; a team with none keeps the gone id.
  teams: defineTable({
    organizationId: v.id('organizations'),
    leagueId: v.optional(v.id('leagues')),
    seasonId: v.optional(v.id('seasons')),
    tournamentId: v.optional(v.id('tournaments')),
    name: v.string(),
    // `name` lowercased: names are unique in a season or a tournament ignoring case.
    sortName: v.string(),
    captainUserId: v.id('users'),
    /** The team's `rostered` entries. */
    rosterCount: v.number(),
    /** The team's `pending` invites, expired ones included. */
    pendingInviteCount: v.number(),
    /** Written only through `convex/lib/teamConfirmation.ts`; absent on a team that is not confirmed. */
    confirmedAt: v.optional(v.number()),
    /** The rostered entries whose fee is not paid, written with `confirmedAt`. */
    unpaidEntryCount: v.optional(v.number()),
    createdAt: v.number(),
    /** A tournament team's place in the bracket, 1 being the top seed; absent until an organizer orders the seeds. */
    seed: v.optional(v.number()),
    /** A tournament team's pool, set when an organizer splits a Pools, then bracket tournament into pools. */
    pool: v.optional(poolValidator),
  })
    .index('by_seasonId_and_sortName', ['seasonId', 'sortName'])
    .index('by_tournamentId_and_sortName', ['tournamentId', 'sortName'])
    .index('by_seasonId_and_rosterCount', ['seasonId', 'rosterCount'])
    .index('by_captainUserId', ['captainUserId']),

  // A removed entry keeps its row, with status `removed`, so records that point at it stay valid.
  // Deleting the account deletes its rows, removed ones included.
  rosterEntries: defineTable({
    organizationId: v.id('organizations'),
    /** Set with the team's `seasonId`, or `tournamentId` with the team's. */
    seasonId: v.optional(v.id('seasons')),
    tournamentId: v.optional(v.id('tournaments')),
    teamId: v.id('teams'),
    /** The guardian's, when the entry is a minor's. */
    userId: v.id('users'),
    /** Set only on a minor's entry, which has no account (requirements, Accounts). */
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
    .index('by_userId_and_status', ['userId', 'status']),

  // Written only through `convex/lib/rosterWrites.ts`, which keeps the team's `pendingInviteCount`.
  // A pending invite is not a roster entry.
  teamInvites: defineTable({
    organizationId: v.id('organizations'),
    /** Set with the team's `seasonId`; a tournament team's invite has none, and the team names its tournament. */
    seasonId: v.optional(v.id('seasons')),
    teamId: v.id('teams'),
    /** Trimmed and lowercased, so an address matches whatever its case. */
    email: v.string(),
    // Only the hash is stored, so a database read cannot reveal a usable invite link.
    tokenHash: v.string(),
    expiresAt: v.number(),
    status: inviteStatusValidator,
    invitedByUserId: v.id('users'),
    createdAt: v.number(),
  })
    .index('by_teamId_and_status', ['teamId', 'status'])
    .index('by_teamId_and_email', ['teamId', 'email'])
    .index('by_tokenHash', ['tokenHash']),

  // Written only through `convex/lib/rosterWrites.ts`, which keeps one place per person per season:
  // a free agent is not a roster entry until placement adds one.
  // Deleting the account deletes its rows.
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

  // Written only through `convex/lib/rosterWrites.ts`, which keeps the parent's `waitlistCount`. A waiting entry is not a team or a
  // roster entry, so it carries no fee; promotion turns it into a team. An entry has exactly one parent: `seasonId`, or `tournamentId`.
  // Deleting the account deletes its rows.
  waitlistEntries: defineTable({
    organizationId: v.id('organizations'),
    seasonId: v.optional(v.id('seasons')),
    tournamentId: v.optional(v.id('tournaments')),
    /** The captain. */
    userId: v.id('users'),
    teamName: v.string(),
    // `teamName` lowercased: a team name is unique across the parent's teams and waiting entries.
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

  // An endpoint is an unguessable capability URL only its browser holds, so presenting it is proof
  // enough to move its row to the caller.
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

  // Reused for most of its 12 hours because Apple asks for no more than one new token an hour.
  // Never returned by a public function.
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

  // One row per auth email attempt, keyed on the address's SHA-256 so no address or link is stored.
  // Never returned by a public function.
  authEmailSends: defineTable({
    kind: authEmailKindValidator,
    recipientHash: v.string(),
    status: authEmailSendStatusValidator,
    // Only sends handed to the component count, so refused requests cannot spend the budget or
    // push back an address's next send.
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

  // Written only under IS_TEST, so e2e can read a link without a sender key.
  testEmailOutbox: defineTable({
    kind: authEmailKindValidator,
    to: v.string(),
    url: v.string(),
    createdAt: v.number(),
  }).index('by_to_and_kind', ['to', 'kind']),

  // A user's connected account limit counts the rows they created, whatever the status, so a row is never deleted; the one exception is `testing:resetSchemaBatch`.
  connectedAccounts: defineTable(connectedAccountFields)
    .index('by_organizationId', ['organizationId'])
    .index('by_stripeAccountId', ['stripeAccountId'])
    .index('by_createdByUserId_and_createdAt', ['createdByUserId', 'createdAt']),

  stripeEvents: defineTable(stripeEventFields)
    .index('by_eventId', ['eventId'])
    .index('by_receivedAt', ['receivedAt'])
    .index('by_outcome_and_receivedAt', ['outcome', 'receivedAt']),

  // Written only through `convex/lib/paymentWrites.ts`. At most one pending and one paid payment per team, per roster entry, and per registration.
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

  // Written only through `convex/payments/offline.ts`. At most one per team, per roster entry, per free agent, and per registration, and none beside a pending or paid payment of the same price.
  offlinePayments: defineTable(offlinePaymentFields)
    .index('by_teamId_and_kind', ['teamId', 'kind'])
    .index('by_rosterEntryId', ['rosterEntryId'])
    .index('by_freeAgentId', ['freeAgentId'])
    .index('by_campRegistrationId', ['campRegistrationId'])
    .index('by_trainingRegistrationId', ['trainingRegistrationId']),

  // Written only through `convex/lib/feeAssessmentWrites.ts`. A roster entry with no row has not been assessed.
  // Removing an entry, or deleting the account behind it, keeps its row; while places still pass on, a new free row takes over its place.
  // A free agent who had paid, online or offline, before they were placed takes their place with them instead.
  feeAssessments: defineTable(feeAssessmentFields)
    .index('by_rosterEntryId', ['rosterEntryId'])
    .index('by_paymentId', ['paymentId'])
    .index('by_teamId_and_status', ['teamId', 'status']),

  // The fees no payment carries, which the organization owes. Written only through `convex/lib/feeAssessmentWrites.ts`, and never taken back.
  billedFees: defineTable(billedFeeFields)
    .index('by_rosterEntryId', ['rosterEntryId'])
    .index('by_paymentId', ['paymentId'])
    .index('by_campRegistrationId', ['campRegistrationId'])
    .index('by_trainingRegistrationId', ['trainingRegistrationId'])
    .index('by_groupId', ['groupId']),

  // The fees of one season, tournament, camp, or training program and reason. One `pending` row at most waits for the next platform bill; a bill closes it, and later fees open another.
  billedFeeGroups: defineTable(billedFeeGroupFields)
    .index('by_organizationId_and_status', ['organizationId', 'status'])
    .index('by_seasonId_and_reason_and_status', ['seasonId', 'reason', 'status'])
    .index('by_tournamentId_and_reason_and_status', ['tournamentId', 'reason', 'status'])
    .index('by_campId_and_reason_and_status', ['campId', 'reason', 'status'])
    .index('by_trainingId_and_reason_and_status', ['trainingId', 'reason', 'status'])
    .index('by_platformBillId', ['platformBillId']),

  // Written only through `convex/lib/platformBillWrites.ts`, and never deleted. At most one per organization and period.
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
