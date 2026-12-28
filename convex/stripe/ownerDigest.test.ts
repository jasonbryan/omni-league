import { Resend } from '@convex-dev/resend';
import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from 'vitest';
import { internal } from '../_generated/api';
import {
  API_KEY,
  DAY,
  FROM,
  HOUR,
  MINUTE,
  OWNER,
  captureLogs,
  deliverEvent,
  emailEvent,
  restoreStubs,
  runScheduled,
  sendAuthEmail,
  sends,
  setup,
  stubSender,
  type Stubs,
  type T,
} from '../authEmailTracking.setup';
import { stripeEventOutcomeValidator, type StripeEventOutcome } from '../lib/stripeEvents';
import * as ownerDigest from './ownerDigest';

const PREVIOUS_DAY = Date.UTC(2026, 11, 6);
const TODAY = PREVIOUS_DAY + DAY;
const RUN_TIME = TODAY + 20 * MINUTE;
const TODAY_DATE = '2026-12-07';

let stubs: Stubs;
let sendSpy: MockInstance<Resend['sendEmail']>;

beforeEach(() => {
  stubs = stubSender();
  sendSpy = vi.spyOn(Resend.prototype, 'sendEmail');
});
afterEach(restoreStubs);

interface NewEvent {
  type?: string;
  account?: string;
  receivedAt?: number;
}

let sequence = 0;

async function record(
  t: T,
  outcome: StripeEventOutcome,
  {
    type = 'checkout.session.completed',
    account = 'acct_a',
    receivedAt = PREVIOUS_DAY + HOUR,
  }: NewEvent = {},
): Promise<string> {
  const eventId = `evt_${++sequence}`;
  const isPlatform = account === 'platform';
  await t.run((ctx) =>
    ctx.db.insert('stripeEvents', {
      eventId,
      endpoint: isPlatform ? 'platform' : 'connect',
      type,
      ...(!isPlatform && { account }),
      livemode: true,
      outcome,
      receivedAt,
    }),
  );
  return eventId;
}

async function recordMany(t: T, outcome: StripeEventOutcome, count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let index = 0; index < count; index += 1) {
    ids.push(await record(t, outcome, { receivedAt: PREVIOUS_DAY + index * MINUTE }));
  }
  return ids;
}

async function run(t: T, at = RUN_TIME): Promise<void> {
  vi.setSystemTime(at);
  await t.mutation(internal.stripe.ownerDigest.send, {});
}

const setCount = (t: T, count: number) =>
  t.run((ctx) => ctx.db.insert('authEmailDailyCounts', { utcDate: TODAY_DATE, count }));

const counts = (t: T) =>
  t.run(async (ctx) =>
    (await ctx.db.query('authEmailDailyCounts').collect()).map(({ utcDate, count }) => ({
      utcDate,
      count,
    })),
  );

const emails = () =>
  sendSpy.mock.calls.map((call) => call[1] as unknown as { to: string; text: string });

const linesOf = (text = '') => text.trimEnd().split('\n');
const eventLines = (text = '') => linesOf(text).filter((line) => line.includes(', evt_'));

