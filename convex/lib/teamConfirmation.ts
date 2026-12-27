// The only writer of `teams.confirmedAt` and `teams.unpaidEntryCount`, and the one place that says which players are active.
import { v, type Infer } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import {
  offlinePlayerPayment,
  offlinePlayerPaymentsOfTeam,
  offlineTeamPayment,
} from './offlinePayments';
import { newestPlayerPayment, newestTeamPayment, playerPaymentsOfTeam } from './payments';

type ReadCtx = Pick<QueryCtx, 'db'>;
type PricedSeason = Pick<
  Doc<'seasons'>,
  'minimumRosterSize' | 'teamPriceCents' | 'playerPriceCents'
>;

/** An organizer may mark a `due` price paid offline. */
export type PriceState = 'due' | 'processing' | 'paid' | 'paid_offline';

/** `none` for a season or tournament with no team price. */
export type TeamPriceState = 'none' | PriceState;

export interface TeamRows {
  season: PricedSeason;
  teamPrice: TeamPriceState;
  rosteredEntryIds: readonly Id<'rosterEntries'>[];
  assessments: readonly Pick<Doc<'feeAssessments'>, 'rosterEntryId' | 'status'>[];
  /** The entries whose player price is paid, online or offline. */
  paidPlayerPrices: readonly Pick<Doc<'payments'>, 'rosterEntryId'>[];
}

export interface TeamEvaluation {
  confirmed: boolean;
  unpaidEntryCount: number;
}

export function isPaidAssessment({ status }: Pick<Doc<'feeAssessments'>, 'status'>): boolean {
  return status === 'carried' || status === 'prepaid_slot' || status === 'billed';
}

export function isFreeSlot(
  assessment: Pick<Doc<'feeAssessments'>, 'rosterEntryId' | 'status'>,
): boolean {
  return assessment.rosterEntryId === undefined && isPaidAssessment(assessment);
}

export function assessmentsOf(ctx: ReadCtx, teamId: Id<'teams'>): Promise<Doc<'feeAssessments'>[]> {
  return ctx.db
    .query('feeAssessments')
    .withIndex('by_teamId_and_status', (q) => q.eq('teamId', teamId))
    .collect();
}

export function rosteredEntriesOf(
  ctx: ReadCtx,
  teamId: Id<'teams'>,
): Promise<Doc<'rosterEntries'>[]> {
  return ctx.db
    .query('rosterEntries')
    .withIndex('by_teamId_and_status', (q) => q.eq('teamId', teamId).eq('status', 'rostered'))
    .collect();
}

/** The places already paid for that nobody has taken; every roster change gives them out first. */
export async function freePrepaidSlots(ctx: ReadCtx, teamId: Id<'teams'>): Promise<number> {
  return (await assessmentsOf(ctx, teamId)).filter(isFreeSlot).length;
}

/** Only an active player may appear in a score report or a stat line. */
export function isEntryActive(
  { status }: Pick<Doc<'rosterEntries'>, 'status'>,
  assessment: Pick<Doc<'feeAssessments'>, 'status'> | null | undefined,
): boolean {
  return status === 'rostered' && assessment != null && isPaidAssessment(assessment);
}

/** A tournament has no per-player fee yet, so all of its team's rostered players are active. */
export async function activeRosterEntryIds(
  ctx: ReadCtx,
  { _id: teamId, seasonId }: Pick<Doc<'teams'>, '_id' | 'seasonId'>,
): Promise<Set<Id<'rosterEntries'>>> {
  const entries = await rosteredEntriesOf(ctx, teamId);
  if (seasonId === undefined) return new Set(entries.map(({ _id }) => _id));
  const byEntry = new Map(
    (await assessmentsOf(ctx, teamId)).map((row) => [row.rosterEntryId, row]),
  );
  return new Set(
    entries.filter((entry) => isEntryActive(entry, byEntry.get(entry._id))).map(({ _id }) => _id),
  );
}

