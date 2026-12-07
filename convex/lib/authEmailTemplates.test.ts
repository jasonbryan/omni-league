import { describe, expect, test } from 'vitest';
import { authEmailContent, authEmailDigestContent } from './authEmailTemplates';

const URL_WITH_SPECIALS =
  "https://example.convex.site/api/auth/verify-email?token=abc&callbackURL=https://app.example/o'k";

describe('authEmailContent', () => {
  test.each(['verify-email', 'reset-password'] as const)(
    '%s has a subject, and its text and HTML each hold the one link',
    (kind) => {
      const url = 'https://example.convex.site/api/auth/link?token=t0k3n';
      const { subject, text, html } = authEmailContent(kind, url);
      expect(subject).not.toBe('');
      expect(text.split(url)).toHaveLength(2);
      expect(html.match(/<a /g)).toHaveLength(1);
      expect(html).toContain(`href="${url}"`);
    },
  );

  test('the two kinds have different subjects', () => {
    const url = 'https://example.convex.site/x';
    expect(authEmailContent('verify-email', url).subject).not.toBe(
      authEmailContent('reset-password', url).subject,
    );
  });

  test.each(['verify-email', 'reset-password'] as const)(
    "%s escapes & and ' in the href and the visible link, and keeps the plain text unchanged",
    (kind) => {
      const { text, html } = authEmailContent(kind, URL_WITH_SPECIALS);
      const escaped =
        'https://example.convex.site/api/auth/verify-email?token=abc&amp;callbackURL=https://app.example/o&#39;k';
      expect(html).toContain(`href="${escaped}"`);
      expect(html).toContain(`>${escaped}</a>`);
      expect(html).not.toContain(URL_WITH_SPECIALS);
      expect(text).toContain(URL_WITH_SPECIALS);
      expect(text).not.toContain('&amp;');
    },
  );

  test('escapes < > and " so a URL cannot add markup', () => {
    const { html } = authEmailContent('reset-password', 'https://x.example/"><script>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&quot;&gt;&lt;script&gt;');
  });
});

describe('authEmailDigestContent', () => {
  const digest = authEmailDigestContent({
    utcDate: '2026-12-06',
    counts: [
      { status: 'delivered', count: 12, capped: false },
      { status: 'bounced', count: 1, capped: false },
      { status: 'skipped_limited', count: 1000, capped: true },
    ],
    monthToDate: 2400,
  });

  test('the subject names the date', () => {
    expect(digest.subject).toContain('2026-12-06');
  });

  test('lists one line per status with its count, and a capped count as 1,000 or more', () => {
    const lines = digest.text.split('\n');
    expect(lines).toContain('delivered: 12');
    expect(lines).toContain('bounced: 1');
    expect(lines).toContain('skipped_limited: 1,000 or more');
  });

  test('shows the month-to-date count against Resend Free’s 3,000 a month', () => {
    expect(digest.text).toContain('2,400 of 3,000');
  });
});