describe('the daily Stripe events email to the owner', () => {
  test('counts and lists the held and the rejected events of the day before, and nothing else of them', async () => {
    const t = setup();
    const late = await record(t, 'owner_review', { receivedAt: PREVIOUS_DAY + 2 * HOUR });
    const mismatch = await record(t, 'rejected_mismatch', {
      type: 'charge.refunded',
      account: 'acct_b',
    });
    const early = await record(t, 'owner_review', {
      type: 'application_fee.refunded',
      account: 'platform',
      receivedAt: PREVIOUS_DAY,
    });
    await record(t, 'applied');

    await run(t);

    expect(emails()).toEqual([
      {
        from: FROM,
        to: OWNER,
        subject: 'Stripe events to review: 2026-12-06',
        text: expect.any(String) as string,
      },
    ]);
    const { text } = emails()[0];
    expect(linesOf(text)).toContain('owner_review: 2');
    expect(linesOf(text)).toContain('rejected_mismatch: 1');
    expect(eventLines(text)).toEqual([
      `00:00 UTC, application_fee.refunded, ${early}, platform`,
      `02:00 UTC, checkout.session.completed, ${late}, acct_a`,
      `01:00 UTC, charge.refunded, ${mismatch}, acct_b`,
    ]);
  });

  test('is not sent for any other outcome, or for an event of another day', async () => {
    const t = setup();
    for (const { value } of stripeEventOutcomeValidator.members) {
      const receivedAt = PREVIOUS_DAY + HOUR;
      if (value === 'owner_review' || value === 'rejected_mismatch') {
        await record(t, value, { receivedAt: receivedAt - DAY });
        await record(t, value, { receivedAt: PREVIOUS_DAY - 1 });
        await record(t, value, { receivedAt: TODAY });
      } else {
        await record(t, value, { receivedAt });
      }
    }
    const lines = captureLogs();

    await run(t);

    expect(emails()).toEqual([]);
    expect(await counts(t)).toEqual([]);
    expect(lines).toEqual([]);
  });

  test('leaves an event of the run day to the next day’s email', async () => {
    const t = setup();
    const last = await record(t, 'owner_review', { receivedAt: TODAY - 1 });
    const next = await record(t, 'owner_review', { receivedAt: TODAY + 5 * MINUTE });

    await run(t);
    await run(t, RUN_TIME + DAY);

    expect(emails().map(({ text }) => eventLines(text))).toEqual([
      [expect.stringContaining(last)],
      [expect.stringContaining(next)],
    ]);
  });

  test('reads no more than 100 events of an outcome', async () => {
    const documentsRead = async (events: number) => {
      const t = setup();
      await recordMany(t, 'owner_review', events);
      vi.setSystemTime(RUN_TIME);
      return t.run(async (ctx) => {
        await ctx.runMutation(internal.stripe.ownerDigest.send, {});
        return (await ctx.meta.getTransactionMetrics()).documentsRead.used;
      });
    };

    const read = await documentsRead(100);
    expect(await documentsRead(99)).toBe(read - 1);
    expect(await documentsRead(101)).toBe(read);
    expect(await documentsRead(120)).toBe(read);
  });

  test('says "100 or more" for a longer list, and lists the 50 oldest', async () => {
    const t = setup();
    const ids = await recordMany(t, 'owner_review', 120);

    await run(t);

    const { text } = emails()[0];
    expect(linesOf(text)).toContain('owner_review: 100 or more');
    expect(eventLines(text).map((line) => line.split(', ')[2])).toEqual(ids.slice(0, 50));
    expect(linesOf(text).at(-1)).toBe('More in the Convex dashboard, table stripeEvents');
  });

  test('lists the events held for review before any number of mismatches', async () => {
    const t = setup();
    await recordMany(t, 'rejected_mismatch', 100);
    const held = [];
    for (let minute = 0; minute < 3; minute += 1) {
      held.push(await record(t, 'owner_review', { receivedAt: TODAY - HOUR + minute * MINUTE }));
    }

    await run(t);

    const listed = eventLines(emails()[0].text);
    expect(listed).toHaveLength(50);
    expect(listed.slice(0, 3).map((line) => line.split(', ')[2])).toEqual(held);
  });

  test.each([
    ['under IS_TEST', () => vi.stubEnv('IS_TEST', 'true')],
    ['with OWNER_ALERT_EMAIL unset', () => vi.stubEnv('OWNER_ALERT_EMAIL', undefined)],
  ])('%s, nothing is read, sent, or written', async (_, change) => {
    change();
    const t = setup();
    await record(t, 'owner_review');
    const lines = captureLogs();

    await run(t);

    expect(emails()).toEqual([]);
    expect(await counts(t)).toEqual([]);
    expect(lines).toEqual([]);

    const { _handler: handler } = ownerDigest.send as unknown as {
      _handler: (ctx: object, args: object) => Promise<null>;
    };
    const query = vi.fn();
    await expect(handler({ db: { query } }, {})).resolves.toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  test.each(['RESEND_API_KEY', 'EMAIL_FROM'])(
    'with an event and %s unset, only says that the setting is missing',
    async (name) => {
      vi.stubEnv(name, undefined);
      const t = setup();
      const lines = captureLogs();
      await run(t);
      expect(lines).toEqual([]);

      await record(t, 'rejected_mismatch');
      await run(t);

      expect(lines).toEqual(['stripe_owner_digest_config_missing']);
      expect(emails()).toEqual([]);
      expect(await counts(t)).toEqual([]);
    },
  );

  test('counts against the daily limit, and logs the email id only', async () => {
    const t = setup();
    await setCount(t, 3);
    await record(t, 'owner_review');
    const lines = captureLogs();

    await run(t);

    expect(emails()).toHaveLength(1);
    expect(await counts(t)).toEqual([{ utcDate: TODAY_DATE, count: 4 }]);
    const ours = lines.filter((line) => line.startsWith('stripe_owner_digest'));
    expect(ours).toEqual([expect.stringMatching(/^stripe_owner_digest_queued email=\S+$/)]);
    for (const secret of [OWNER, API_KEY]) expect(lines.join('\n')).not.toContain(secret);
  });

  test('is skipped at the daily limit', async () => {
    vi.stubEnv('EMAIL_DAILY_LIMIT', '5');
    const t = setup();
    await setCount(t, 5);
    await record(t, 'owner_review');
    const lines = captureLogs();

    await run(t);

    expect(emails()).toEqual([]);
    expect(await counts(t)).toEqual([{ utcDate: TODAY_DATE, count: 5 }]);
    expect(lines).toEqual(['stripe_owner_digest_skipped_capped']);
  });

  test('a send that fails logs the error’s name only, and is not counted', async () => {
    const t = setup();
    await record(t, 'owner_review');
    sendSpy.mockRejectedValueOnce(new TypeError(`Invalid recipient ${OWNER}`));
    const lines = captureLogs();

    await run(t);

    expect(lines).toEqual(['stripe_owner_digest_failed error=TypeError']);
    expect(await counts(t)).toEqual([]);
  });

  test('writes no auth email row, and Resend’s events for an earlier auth email still arrive', async () => {
    const t = setup();
    const { row, resendId } = await sendAuthEmail(t, stubs);
    await record(t, 'owner_review');

    await run(t);
    await runScheduled(t);
    expect(emails().at(-1)?.to).toBe(OWNER);
    expect(await sends(t)).toEqual([row]);

    const response = await deliverEvent(t, emailEvent('email.delivered', resendId));
    expect(response.status).toBe(201);
    expect((await sends(t)).map(({ status }) => status)).toEqual(['delivered']);
  });
});

test('every function of the email is internal', () => {
  const functions = Object.values(ownerDigest) as { isInternal?: boolean; isPublic?: boolean }[];
  expect(functions.map(({ isInternal, isPublic }) => [isInternal, isPublic])).toEqual([
    [true, undefined],
  ]);
});