export function evaluateTeam({
  season,
  teamPrice,
  rosteredEntryIds,
  assessments,
  paidPlayerPrices,
}: TeamRows): TeamEvaluation {
  const feePaid = new Set(assessments.filter(isPaidAssessment).map((row) => row.rosterEntryId));
  const pricePaid = new Set(paidPlayerPrices.map((row) => row.rosterEntryId));
  // An assessment covers the platform's fee, which a team payment can pay, never the player price.
  const isPaid = (entryId: Id<'rosterEntries'>) =>
    feePaid.has(entryId) && (!season.playerPriceCents || pricePaid.has(entryId));
  const unpaidEntryCount = rosteredEntryIds.filter((entryId) => !isPaid(entryId)).length;
  const teamPriceDue = teamPrice === 'due' || teamPrice === 'processing';
  return {
    confirmed:
      rosteredEntryIds.length >= season.minimumRosterSize &&
      unpaidEntryCount === 0 &&
      !teamPriceDue,
    unpaidEntryCount,
  };
}

const reasonValidator = v.object({
  kind: v.union(
    v.literal('players'),
    v.literal('team_price_due'),
    v.literal('team_price_processing'),
    v.literal('fees'),
  ),
  /** What the page shows, so a page from before a new kind still shows its reason. */
  text: v.string(),
});

export type ConfirmationReason = Infer<typeof reasonValidator>;

export const confirmationFields = {
  confirmed: v.boolean(),
  /** Why the team is not confirmed, the next thing to do first; empty for a confirmed team. */
  reasons: v.array(reasonValidator),
};

export interface TeamConfirmation {
  confirmed: boolean;
  reasons: ConfirmationReason[];
}

const players = (count: number) => `${count} ${count === 1 ? 'player' : 'players'}`;

export function teamConfirmationReasons(
  team: Pick<Doc<'teams'>, 'confirmedAt' | 'unpaidEntryCount' | 'rosterCount'>,
  { minimumRosterSize }: Pick<PricedSeason, 'minimumRosterSize'>,
  teamPrice: TeamPriceState,
): ConfirmationReason[] {
  if (team.confirmedAt !== undefined) return [];
  const reasons: ConfirmationReason[] = [];
  const missing = minimumRosterSize - team.rosterCount;
  if (missing > 0) {
    reasons.push({
      kind: 'players',
      text: `Needs ${missing} more ${missing === 1 ? 'player' : 'players'}`,
    });
  }
  const unpaid = team.unpaidEntryCount ?? team.rosterCount;
  if (teamPrice === 'due') {
    reasons.push({ kind: 'team_price_due', text: 'Team price due' });
  } else if (teamPrice === 'processing') {
    reasons.push({ kind: 'team_price_processing', text: 'Team price processing' });
  } else if (unpaid > 0) {
    reasons.push({
      kind: 'fees',
      text: `${unpaid === 1 ? 'Fee' : 'Fees'} due for ${players(unpaid)}`,
    });
  }
  return reasons;
}

export type PricePaid = 'checkout' | 'offline';

/** The one answer to whether a team price is paid, and how; `null` while it is not. */
export async function teamPricePaid(ctx: ReadCtx, teamId: Id<'teams'>): Promise<PricePaid | null> {
  if ((await newestTeamPayment(ctx, teamId, 'paid')) !== null) return 'checkout';
  return (await offlineTeamPayment(ctx, teamId)) === null ? null : 'offline';
}

/** As `teamPricePaid`, for the player price of one entry. */
export async function playerPricePaid(
  ctx: ReadCtx,
  rosterEntryId: Id<'rosterEntries'>,
): Promise<PricePaid | null> {
  if ((await newestPlayerPayment(ctx, rosterEntryId, 'paid')) !== null) return 'checkout';
  return (await offlinePlayerPayment(ctx, rosterEntryId)) === null ? null : 'offline';
}

/** The one rule for the state of a price, from how it was paid and its open payment. */
export function priceState(
  paid: PricePaid | null,
  pending: Pick<Doc<'payments'>, 'checkoutCompletedAt'> | null,
): PriceState {
  if (paid !== null) return paid === 'offline' ? 'paid_offline' : 'paid';
  return pending?.checkoutCompletedAt === undefined ? 'due' : 'processing';
}

