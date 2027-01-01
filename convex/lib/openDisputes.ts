import { type Infer, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { connectedAccountByStripeId } from './connectedAccounts';
import { feeGroupParent } from './feeGroupParent';
import { lookupOnce } from './myRegistrations';

type Ctx = Pick<QueryCtx, 'db'>;

export const OPEN_DISPUTES_LISTED = 50;
export const OPEN_DISPUTES_READ = 100;

const openDisputeValidator = v.object({
  paymentId: v.id('payments'),
  name: v.string(),
  details: v.array(v.string()),
  amountCents: v.number(),
  needsResponse: v.boolean(),
  respondBy: v.optional(v.number()),
  disconnected: v.optional(v.literal(true)),
});

export const openDisputesValidator = v.object({
  disputes: v.array(openDisputeValidator),
  capped: v.boolean(),
});

export type OpenDisputes = Infer<typeof openDisputesValidator>;

interface Disputed {
  payment: Doc<'payments'>;
  disconnected: boolean;
}

async function readOpenDisputes(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<Disputed[]> {
  const payments = await ctx.db
    .query('payments')
    .withIndex('by_organizationId_and_disputeStatus_and_disputeEvidenceDueBy', (q) =>
      q.eq('organizationId', organizationId).eq('disputeStatus', 'open'),
    )
    .take(OPEN_DISPUTES_READ + 1);
  const accountOf = lookupOnce((id: string) => connectedAccountByStripeId(ctx, id));
  const disputes: Disputed[] = [];
  for (const payment of payments) {
    const account = await accountOf(payment.stripeAccountId);
    disputes.push({ payment, disconnected: account?.status === 'disconnected' });
  }
  return disputes;
}

function isWaiting({ payment, disconnected }: Disputed, now: number): boolean {
  if (!disconnected) return true;
  const { disputeNeedsResponse, disputeEvidenceDueBy } = payment;
  return disputeNeedsResponse === true && (disputeEvidenceDueBy ?? 0) > now;
}

export async function countOpenDisputes(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<{ total: number; capped: boolean }> {
  const read = await readOpenDisputes(ctx, organizationId);
  const now = Date.now();
  return {
    total: read.slice(0, OPEN_DISPUTES_READ).filter((each) => isWaiting(each, now)).length,
    capped: read.length > OPEN_DISPUTES_READ,
  };
}

export async function listOpenDisputes(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<OpenDisputes> {
  const read = await readOpenDisputes(ctx, organizationId);
  const now = Date.now();
  const urgency = (each: Disputed) => {
    if (!isWaiting(each, now)) return 2;
    return each.payment.disputeNeedsResponse ? 0 : 1;
  };
  const listed = read.sort((a, b) => urgency(a) - urgency(b)).slice(0, OPEN_DISPUTES_LISTED);
  return {
    disputes: await Promise.all(listed.map((each) => openDisputeOf(ctx, each))),
    capped: read.length > OPEN_DISPUTES_LISTED,
  };
}

async function openDisputeOf(
  ctx: Ctx,
  { payment, disconnected }: Disputed,
): Promise<OpenDisputes['disputes'][number]> {
  const { disputeEvidenceDueBy: respondBy } = payment;
  return {
    paymentId: payment._id,
    ...(await paidFor(ctx, payment)),
    amountCents: payment.disputeAmount ?? payment.amount,
    needsResponse: payment.disputeNeedsResponse === true,
    ...(respondBy !== undefined && { respondBy }),
    ...(disconnected && { disconnected }),
  };
}

interface PaidFor {
  name: string;
  details: string[];
}

async function paidFor(ctx: Ctx, payment: Doc<'payments'>): Promise<PaidFor> {
  if (payment.kind === 'registration') {
    const registrant = (await registrantName(ctx, payment)) ?? 'removed registrant';
    return { name: payment.checkoutLineItems[0].name, details: [`Registration: ${registrant}`] };
  }
  const where = await whereItPlays(ctx, payment);
  if (payment.kind === 'team') {
    return { name: await teamName(ctx, payment.teamId), details: [...where, 'Team price'] };
  }
  const player = (await playerName(ctx, payment)) ?? 'removed player';
  return {
    name: payment.teamId === undefined ? 'Free agent' : await teamName(ctx, payment.teamId),
    details: [...where, `Player price: ${player}`],
  };
}

async function teamName(ctx: Ctx, teamId: Id<'teams'> | undefined): Promise<string> {
  const team = teamId && (await ctx.db.get('teams', teamId));
  return team?.name ?? 'Removed team';
}

async function whereItPlays(
  ctx: Ctx,
  { seasonId, tournamentId }: Doc<'payments'>,
): Promise<string[]> {
  const parent = await feeGroupParent(ctx, { seasonId, tournamentId });
  const named = parent.kind === 'season' ? [parent.league, parent.season] : [parent.program];
  return named.flatMap((row) => row?.name ?? []);
}

async function playerName(
  ctx: Ctx,
  { rosterEntryId, freeAgentId }: Doc<'payments'>,
): Promise<string | null> {
  if (rosterEntryId !== undefined) {
    const entry = await ctx.db.get('rosterEntries', rosterEntryId);
    return entry && (entry.minorName ?? (await userName(ctx, entry.userId)));
  }
  const freeAgent = freeAgentId && (await ctx.db.get('freeAgents', freeAgentId));
  return freeAgent ? userName(ctx, freeAgent.userId) : null;
}

async function registrantName(ctx: Ctx, payment: Doc<'payments'>): Promise<string | null> {
  const { campRegistrationId, trainingRegistrationId, creditedToRegistrationId } = payment;
  const registration =
    (campRegistrationId && (await ctx.db.get('campRegistrations', campRegistrationId))) ??
    (trainingRegistrationId &&
      (await ctx.db.get('trainingRegistrations', trainingRegistrationId))) ??
    (creditedToRegistrationId &&
      (await ctx.db.get('trainingRegistrations', creditedToRegistrationId)));
  if (!registration) return null;
  const { participant, userId } = registration;
  return participant.kind === 'minor' ? participant.minorName : userName(ctx, userId);
}

async function userName(ctx: Ctx, userId: Id<'users'>): Promise<string | null> {
  return (await ctx.db.get('users', userId))?.name ?? null;
}
