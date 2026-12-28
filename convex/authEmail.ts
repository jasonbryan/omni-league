import { Resend, vOnEmailEventArgs } from '@convex-dev/resend';
import { type Infer, v } from 'convex/values';
import { components, internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import {
  env,
  httpAction,
  internalMutation,
  internalQuery,
  query,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server';
import {
  ADDRESS_WINDOW_LIMIT,
  ADDRESS_WINDOW_MS,
  AUTH_EMAIL_SEND_STATUSES,
  DIGEST_STATUSES,
  FREE_PLAN_MAX_DAILY_LIMIT,
  STATUS_READ_CAP,
  type AuthEmailKind,
  type AuthEmailSuppressionReason,
  authEmailSendStatusValidator,
  type AuthEmailSendStatus,
  MIN_GAP_MS,
  authEmailKindValidator,
  authEmailMode,
  crossesMonthlyWarning,
  eventStatus,
  firstOfMonth,
  isFinalEventStatus,
  nextUtcMidnight,
  outranks,
  parseDailyLimit,
  previousUtcDay,
  recipientHash,
  suppressionReason,
  utcDay,
} from './lib/authEmail';
import {
  type StatusCount,
  authEmailContent,
  authEmailDigestContent,
} from './lib/authEmailTemplates';

// Each delete counts as a read, and the account deletion that calls this does its own reads in the
// same transaction, so a batch stays far below Convex's 4,096-read limit.
export const AUTH_EMAIL_SENDS_DELETE_BATCH = 200;

// The component's default test mode throws for every recipient outside resend.dev. The component
// calls the `onEmailEvent` saved by its latest send, so every send must pass it.
function sender(secrets: { apiKey: string } | { webhookSecret: string }): Resend {
  return new Resend(components.resend, {
    ...secrets,
    testMode: false,
    onEmailEvent: internal.authEmail.onEmailEvent,
  });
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

function isTest(): boolean {
  return env.IS_TEST === 'true';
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

async function countSend(
  ctx: Pick<MutationCtx, 'db'>,
  utcDate: string,
  counter: Doc<'authEmailDailyCounts'> | null,
): Promise<void> {
  if (counter) {
    await ctx.db.patch('authEmailDailyCounts', counter._id, { count: counter.count + 1 });
  } else {
    await ctx.db.insert('authEmailDailyCounts', { utcDate, count: 1 });
  }
}

interface EnqueueArgs {
  kind: AuthEmailKind;
  to: string;
  url: string;
}

async function enqueueOrSkip(ctx: MutationCtx, { kind, to, url }: EnqueueArgs): Promise<void> {
  const now = Date.now();
  if (isTest()) {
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
    emailId = await sender({ apiKey }).sendEmail(ctx, {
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
  await countSend(ctx, utcDate, counter);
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

async function suppress(
  ctx: Pick<MutationCtx, 'db'>,
  hash: string,
  reason: AuthEmailSuppressionReason,
): Promise<void> {
  if (await isSuppressed(ctx, hash)) return;
  await ctx.db.insert('authEmailSuppressions', {
    recipientHash: hash,
    reason,
    createdAt: Date.now(),
  });
}

export const onEmailEvent = internalMutation({
  args: vOnEmailEventArgs,
  returns: v.null(),
  handler: async (ctx, { id, event }) => {
    const status = eventStatus(event.type);
    if (status === null) return null;
    const row = await ctx.db
      .query('authEmailSends')
      .withIndex('by_emailId', (q) => q.eq('emailId', id))
      .first();
    if (row === null) return null;
    const bounceType = event.type === 'email.bounced' ? event.data.bounce.type : undefined;
    const reason = suppressionReason(event.type, bounceType);
    if (reason !== null) await suppress(ctx, row.recipientHash, reason);
    if (outranks(status, row.status)) await ctx.db.patch('authEmailSends', row._id, { status });
    if (isFinalEventStatus(status)) {
      console.warn(`auth_email_${status} kind=${row.kind} email=${id}`);
    }
    return null;
  },
});

export const resendWebhook = httpAction(async (ctx, request) => {
  const webhookSecret = env.RESEND_WEBHOOK_SECRET;
  if (!webhookSecret) return new Response(null, { status: 404 });
  try {
    return await sender({ webhookSecret }).handleResendEventWebhook(ctx, request);
  } catch (error) {
    const name = errorName(error);
    // By name: the class is in `svix`, which the component brings and the project does not import.
    if (name === 'WebhookVerificationError') return new Response(null, { status: 401 });
    console.error(`auth_email_webhook_failed error=${name}`);
    return new Response(null, { status: 500 });
  }
});

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

// The component reports API failures only through its own status, never as a webhook event.
const RECONCILE_AFTER_MS = 20 * MINUTE_MS;
const RECONCILE_BATCH = 100;

type ComponentStatus = NonNullable<Awaited<ReturnType<Resend['status']>>>['status'];

function reconciledStatus(componentStatus: ComponentStatus | null): 'failed' | 'sent' | null {
  switch (componentStatus) {
    case null:
    case 'failed':
    case 'cancelled':
      return 'failed';
    case 'sent':
    case 'delivered':
    case 'delivery_delayed':
    case 'bounced':
      return 'sent';
    case 'waiting':
    case 'queued':
      return null;
  }
}

export const reconcile = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (isTest()) return null;
    const stuck = await ctx.db
      .query('authEmailSends')
      .withIndex('by_status_and_createdAt', (q) =>
        q.eq('status', 'queued').lte('createdAt', Date.now() - RECONCILE_AFTER_MS),
      )
      .take(RECONCILE_BATCH);
    for (const row of stuck) {
      const component =
        row.emailId === undefined
          ? null
          : await ctx.runQuery(components.resend.lib.getStatus, { emailId: row.emailId });
      // Only the status: the component's error message can quote the recipient.
      const status = reconciledStatus(component?.status ?? null);
      if (status === null) continue;
      await ctx.db.patch('authEmailSends', row._id, { status });
      if (status === 'failed') {
        console.warn(`auth_email_failed kind=${row.kind} email=${row.emailId ?? 'none'}`);
      }
    }
    return null;
  },
});

// Bodies hold live verification and reset links, so the component's copy goes after a day.
const COMPONENT_FINALIZED_RETENTION_MS = DAY_MS;
const COMPONENT_ABANDONED_RETENTION_MS = 7 * DAY_MS;
const SENDS_RETENTION_MS = 30 * DAY_MS;
export const OLD_SENDS_DELETE_BATCH = 500;

async function deleteOldSendsBatch(ctx: Pick<MutationCtx, 'db' | 'scheduler'>): Promise<void> {
  const rows = await ctx.db
    .query('authEmailSends')
    .withIndex('by_createdAt', (q) => q.lt('createdAt', Date.now() - SENDS_RETENTION_MS))
    .take(OLD_SENDS_DELETE_BATCH);
  for (const row of rows) await ctx.db.delete('authEmailSends', row._id);
  if (rows.length === OLD_SENDS_DELETE_BATCH) {
    await ctx.scheduler.runAfter(0, internal.authEmail.deleteOldSends, {});
  }
}

export const deleteOldSends = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (isTest()) return null;
    await deleteOldSendsBatch(ctx);
    return null;
  },
});

export const cleanup = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (isTest()) return null;
    await ctx.runMutation(components.resend.lib.cleanupOldEmails, {
      olderThan: COMPONENT_FINALIZED_RETENTION_MS,
    });
    await ctx.runMutation(components.resend.lib.cleanupAbandonedEmails, {
      olderThan: COMPONENT_ABANDONED_RETENTION_MS,
    });
    await deleteOldSendsBatch(ctx);
    return null;
  },
});