/** The `priceState` of the player price of any entry of the team, from one read of the team's payments. */
export async function playerPriceStates(
  ctx: ReadCtx,
  teamId: Id<'teams'>,
): Promise<(rosterEntryId: Id<'rosterEntries'>) => PriceState> {
  const [paid, pending, offline] = await Promise.all([
    playerPaymentsOfTeam(ctx, teamId, 'paid'),
    playerPaymentsOfTeam(ctx, teamId, 'pending'),
    offlinePlayerPaymentsOfTeam(ctx, teamId),
  ]);
  const paidAs = new Map([
    ...offline.map(({ rosterEntryId }) => [rosterEntryId, 'offline'] as const),
    ...paid.map(({ rosterEntryId }) => [rosterEntryId, 'checkout'] as const),
  ]);
  const pendingOf = new Map(pending.map((payment) => [payment.rosterEntryId, payment]));
  return (rosterEntryId) =>
    priceState(paidAs.get(rosterEntryId) ?? null, pendingOf.get(rosterEntryId) ?? null);
}

/** With no player price to pay, a player added past the places the team has paid for is billed to the organization. */
export async function billsLateAdditions(
  ctx: ReadCtx,
  teamId: Id<'teams'>,
  { teamPriceCents, playerPriceCents }: PricedSeason,
): Promise<boolean> {
  return !!teamPriceCents && !playerPriceCents && (await teamPricePaid(ctx, teamId)) !== null;
}

/** Whether adding this many players would bill the organization for at least one late addition. */
export async function newEntriesBilledAsLateAdditions(
  ctx: ReadCtx,
  team: Doc<'teams'>,
  newEntryCount: number,
): Promise<boolean> {
  const found = await seasonTeam(ctx, team._id);
  if (!found || !(await billsLateAdditions(ctx, team._id, found.season))) return false;
  return (await freePrepaidSlots(ctx, team._id)) < newEntryCount;
}

export async function teamPriceState(
  ctx: ReadCtx,
  teamId: Id<'teams'>,
  { teamPriceCents }: Pick<PricedSeason, 'teamPriceCents'>,
): Promise<TeamPriceState> {
  if (!teamPriceCents) return 'none';
  return priceState(
    await teamPricePaid(ctx, teamId),
    await newestTeamPayment(ctx, teamId, 'pending'),
  );
}

/** Reads the stored state, so a page never works out for itself whether a team is confirmed. */
export async function teamConfirmation(
  ctx: ReadCtx,
  team: Doc<'teams'>,
  season: Doc<'seasons'>,
): Promise<TeamConfirmation> {
  if (team.confirmedAt !== undefined) return { confirmed: true, reasons: [] };
  const teamPrice = await teamPriceState(ctx, team._id, season);
  return { confirmed: false, reasons: teamConfirmationReasons(team, season, teamPrice) };
}

/** `null` for a tournament team, and for a gone team or season. */
export async function seasonTeam(
  ctx: ReadCtx,
  teamId: Id<'teams'>,
): Promise<{ team: Doc<'teams'>; season: Doc<'seasons'> } | null> {
  const team = await ctx.db.get('teams', teamId);
  const season = team?.seasonId ? await ctx.db.get('seasons', team.seasonId) : null;
  return team && season && { team, season };
}

export async function writeTeamConfirmation(
  ctx: Pick<MutationCtx, 'db'>,
  { team, season }: { team: Doc<'teams'>; season: Doc<'seasons'> },
): Promise<void> {
  const teamId = team._id;
  const entries = await rosteredEntriesOf(ctx, teamId);
  const assessments = await assessmentsOf(ctx, teamId);
  const { confirmed, unpaidEntryCount } = evaluateTeam({
    season,
    teamPrice: await teamPriceState(ctx, teamId, season),
    rosteredEntryIds: entries.map(({ _id }) => _id),
    assessments,
    paidPlayerPrices: season.playerPriceCents
      ? [
          ...(await playerPaymentsOfTeam(ctx, teamId, 'paid')),
          ...(await offlinePlayerPaymentsOfTeam(ctx, teamId)),
        ]
      : [],
  });
  if (confirmed === (team.confirmedAt !== undefined) && unpaidEntryCount === team.unpaidEntryCount)
    return;
  await ctx.db.patch('teams', teamId, {
    confirmedAt: confirmed ? (team.confirmedAt ?? Date.now()) : undefined,
    unpaidEntryCount,
  });
}
