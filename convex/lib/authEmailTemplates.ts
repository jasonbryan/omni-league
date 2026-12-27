import {
  type AuthEmailKind,
  type AuthEmailSendStatus,
  RESEND_FREE_MONTHLY_QUOTA,
  STATUS_READ_CAP,
  formatCount,
} from './authEmail';

export interface AuthEmailContent {
  subject: string;
  text: string;
  html: string;
}

interface Wording {
  subject: string;
  lead: string;
  ignore: string;
}

const WORDING: Record<AuthEmailKind, Wording> = {
  'verify-email': {
    subject: 'Confirm your email for Omni League',
    lead: 'Open this link to confirm your email address and finish creating your Omni League account:',
    ignore: 'If you did not create an account, you can ignore this email.',
  },
  'reset-password': {
    subject: 'Reset your Omni League password',
    lead: 'Open this link to choose a new password for your Omni League account:',
    ignore:
      'If you did not ask to reset your password, you can ignore this email. Your password stays the same.',
  },
};

const EXPIRY = 'The link works for 1 hour.';

const HTML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}

export function authEmailContent(kind: AuthEmailKind, url: string): AuthEmailContent {
  const { subject, lead, ignore } = WORDING[kind];
  // The plain-text part is not HTML: an escaped `&amp;` there would break the link's query string.
  const text = `${lead}\n\n${url}\n\n${EXPIRY}\n\n${ignore}\n`;
  const link = escapeHtml(url);
  const html =
    `<!doctype html><html><body>` +
    `<p>${escapeHtml(lead)}</p>` +
    `<p><a href="${link}">${link}</a></p>` +
    `<p>${escapeHtml(EXPIRY)}</p>` +
    `<p>${escapeHtml(ignore)}</p>` +
    `</body></html>`;
  return { subject, text, html };
}

export interface StatusCount {
  status: AuthEmailSendStatus;
  count: number;
  capped: boolean;
}

export interface AuthEmailDigest {
  utcDate: string;
  counts: readonly StatusCount[];
  monthToDate: number;
}

function countText({ count, capped }: StatusCount): string {
  return capped ? `${formatCount(STATUS_READ_CAP)} or more` : formatCount(count);
}

export function authEmailDigestContent({ utcDate, counts, monthToDate }: AuthEmailDigest): {
  subject: string;
  text: string;
} {
  const lines = counts.map((entry) => `${entry.status}: ${countText(entry)}`);
  const text =
    `Verification and password reset email on ${utcDate} (UTC), by status:\n\n` +
    `${lines.join('\n')}\n\n` +
    `Sent this month through ${utcDate}: ${formatCount(monthToDate)} of ` +
    `${formatCount(RESEND_FREE_MONTHLY_QUOTA)} (Resend Free's monthly quota).\n\n` +
    `Run authEmail:health in the Convex dashboard for the last 24 hours and 7 days.\n`;
  return { subject: `Omni League email summary for ${utcDate}`, text };
}