async function countCreated(
  ctx: Pick<QueryCtx, 'db'>,
  status: AuthEmailSendStatus,
  from: number,
  to: number,
): Promise<StatusCount> {
  const rows = await ctx.db
    .query('authEmailSends')
    .withIndex('by_status_and_createdAt', (q) =>
      q.eq('status', status).gte('createdAt', from).lt('createdAt', to),
    )
    .take(STATUS_READ_CAP);
  return { status, count: rows.length, capped: rows.length === STATUS_READ_CAP };
}

async function monthToDate(ctx: Pick<QueryCtx, 'db'>, utcDate: string): Promise<number> {
  const days = await ctx.db
    .query('authEmailDailyCounts')
    .withIndex('by_utcDate', (q) => q.gte('utcDate', firstOfMonth(utcDate)).lte('utcDate', utcDate))
    .take(31);
  return days.reduce((sum, day) => sum + day.count, 0);
}

function hasDigestStatus(counts: readonly StatusCount[]): boolean {
  return counts.some(({ status, count }) => count > 0 && DIGEST_STATUSES.includes(status));
}

interface OwnerEmail {
  to: string;
  subject: string;
  text: string;
  limit?: number;
  /** What each log line starts with. */
  logName: string;
  configMissing: string;
}

/** Queues one email to the owner. It uses the daily quota, writes no `authEmailSends` row, and every way it can end is one log line. */
export async function emailOwner(
  ctx: MutationCtx,
  { to, subject, text, limit = dailyLimit(), logName, configMissing }: OwnerEmail,
): Promise<void> {
  const apiKey = env.RESEND_API_KEY;
  const from = env.EMAIL_FROM;
  if (!apiKey || !from) {
    console.error(configMissing);
    return;
  }
  const today = utcDay(Date.now());
  const counter = await sentOn(ctx, today);
  if ((counter?.count ?? 0) >= limit) {
    console.warn(`${logName}_skipped_capped`);
    return;
  }
  let emailId: string;
  try {
    emailId = await sender({ apiKey }).sendEmail(ctx, { from, to, subject, text });
  } catch (error) {
    // Only the name: a validation message can quote the recipient.
    console.error(`${logName}_failed error=${errorName(error)}`);
    return;
  }
  await countSend(ctx, today, counter);
  console.log(`${logName}_queued email=${emailId}`);
}

