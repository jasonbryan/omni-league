// The only writer of `teams.confirmedAt` and `teams.unpaidEntryCount`.
import { v, type Infer } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { newestTeamPayment, playerPaymentsOfTeam } from './payments';

type ReadCtx = Pick<QueryCtx, 'db'>;
type PricedSeason = Pick<
  Doc<'seasons'>,
  'minimumRosterSize' | 'teamPriceCents' | 'playerPriceCents'
>;

/** `none` for a season with no team price. */
export type TeamPriceState = 'none' | 'due' | 'processing' | 'paid';

export interface TeamRows {
  season: PricedSeason;
  teamPrice: TeamPriceState;
  rosteredEntryIds: readonly Id<'rosterEntries'>[];
  assessments: readonly Pick<Doc<'feeAssessments'>, 'rosterEntryId' | 'status'>[];
  /** The entries whose player price is paid. */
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

/** The places a payment has paid for that nobody has taken; every roster change gives them out first. */
export async function freePrepaidSlots(ctx: ReadCtx, teamId: Id<'teams'>): Promise<number> {
  const assessments = await ctx.db
    .query('feeAssessments')
    .withIndex('by_teamId_and_status', (q) => q.eq('teamId', teamId))
    .collect();
  return assessments.filter(isFreeSlot).length;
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
  return {
    confirmed:
      rosteredEntryIds.length >= season.minimumRosterSize &&
      unpaidEntryCount === 0 &&
      (teamPrice === 'none' || teamPrice === 'paid'),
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

async function teamPriceState(
  ctx: ReadCtx,
  teamId: Id<'teams'>,
  { teamPriceCents }: PricedSeason,
): Promise<TeamPriceState> {
  if (!teamPriceCents) return 'none';
  if ((await newestTeamPayment(ctx, teamId, 'paid')) !== null) return 'paid';
  const pending = await newestTeamPayment(ctx, teamId, 'pending');
  return pending?.checkoutCompletedAt === undefined ? 'due' : 'processing';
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
  const entries = await ctx.db
    .query('rosterEntries')
    .withIndex('by_teamId_and_status', (q) => q.eq('teamId', teamId).eq('status', 'rostered'))
    .collect();
  const assessments = await ctx.db
    .query('feeAssessments')
    .withIndex('by_teamId_and_status', (q) => q.eq('teamId', teamId))
    .collect();
  const { confirmed, unpaidEntryCount } = evaluateTeam({
    season,
    teamPrice: await teamPriceState(ctx, teamId, season),
    rosteredEntryIds: entries.map(({ _id }) => _id),
    assessments,
    paidPlayerPrices: season.playerPriceCents
      ? await playerPaymentsOfTeam(ctx, teamId, 'paid')
      : [],
  });
  if (confirmed === (team.confirmedAt !== undefined) && unpaidEntryCount === team.unpaidEntryCount)
    return;
  await ctx.db.patch('teams', teamId, {
    confirmedAt: confirmed ? (team.confirmedAt ?? Date.now()) : undefined,
    unpaidEntryCount,
  });
}
