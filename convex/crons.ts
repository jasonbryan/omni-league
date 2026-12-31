import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';
import { AUTO_ARCHIVE_RUN } from './lib/autoArchive';
import { BILL_RUN } from './lib/platformBills';

const crons = cronJobs();

crons.hourly('prune expired per-IP limit rows', {}, internal.ipRateLimits.prune, {});

crons.daily(
  'delete push subscriptions unseen for 90 days',
  { hourUTC: 9, minuteUTC: 17 },
  internal.push.pruneUnseen,
  {},
);

crons.daily(
  'delete processed Stripe events older than 90 days',
  { hourUTC: 9, minuteUTC: 47 },
  internal.stripe.events.prune,
  {},
);

// The UTC-12 day turns at 12:00 UTC.
crons.daily(
  'mark programs that ended as no longer current',
  { hourUTC: 12, minuteUTC: 1 },
  internal.programEnds.markEnded,
  {},
);

crons.daily(
  'archive programs that finished more than a week ago',
  AUTO_ARCHIVE_RUN,
  internal.programAutoArchive.start,
  {},
);

crons.interval(
  'mark auth email sends Resend never accepted as failed',
  { minutes: 10 },
  internal.authEmail.reconcile,
  {},
);

crons.hourly(
  'delete old auth email bodies and send records',
  { minuteUTC: 23 },
  internal.authEmail.cleanup,
  {},
);

// After 00:00 UTC, when Resend's daily quota resets and the previous UTC day is complete.
crons.daily(
  'email the owner a summary of failed and skipped auth email',
  { hourUTC: 0, minuteUTC: 15 },
  internal.authEmail.dailyDigest,
  {},
);

crons.daily(
  'email the owner the Stripe events held for review or rejected',
  { hourUTC: 0, minuteUTC: 20 },
  internal.stripe.ownerDigest.send,
  {},
);

crons.monthly(
  'close the platform bills of the month before',
  BILL_RUN,
  internal.platformBills.closeBills,
  {},
);

crons.hourly(
  'send the platform bills Stripe has not finalized',
  { minuteUTC: 41 },
  internal.platformBills.sendDraftBills,
  {},
);

crons.hourly(
  'check with Stripe the platform bills unpaid after their due date',
  { minuteUTC: 11 },
  internal.platformBills.checkUnpaidBills,
  {},
);

export default crons;