export const dailyDigest = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (isTest()) return null;
    const to = env.OWNER_ALERT_EMAIL;
    if (!to) return null;
    const now = Date.now();
    const day = previousUtcDay(now);
    const counts: StatusCount[] = [];
    for (const status of AUTH_EMAIL_SEND_STATUSES) {
      counts.push(await countCreated(ctx, status, day.start, day.end));
    }
    const month = await monthToDate(ctx, day.utcDate);
    const limit = dailyLimit();
    const nearMonthlyQuota =
      limit <= FREE_PLAN_MAX_DAILY_LIMIT &&
      crossesMonthlyWarning(month, (await sentOn(ctx, day.utcDate))?.count ?? 0);
    if (!hasDigestStatus(counts) && !nearMonthlyQuota) return null;

    await emailOwner(ctx, {
      to,
      ...authEmailDigestContent({ utcDate: day.utcDate, counts, monthToDate: month }),
      limit,
      logName: 'auth_email_digest',
      configMissing: 'auth_email_config_missing kind=digest',
    });
    return null;
  },
});

const healthValidator = v.array(
  v.object({
    status: authEmailSendStatusValidator,
    last24Hours: v.number(),
    last7Days: v.number(),
    capped: v.boolean(),
  }),
);

export const health = internalQuery({
  args: {},
  returns: healthValidator,
  handler: async (ctx) => {
    const now = Date.now();
    const result = [];
    for (const status of AUTH_EMAIL_SEND_STATUSES) {
      const rows = await ctx.db
        .query('authEmailSends')
        .withIndex('by_status_and_createdAt', (q) =>
          q.eq('status', status).gte('createdAt', now - 7 * DAY_MS),
        )
        .order('desc')
        .take(STATUS_READ_CAP);
      result.push({
        status,
        last24Hours: rows.filter((row) => row.createdAt >= now - DAY_MS).length,
        last7Days: rows.length,
        capped: rows.length === STATUS_READ_CAP,
      });
    }
    return result;
  },
});
