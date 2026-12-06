import { Resend } from '@convex-dev/resend';
import { type Infer, v } from 'convex/values';
import { components, internal } from './_generated/api';
import { env, internalMutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import {
  ADDRESS_WINDOW_LIMIT,
  ADDRESS_WINDOW_MS,
  type AuthEmailKind,
  type AuthEmailSendStatus,
  MIN_GAP_MS,
  authEmailKindValidator,
  authEmailMode,
  nextUtcMidnight,
  parseDailyLimit,
  recipientHash,
  utcDay,
} from './lib/authEmail';
import { authEmailContent } from './lib/authEmailTemplates';

// Each delete counts as a read, and the account deletion that calls this does its own reads in the
// same transaction, so a batch stays far below Convex's 4,096-read limit.
export const AUTH_EMAIL_SENDS_DELETE_BATCH = 200;

// The component's default test mode throws for every recipient outside resend.dev.
function sender(apiKey: string): Resend {
  return new Resend(components.resend, { apiKey, testMode: false });
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'error';
}

function dailyLimit(): number {
  const { limit, valid } = parseDailyLimit(env.EMAIL_DAILY_LIMIT);
  if (!valid) {
    console.error(`EMAIL_DAILY_LIMIT is not a whole number of 1 or more; using ${limit}`);
  }
  return limit;
}

async function sentOn(ctx: Pick<QueryCtx, 'db'>, utcDate: string) {
  return ctx.db
    .query('authEmailDailyCounts')
    .withIndex('by_utcDate', (q) => q.eq('utcDate', utcDate))
    .unique();
}

async function isSuppressed(ctx: Pick<QueryCtx, 'db'>, hash: string): Promise<boolean> {
  const row = await ctx.db
    .query('authEmailSuppressions')
    .withIndex('by_recipientHash', (q) => q.eq('recipientHash', hash))
    .first();
  return row !== null;
}

async function isAddressLimited(
  ctx: Pick<QueryCtx, 'db'>,
  hash: string,
  now: number,
): Promise<boolean> {
  const recent = await ctx.db
    .query('authEmailSends')
    .withIndex('by_recipientHash_and_countsTowardLimits_and_createdAt', (q) =>
      q
        .eq('recipientHash', hash)
        .eq('countsTowardLimits', true)
        .gt('createdAt', now - ADDRESS_WINDOW_MS),
    )
    .order('desc')
    .take(ADDRESS_WINDOW_LIMIT);
  if (recent.length >= ADDRESS_WINDOW_LIMIT) return true;
  const latest = recent[0];
  return latest !== undefined && now - latest.createdAt < MIN_GAP_MS;
}

interface EnqueueArgs {
  kind: AuthEmailKind;
  to: string;
  url: string;
}

async function enqueueOrSkip(ctx: MutationCtx, { kind, to, url }: EnqueueArgs): Promise<void> {
  const now = Date.now();
  if (env.IS_TEST === 'true') {
    await ctx.db.insert('testEmailOutbox', { kind, to, url, createdAt: now });
    return;
  }
  const hash = await recipientHash(to);
  const record = async (status: AuthEmailSendStatus, emailId?: string) => {
    await ctx.db.insert('authEmailSends', {
      kind,
      recipientHash: hash,
      status,
      countsTowardLimits: status === 'queued',
      ...(emailId === undefined ? {} : { emailId }),
      createdAt: now,
    });
  };
  const skip = async (status: AuthEmailSendStatus) => {
    console.warn(`auth_email_${status} kind=${kind}`);
    await record(status);
  };

  const apiKey = env.RESEND_API_KEY;
  const from = env.EMAIL_FROM;
  if (!apiKey || !from) {
    console.error(`auth_email_config_missing kind=${kind}`);
    await record('failed_config');
    return;
  }
  if (await isSuppressed(ctx, hash)) return skip('skipped_suppressed');
  if (await isAddressLimited(ctx, hash, now)) return skip('skipped_limited');
  const utcDate = utcDay(now);
  const counter = await sentOn(ctx, utcDate);
  if ((counter?.count ?? 0) >= dailyLimit()) return skip('skipped_capped');

  const replyTo = env.EMAIL_REPLY_TO;
  let emailId: string;
  try {
    emailId = await sender(apiKey).sendEmail(ctx, {
      from,
      to,
      ...authEmailContent(kind, url),
      ...(replyTo ? { replyTo: [replyTo] } : {}),
    });
  } catch (error) {
    // Only the name: a validation message can quote the recipient.
    console.error(`auth_email_failed kind=${kind} error=${errorName(error)}`);
    await record('failed');
    return;
  }
  await record('queued', emailId);
  if (counter) {
    await ctx.db.patch('authEmailDailyCounts', counter._id, { count: counter.count + 1 });
  } else {
    await ctx.db.insert('authEmailDailyCounts', { utcDate, count: 1 });
  }
  console.log(`auth_email_queued kind=${kind} email=${emailId}`);
}

// Better Auth's callbacks await this, and a throw would only become a log line there or, on
// `/send-verification-email`, an error that reveals the account exists.
export const enqueue = internalMutation({
  args: { kind: authEmailKindValidator, to: v.string(), url: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    try {
      await enqueueOrSkip(ctx, args);
    } catch (error) {
      console.error(`auth_email_failed kind=${args.kind} error=${errorName(error)}`);
    }
    return null;
  },
});

const sendingStatusValidator = v.object({
  enabled: v.boolean(),
  paused: v.boolean(),
  resumesAt: v.union(v.number(), v.null()),
});

export type SendingStatus = Infer<typeof sendingStatusValidator>;

// eslint-disable-next-line @convex-dev/require-access-control -- deliberately public: signed-out sign-up and reset screens read it, and it returns global state with no address, user, or count.
export const sendingStatus = query({
  args: {},
  returns: sendingStatusValidator,
  handler: async (ctx): Promise<SendingStatus> => {
    if (authEmailMode(env.AUTH_EMAIL_DISABLED) !== 'enabled') {
      return { enabled: false, paused: false, resumesAt: null };
    }
    const now = Date.now();
    const counter = await sentOn(ctx, utcDay(now));
    const { limit } = parseDailyLimit(env.EMAIL_DAILY_LIMIT);
    const paused = (counter?.count ?? 0) >= limit;
    return { enabled: true, paused, resumesAt: paused ? nextUtcMidnight(now) : null };
  },
});

async function deleteSendsBatch(
  ctx: Pick<MutationCtx, 'db' | 'scheduler'>,
  hash: string,
): Promise<void> {
  const rows = await ctx.db
    .query('authEmailSends')
    .withIndex('by_recipientHash_and_countsTowardLimits_and_createdAt', (q) =>
      q.eq('recipientHash', hash),
    )
    .take(AUTH_EMAIL_SENDS_DELETE_BATCH);
  for (const row of rows) await ctx.db.delete('authEmailSends', row._id);
  if (rows.length === AUTH_EMAIL_SENDS_DELETE_BATCH) {
    await ctx.scheduler.runAfter(0, internal.authEmail.deleteSendsOf, { recipientHash: hash });
  }
}

export async function deleteAuthEmailSends(
  ctx: Pick<MutationCtx, 'db' | 'scheduler'>,
  address: string,
): Promise<void> {
  await deleteSendsBatch(ctx, await recipientHash(address));
}

export const deleteSendsOf = internalMutation({
  args: { recipientHash: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await deleteSendsBatch(ctx, args.recipientHash);
    return null;
  },
});
