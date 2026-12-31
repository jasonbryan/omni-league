import { Resend } from '@convex-dev/resend';
import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from 'vitest';
import { internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import * as authEmail from './authEmail';
import {
  API_KEY,
  DAY,
  HOUR,
  MINUTE,
  NOW,
  OWNER,
  SVIX_ID,
  TO,
  WEBHOOK_SECRET,
  captureLogs,
  deliverEvent,
  emailEvent,
  enqueue,
  runScheduled,
  sendAuthEmail,
  sends,
  setup,
  stubSender,
  suppressions,
  type EventType,
  type Stubs,
  type T,
} from './authEmailTracking.setup';
import crons from './crons';
import { AUTH_EMAIL_SEND_STATUSES, recipientHash, type AuthEmailSendStatus } from './lib/authEmail';

let stubs: Stubs;
let sendSpy: MockInstance<Resend['sendEmail']>;

beforeEach(() => {
  stubs = stubSender();
  sendSpy = vi.spyOn(Resend.prototype, 'sendEmail');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function statuses(rows: readonly Doc<'authEmailSends'>[]): AuthEmailSendStatus[] {
  return rows.map((row) => row.status);
}

async function expectNoPersonalData(t: T, lines: readonly string[]): Promise<void> {
  const markers = [TO, OWNER, await recipientHash(TO), WEBHOOK_SECRET, API_KEY, SVIX_ID];
  for (const line of lines) {
    for (const marker of markers) expect(line).not.toContain(marker);
    expect(line).not.toContain('does not exist');
  }
  for (const row of await sends(t)) {
    for (const marker of [TO, OWNER]) expect(JSON.stringify(row)).not.toContain(marker);
  }
}

describe('onEmailEvent', () => {
  test('an event of a lower rank leaves the row: email.sent after email.delivered stays delivered', async () => {
    const t = setup();
    const { resendId } = await sendAuthEmail(t, stubs);
    await deliverEvent(t, emailEvent('email.delivered', resendId));
    await deliverEvent(t, emailEvent('email.sent', resendId));
    await deliverEvent(t, emailEvent('email.delivery_delayed', resendId));
    expect(statuses(await sends(t))).toEqual(['delivered']);
  });

  test('email.complained after email.delivered gives complained', async () => {
    const t = setup();
    const { resendId } = await sendAuthEmail(t, stubs);
    await deliverEvent(t, emailEvent('email.delivered', resendId));
    await deliverEvent(t, emailEvent('email.complained', resendId));
    expect(statuses(await sends(t))).toEqual(['complained']);
  });

  test('the first of bounced, complained, and failed stays, and a later complaint still suppresses', async () => {
    const t = setup();
    const { resendId } = await sendAuthEmail(t, stubs);
    await deliverEvent(t, emailEvent('email.bounced', resendId, { bounceType: 'Transient' }));
    await deliverEvent(t, emailEvent('email.failed', resendId));
    await deliverEvent(t, emailEvent('email.complained', resendId));
    expect(statuses(await sends(t))).toEqual(['bounced']);
    expect((await suppressions(t)).map((row) => row.reason)).toEqual(['complained']);
  });

  test.each([
    ['Permanent', ['bounced']],
    ['permanent', ['bounced']],
    ['Transient', []],
    ['Undetermined', []],
  ] as const)('a %s bounce sets bounced and suppresses %j', async (bounceType, reasons) => {
    const t = setup();
    const { resendId, row } = await sendAuthEmail(t, stubs);
    await deliverEvent(t, emailEvent('email.bounced', resendId, { bounceType }));
    expect(statuses(await sends(t))).toEqual(['bounced']);
    const rows = await suppressions(t);
    expect(rows.map((suppression) => suppression.reason)).toEqual(reasons);
    for (const suppression of rows) expect(suppression.recipientHash).toBe(row.recipientHash);
  });

  test('a complaint adds the address hash with reason complained, and enqueue then skips it', async () => {
    const t = setup();
    const { resendId } = await sendAuthEmail(t, stubs);
    await deliverEvent(t, emailEvent('email.complained', resendId));
    expect(await suppressions(t)).toEqual([
      expect.objectContaining({ recipientHash: await recipientHash(TO), reason: 'complained' }),
    ]);
    vi.setSystemTime(Date.now() + DAY);
    await enqueue(t);
    expect(statuses(await sends(t))).toEqual(['complained', 'skipped_suppressed']);
  });

  test('the same event delivered twice ends in the same status with one suppression row', async () => {
    const t = setup();
    const { resendId } = await sendAuthEmail(t, stubs);
    const event = emailEvent('email.bounced', resendId);
    await deliverEvent(t, event);
    await deliverEvent(t, event);
    expect(statuses(await sends(t))).toEqual(['bounced']);
    expect(await suppressions(t)).toHaveLength(1);
  });

  test('an event for an email id with no authEmailSends row changes nothing and does not throw', async () => {
    const t = setup();
    const { row, resendId } = await sendAuthEmail(t, stubs);
    await t.run((ctx) => ctx.db.delete('authEmailSends', row._id));
    const response = await deliverEvent(t, emailEvent('email.complained', resendId));
    expect(response.status).toBe(201);
    expect(await sends(t)).toEqual([]);
    expect(await suppressions(t)).toEqual([]);
  });

  test('onEmailEvent itself ignores an unknown email id', async () => {
    const t = setup();
    const { row, resendId } = await sendAuthEmail(t, stubs);
    const emailId = row.emailId ?? '';
    await t.run((ctx) => ctx.db.delete('authEmailSends', row._id));
    const event = emailEvent('email.bounced', resendId) as never;
    await expect(
      t.mutation(internal.authEmail.onEmailEvent, { id: emailId as never, event }),
    ).resolves.toBeNull();
    expect(await suppressions(t)).toEqual([]);
  });

  test.each(['email.opened', 'email.clicked'] as const)(
    '%s changes nothing and does not throw',
    async (type) => {
      const t = setup();
      const { resendId } = await sendAuthEmail(t, stubs);
      const response = await deliverEvent(t, emailEvent(type, resendId));
      expect(response.status).toBe(201);
      expect(statuses(await sends(t))).toEqual(['queued']);
    },
  );

  test.each(['email.bounced', 'email.complained', 'email.failed'] as const)(
    '%s logs one auth_email_<status> line with the kind and email id, and nothing personal',
    async (type) => {
      const t = setup();
      const { row, resendId } = await sendAuthEmail(t, stubs);
      const lines = captureLogs();
      await deliverEvent(t, emailEvent(type, resendId));
      const status = type.slice('email.'.length);
      expect(lines.filter((line) => line.startsWith('auth_email_'))).toEqual([
        `auth_email_${status} kind=reset-password email=${row.emailId}`,
      ]);
      await expectNoPersonalData(t, lines);
    },
  );

  test.each(['email.sent', 'email.delivered', 'email.delivery_delayed'] as const)(
    '%s logs nothing personal',
    async (type: EventType) => {
      const t = setup();
      const { resendId } = await sendAuthEmail(t, stubs);
      const lines = captureLogs();
      await deliverEvent(t, emailEvent(type, resendId));
      await expectNoPersonalData(t, lines);
    },
  );
});

// convex-test never moves a function's clock back past its last commit, so each test only sets
// the time forward.
const DIGEST_TIME = Date.UTC(2026, 11, 7, 0, 15);
const PREVIOUS_DAY = Date.UTC(2026, 11, 6);

async function insertSends(
  t: T,
  status: AuthEmailSendStatus,
  createdAt: number,
  count = 1,
): Promise<void> {
  const hash = await recipientHash(TO);
  await t.run(async (ctx) => {
    for (let index = 0; index < count; index += 1) {
      await ctx.db.insert('authEmailSends', {
        kind: 'verify-email',
        recipientHash: hash,
        status,
        countsTowardLimits: false,
        createdAt,
      });
    }
  });
}

async function setDayCount(t: T, utcDate: string, count: number): Promise<void> {
  await t.run(async (ctx) => {
    const row = await ctx.db
      .query('authEmailDailyCounts')
      .withIndex('by_utcDate', (q) => q.eq('utcDate', utcDate))
      .unique();
    if (row) await ctx.db.patch('authEmailDailyCounts', row._id, { count });
    else await ctx.db.insert('authEmailDailyCounts', { utcDate, count });
  });
}

async function dayCount(t: T, utcDate: string): Promise<number> {
  const row = await t.run((ctx) =>
    ctx.db
      .query('authEmailDailyCounts')
      .withIndex('by_utcDate', (q) => q.eq('utcDate', utcDate))
      .unique(),
  );
  return row?.count ?? 0;
}

interface DigestOptions {
  to: string;
  subject: string;
  text: string;
}

function digestSent(): DigestOptions[] {
  return sendSpy.mock.calls.map((call) => call[1] as unknown as DigestOptions);
}

async function runDigest(t: T, at = DIGEST_TIME): Promise<void> {
  vi.setSystemTime(at);
  await t.mutation(internal.authEmail.dailyDigest, {});
}

describe('sender options', () => {
  test('after a digest send, a signed event for an earlier auth send still reaches onEmailEvent', async () => {
    const t = setup();
    vi.setSystemTime(PREVIOUS_DAY + HOUR);
    const { resendId } = await sendAuthEmail(t, stubs);
    await insertSends(t, 'failed', PREVIOUS_DAY + 2 * HOUR);
    await runDigest(t);
    expect(digestSent()).toHaveLength(2);
    await runScheduled(t);
    await deliverEvent(t, emailEvent('email.delivered', resendId));
    expect(statuses(await sends(t))).toEqual(['delivered', 'failed']);
  });

  test('a permanent bounce for the digest itself changes no row, adds no suppression, and logs no auth_email line', async () => {
    const t = setup();
    await insertSends(t, 'failed', PREVIOUS_DAY + HOUR);
    await runDigest(t);
    await runScheduled(t);
    const digestResendId = stubs.resendIds.at(-1) ?? '';
    const lines = captureLogs();
    const response = await deliverEvent(
      t,
      emailEvent('email.bounced', digestResendId, { to: OWNER, bounceType: 'Permanent' }),
    );
    expect(response.status).toBe(201);
    expect(statuses(await sends(t))).toEqual(['failed']);
    expect(await suppressions(t)).toEqual([]);
    expect(lines.filter((line) => line.startsWith('auth_email_'))).toEqual([]);
    await expectNoPersonalData(t, lines);
  });
});

describe('crons', () => {
  test('run exactly these jobs on these schedules', () => {
    const jobs = Object.values(crons.crons).map(({ name, schedule }) => ({ name, schedule }));
    expect(jobs).toEqual([
      { name: 'ipRateLimits:prune', schedule: { type: 'hourly' } },
      { name: 'push:pruneUnseen', schedule: { type: 'daily', hourUTC: 9, minuteUTC: 17 } },
      { name: 'stripe/events:prune', schedule: { type: 'daily', hourUTC: 9, minuteUTC: 47 } },
      { name: 'programEnds:markEnded', schedule: { type: 'daily', hourUTC: 12, minuteUTC: 1 } },
      { name: 'programAutoArchive:start', schedule: { type: 'daily', hourUTC: 12, minuteUTC: 11 } },
      { name: 'authEmail:reconcile', schedule: { type: 'interval', minutes: 10 } },
      { name: 'authEmail:cleanup', schedule: { type: 'hourly', minuteUTC: 23 } },
      { name: 'authEmail:dailyDigest', schedule: { type: 'daily', hourUTC: 0, minuteUTC: 15 } },
      { name: 'stripe/ownerDigest:send', schedule: { type: 'daily', hourUTC: 0, minuteUTC: 20 } },
      {
        name: 'platformBills:closeBills',
        schedule: { type: 'monthly', day: 1, hourUTC: 6, minuteUTC: 7 },
      },
      { name: 'platformBills:sendDraftBills', schedule: { type: 'hourly', minuteUTC: 41 } },
      { name: 'platformBills:checkUnpaidBills', schedule: { type: 'hourly', minuteUTC: 11 } },
    ]);
  });
});

describe('reconcile', () => {
  async function queuedWithComponentStatus(
    t: T,
    status:
      | 'waiting'
      | 'queued'
      | 'sent'
      | 'delivered'
      | 'delivery_delayed'
      | 'bounced'
      | 'failed'
      | 'cancelled',
    errorMessage?: string,
  ): Promise<Doc<'authEmailSends'>> {
    const row = await enqueue(t);
    if (status !== 'waiting') {
      await t.mutation(t.resend.lib.updateManualEmail, {
        emailId: row.emailId ?? '',
        status,
        ...(errorMessage === undefined ? {} : { errorMessage }),
      });
    }
    return row;
  }

  async function reconcileAt(t: T, at: number): Promise<AuthEmailSendStatus[]> {
    vi.setSystemTime(at);
    await t.mutation(internal.authEmail.reconcile, {});
    return statuses(await sends(t));
  }

  test.each([
    ['failed', 'failed'],
    ['cancelled', 'failed'],
    ['sent', 'sent'],
    ['delivered', 'sent'],
    ['delivery_delayed', 'sent'],
    ['bounced', 'sent'],
    ['waiting', 'queued'],
    ['queued', 'queued'],
  ] as const)(
    'a component status of %s makes a row queued for 20 minutes %s, and a 19-minute row is left',
    async (componentStatus, expected) => {
      const t = setup();
      await queuedWithComponentStatus(t, componentStatus);
      expect(await reconcileAt(t, NOW + 19 * MINUTE)).toEqual(['queued']);
      expect(await reconcileAt(t, NOW + 20 * MINUTE)).toEqual([expected]);
    },
  );

  test('no component row makes it failed', async () => {
    const t = setup();
    const row = await queuedWithComponentStatus(t, 'cancelled');
    await t.mutation(t.resend.lib.cleanupOldEmails, { olderThan: -1 });
    expect(await t.query(t.resend.lib.getStatus, { emailId: row.emailId ?? '' })).toBeNull();
    expect(await reconcileAt(t, NOW + 20 * MINUTE)).toEqual(['failed']);
  });

  test('a failed row logs auth_email_failed with the kind and email id, and neither stores nor logs the error text', async () => {
    const t = setup();
    const row = await queuedWithComponentStatus(t, 'failed', `422 invalid to: ${TO}`);
    const lines = captureLogs();
    expect(await reconcileAt(t, NOW + 20 * MINUTE)).toEqual(['failed']);
    expect(lines).toEqual([`auth_email_failed kind=reset-password email=${row.emailId}`]);
    await expectNoPersonalData(t, lines);
  });

  test('handles at most 100 rows per run, oldest first', async () => {
    const t = setup();
    const first = await queuedWithComponentStatus(t, 'sent');
    await t.run(async (ctx) => {
      const { kind, recipientHash: hash, emailId, countsTowardLimits } = first;
      for (let index = 1; index <= 100; index += 1) {
        await ctx.db.insert('authEmailSends', {
          kind,
          recipientHash: hash,
          emailId,
          countsTowardLimits,
          status: 'queued',
          createdAt: NOW + index,
        });
      }
    });
    const result = await reconcileAt(t, NOW + HOUR);
    expect(result.slice(0, 100)).toEqual(Array<string>(100).fill('sent'));
    expect(result[100]).toBe('queued');
  });

  test('leaves rows in any other status', async () => {
    const t = setup();
    await insertSends(t, 'sent', NOW);
    await insertSends(t, 'skipped_capped', NOW);
    expect(await reconcileAt(t, NOW + HOUR)).toEqual(['sent', 'skipped_capped']);
  });
});

describe('cleanup', () => {
  async function componentEmail(t: T, emailId: string) {
    return t.query(t.resend.lib.get, { emailId });
  }

  async function cleanupAt(t: T, at: number): Promise<void> {
    vi.setSystemTime(at);
    await t.mutation(internal.authEmail.cleanup, {});
    await runScheduled(t);
  }

  test('removes component emails finalized more than 24 hours ago', async () => {
    const t = setup();
    const { row, resendId } = await sendAuthEmail(t, stubs);
    const emailId = row.emailId ?? '';
    await deliverEvent(t, emailEvent('email.delivered', resendId));
    const finalizedAt = (await componentEmail(t, emailId))?.finalizedAt ?? 0;
    await cleanupAt(t, finalizedAt + DAY);
    expect(await componentEmail(t, emailId)).not.toBeNull();
    await cleanupAt(t, finalizedAt + DAY + 1);
    expect(await componentEmail(t, emailId)).toBeNull();
  });

  test('removes component emails created more than 7 days ago that never finished', async () => {
    const t = setup();
    const { row } = await sendAuthEmail(t, stubs);
    const emailId = row.emailId ?? '';
    const createdAt = (await componentEmail(t, emailId))?.createdAt ?? 0;
    await cleanupAt(t, createdAt + 7 * DAY);
    expect(await componentEmail(t, emailId)).not.toBeNull();
    await cleanupAt(t, createdAt + 7 * DAY + 1);
    expect(await componentEmail(t, emailId)).toBeNull();
  });

  test('deletes authEmailSends rows older than 30 days and keeps a row exactly 30 days old', async () => {
    const t = setup();
    const at = NOW + HOUR;
    await insertSends(t, 'delivered', at - 30 * DAY - 1);
    await insertSends(t, 'skipped_limited', at - 30 * DAY);
    await insertSends(t, 'queued', NOW);
    await cleanupAt(t, at);
    expect(statuses(await sends(t))).toEqual(['skipped_limited', 'queued']);
  });

  test('deletes in batches of 500, a full batch scheduling the next', async () => {
    const t = setup();
    await insertSends(t, 'delivered', NOW - 40 * DAY, 501);
    await insertSends(t, 'queued', NOW);
    vi.setSystemTime(NOW);
    await t.mutation(internal.authEmail.cleanup, {});
    expect(await sends(t)).toHaveLength(2);
    await runScheduled(t);
    expect(statuses(await sends(t))).toEqual(['queued']);
  });
});

describe('under IS_TEST', () => {
  test('reconcile, cleanup, and dailyDigest change nothing and send nothing', async () => {
    const t = setup();
    await enqueue(t);
    await insertSends(t, 'failed', PREVIOUS_DAY + HOUR);
    await insertSends(t, 'delivered', NOW - 40 * DAY);
    vi.stubEnv('IS_TEST', 'true');
    sendSpy.mockClear();
    const before = await sends(t);
    vi.setSystemTime(DIGEST_TIME);
    await t.mutation(internal.authEmail.reconcile, {});
    await t.mutation(internal.authEmail.cleanup, {});
    await t.mutation(internal.authEmail.dailyDigest, {});
    expect(await sends(t)).toEqual(before);
    expect(sendSpy).not.toHaveBeenCalled();
    expect(await dayCount(t, '2026-12-07')).toBe(0);
  });
});

describe('dailyDigest', () => {
  test.each(['failed', 'failed_config', 'bounced', 'complained', 'skipped_capped'] as const)(
    'with a %s row on the previous UTC day, sends one counts-only email to OWNER_ALERT_EMAIL',
    async (status) => {
      const t = setup();
      await insertSends(t, status, PREVIOUS_DAY);
      await insertSends(t, 'delivered', PREVIOUS_DAY + HOUR, 3);
      await setDayCount(t, '2026-12-01', 40);
      await setDayCount(t, '2026-12-06', 4);
      const lines = captureLogs();
      await runDigest(t);
      const [digest, ...rest] = digestSent();
      expect(rest).toEqual([]);
      expect(digest?.to).toBe(OWNER);
      expect(digest?.subject).toContain('2026-12-06');
      const text = digest?.text.split('\n') ?? [];
      expect(text).toContain(`${status}: 1`);
      expect(text).toContain('delivered: 3');
      expect(text).toContain('skipped_limited: 0');
      expect(digest?.text).toContain('44 of 3,000');
      const hash = await recipientHash(TO);
      const ids = (await sends(t)).map((row) => row._id);
      for (const marker of [TO, hash, ...ids]) expect(JSON.stringify(digest)).not.toContain(marker);
      expect(lines.filter((line) => line.startsWith('auth_email_'))).toEqual([
        expect.stringMatching(/^auth_email_digest_queued email=\S+$/),
      ]);
      await expectNoPersonalData(t, lines);
    },
  );

  test('counts only the previous UTC day', async () => {
    const t = setup();
    await insertSends(t, 'failed', PREVIOUS_DAY - 1);
    await insertSends(t, 'failed', DIGEST_TIME - 15 * MINUTE);
    await runDigest(t);
    expect(digestSent()).toEqual([]);
    await insertSends(t, 'failed', PREVIOUS_DAY + DAY - 1);
    await runDigest(t);
    expect(digestSent()[0]?.text.split('\n')).toContain('failed: 1');
  });

  test('reads at most 1,000 rows per status and shows a capped count as 1,000 or more', async () => {
    const t = setup();
    await insertSends(t, 'skipped_capped', PREVIOUS_DAY, 1001);
    await insertSends(t, 'failed', PREVIOUS_DAY, 1000);
    await runDigest(t);
    const text = digestSent()[0]?.text.split('\n') ?? [];
    expect(text).toContain('skipped_capped: 1,000 or more');
    expect(text).toContain('failed: 1,000 or more');
  });

  describe('on the first day the month reaches 2,400 sends', () => {
    async function monthBefore(t: T): Promise<void> {
      await setDayCount(t, '2026-11-30', 95);
      for (let day = 1; day <= 5; day += 1) await setDayCount(t, `2026-12-0${day}`, 470);
    }

    test('sends on the crossing day and not the next, with the default limit', async () => {
      const t = setup();
      await monthBefore(t);
      await setDayCount(t, '2026-12-06', 60);
      await runDigest(t);
      expect(digestSent()).toHaveLength(1);
      expect(digestSent()[0]?.text).toContain('2,410 of 3,000');
      await setDayCount(t, '2026-12-07', 10);
      await runDigest(t, DIGEST_TIME + DAY);
      expect(digestSent()).toHaveLength(1);
    });

    test('sends with EMAIL_DAILY_LIMIT at 100, the Free plan', async () => {
      vi.stubEnv('EMAIL_DAILY_LIMIT', '100');
      const t = setup();
      await monthBefore(t);
      await setDayCount(t, '2026-12-06', 50);
      await runDigest(t);
      expect(digestSent()).toHaveLength(1);
    });

    test('does not send the day before', async () => {
      const t = setup();
      await monthBefore(t);
      await setDayCount(t, '2026-12-06', 49);
      await runDigest(t);
      expect(digestSent()).toEqual([]);
    });

    test('does not send with EMAIL_DAILY_LIMIT at 2,000, the Pro plan', async () => {
      vi.stubEnv('EMAIL_DAILY_LIMIT', '2000');
      const t = setup();
      await monthBefore(t);
      await setDayCount(t, '2026-12-06', 60);
      await runDigest(t);
      expect(digestSent()).toEqual([]);
    });
  });

  test('with no digest condition, sends nothing, changes no row, and logs nothing', async () => {
    const t = setup();
    await insertSends(t, 'delivered', PREVIOUS_DAY);
    await insertSends(t, 'skipped_limited', PREVIOUS_DAY);
    const before = await sends(t);
    const lines = captureLogs();
    await runDigest(t);
    expect(digestSent()).toEqual([]);
    expect(await sends(t)).toEqual(before);
    expect(await dayCount(t, '2026-12-07')).toBe(0);
    expect(lines).toEqual([]);
  });

  test('with OWNER_ALERT_EMAIL unset, sends nothing and logs nothing', async () => {
    vi.stubEnv('OWNER_ALERT_EMAIL', undefined);
    vi.stubEnv('RESEND_API_KEY', undefined);
    const t = setup();
    await insertSends(t, 'failed', PREVIOUS_DAY);
    const lines = captureLogs();
    await runDigest(t);
    expect(digestSent()).toEqual([]);
    expect(await dayCount(t, '2026-12-07')).toBe(0);
    expect(lines).toEqual([]);
  });

  test.each(['RESEND_API_KEY', 'EMAIL_FROM'])(
    'with a condition met but %s unset, logs auth_email_config_missing kind=digest and sends nothing',
    async (name) => {
      vi.stubEnv(name, undefined);
      const t = setup();
      await insertSends(t, 'failed', PREVIOUS_DAY);
      const lines = captureLogs();
      await runDigest(t);
      expect(digestSent()).toEqual([]);
      expect(lines).toEqual(['auth_email_config_missing kind=digest']);
      expect(await dayCount(t, '2026-12-07')).toBe(0);
    },
  );

  test('with no condition met and no sender key, logs nothing', async () => {
    vi.stubEnv('RESEND_API_KEY', undefined);
    const t = setup();
    const lines = captureLogs();
    await runDigest(t);
    expect(lines).toEqual([]);
  });

  test('a sent digest adds 1 to today’s count and writes no authEmailSends row', async () => {
    const t = setup();
    await insertSends(t, 'failed', PREVIOUS_DAY);
    await setDayCount(t, '2026-12-07', 3);
    await runDigest(t);
    expect(digestSent()).toHaveLength(1);
    expect(await dayCount(t, '2026-12-07')).toBe(4);
    expect(statuses(await sends(t))).toEqual(['failed']);
  });

  test('with today’s count at EMAIL_DAILY_LIMIT, logs auth_email_digest_skipped_capped and sends nothing', async () => {
    vi.stubEnv('EMAIL_DAILY_LIMIT', '5');
    const t = setup();
    await insertSends(t, 'failed', PREVIOUS_DAY);
    await setDayCount(t, '2026-12-07', 5);
    const lines = captureLogs();
    await runDigest(t);
    expect(digestSent()).toEqual([]);
    expect(lines).toEqual(['auth_email_digest_skipped_capped']);
    expect(await dayCount(t, '2026-12-07')).toBe(5);
  });

  test('a sent digest reaches the Resend API through the component', async () => {
    const t = setup();
    await insertSends(t, 'failed', PREVIOUS_DAY);
    await runDigest(t);
    await runScheduled(t);
    const body = JSON.parse(stubs.fetchMock.mock.calls[0]?.[1]?.body as string) as {
      to: string[];
    }[];
    expect(body.map((email) => email.to)).toEqual([[OWNER]]);
  });
});

describe('health', () => {
  test('counts each status over the last 24 hours and 7 days, with no address, hash, or email id', async () => {
    const t = setup();
    const at = NOW + 2 * HOUR;
    await insertSends(t, 'delivered', at - HOUR, 2);
    await insertSends(t, 'delivered', at - 2 * DAY);
    await insertSends(t, 'bounced', at - DAY);
    await insertSends(t, 'failed', at - 7 * DAY);
    await insertSends(t, 'failed', at - 7 * DAY - 1);
    const { row } = await sendAuthEmail(t, stubs);
    vi.setSystemTime(at);
    const health = await t.query(internal.authEmail.health, {});
    expect(health.map((entry) => entry.status)).toEqual(AUTH_EMAIL_SEND_STATUSES);
    const byStatus = Object.fromEntries(health.map(({ status, ...rest }) => [status, rest]));
    expect(byStatus['delivered']).toEqual({ last24Hours: 2, last7Days: 3, capped: false });
    expect(byStatus['bounced']).toEqual({ last24Hours: 1, last7Days: 1, capped: false });
    expect(byStatus['failed']).toEqual({ last24Hours: 0, last7Days: 1, capped: false });
    expect(byStatus['queued']).toEqual({ last24Hours: 1, last7Days: 1, capped: false });
    expect(byStatus['skipped_capped']).toEqual({ last24Hours: 0, last7Days: 0, capped: false });
    const text = JSON.stringify(health);
    for (const marker of [TO, await recipientHash(TO), row.emailId ?? '-', row._id]) {
      expect(text).not.toContain(marker);
    }
  });

  test('reads at most 1,000 rows per status and reports capped', async () => {
    const t = setup();
    await insertSends(t, 'skipped_limited', NOW - HOUR, 1001);
    vi.setSystemTime(NOW + MINUTE);
    const health = await t.query(internal.authEmail.health, {});
    expect(health.find((entry) => entry.status === 'skipped_limited')).toEqual({
      status: 'skipped_limited',
      last24Hours: 1000,
      last7Days: 1000,
      capped: true,
    });
  });
});

type Registered = Partial<
  Record<'isQuery' | 'isMutation' | 'isAction' | 'isInternal' | 'isPublic' | 'isHttp', boolean>
>;

describe('access', () => {
  test('the tracking functions are internal and sendingStatus stays the only public one', () => {
    const registered = Object.entries(authEmail).filter(
      ([, value]) => typeof value === 'function' && ('isPublic' in value || 'isInternal' in value),
    ) as [string, Registered][];
    expect(registered.filter(([, fn]) => fn.isPublic).map(([name]) => name)).toEqual([
      'sendingStatus',
    ]);
    const internalNames = registered.filter(([, fn]) => fn.isInternal).map(([name]) => name);
    for (const name of [
      'onEmailEvent',
      'reconcile',
      'cleanup',
      'deleteOldSends',
      'dailyDigest',
      'health',
    ]) {
      expect(internalNames).toContain(name);
    }
    expect((authEmail.resendWebhook as Registered).isHttp).toBe(true);
  });
});
