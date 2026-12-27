import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { fetchRawHtml } from './support/raw-html';
import { seedTenant, type Tenant } from './support/tenant';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const PUBLIC_PAGE_CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';
/** Netlify removes the spaces after the commas. */
const noSpaces = (value: string | undefined) => value?.replace(/\s+/g, '');

const COURTS = { name: 'Sand Courts', address: '1 Beach Rd, Corpus Christi, TX 78401' };

/**
 * The list is global and ordered by name, so the tests that count pages seed seven organizations whose names start with a digit,
 * which sorts before every other name, and only the desktop project does it. The digits fall with the clock, so a retry's batch
 * (the serial group runs again as a whole) sorts before the batch of the failed attempt.
 */
const BATCH = String(9_999_999_999_999 - Date.now()).padStart(13, '0');
const PREFIX = `${BATCH} Browse`;
const WORDS = ['echo', 'Delta', 'charlie', 'Bravo', 'alpha', 'Foxtrot', 'Golf'];
const SORTED_WORDS = ['alpha', 'Bravo', 'charlie', 'Delta', 'echo', 'Foxtrot', 'Golf'];

const SPORTS_BY_WORD: Record<string, 'beachVolleyball' | 'soccer' | 'softball'> = {
  alpha: 'softball',
};

interface Seeded {
  byWord: Map<string, Tenant>;
  draftsOnly: Tenant;
  noLeagues: Tenant;
}

let seeded: Seeded;

async function seedSeven(): Promise<Seeded> {
  const byWord = new Map<string, Tenant>();
  for (const word of WORDS) {
    byWord.set(
      word,
      await seedTenant({
        name: `${PREFIX} ${word}`,
        ...(word === 'alpha' && { cityState: 'Austin, TX' }),
        locations: [COURTS],
        leagues: [
          {
            name: 'Coed League',
            sport: SPORTS_BY_WORD[word] ?? 'soccer',
            locations: [COURTS.name],
          },
        ],
      }),
    );
  }
  const draftsOnly = await seedTenant({
    name: `${PREFIX} Drafts`,
    locations: [COURTS],
    leagues: [{ name: 'Draft League', sport: 'soccer', locations: [COURTS.name], status: 'draft' }],
  });
  const noLeagues = await seedTenant({ name: `${PREFIX} Empty` });
  return { byWord, draftsOnly, noLeagues };
}

const nameOf = (word: string) => seeded.byWord.get(word)!.name;

function organizationsSection(html: string): string {
  return (
    /<section\b[^>]*aria-labelledby="organizations-heading"[^>]*>([\s\S]*?)<\/section>/.exec(
      html,
    )?.[1] ?? ''
  );
}

function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function listedNames(html: string): string[] {
  return [...organizationsSection(html).matchAll(/<h3\b[^>]*>\s*<a\b[^>]*>([^<]*)<\/a>/g)].map(
    ([, name]) => name.trim(),
  );
}

function canonicals(html: string): string[] {
  return [...html.matchAll(/<link\b[^>]*\brel="canonical"[^>]*>/g)].map(
    ([tag]) => /\bhref="([^"]*)"/.exec(tag)?.[1] ?? '',
  );
}

test.describe('find a program: the organizations list', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    seeded = await seedSeven();
  });

  test('/programs without JavaScript lists the organizations with a published league by name ignoring case, with their sports and City, state', async ({
    request,
  }) => {
    const response = await fetchRawHtml(request, '/programs');
    expect(response.status).toBe(200);
    expect(noSpaces(response.headers['cache-control'])).toBe(noSpaces(PUBLIC_PAGE_CACHE));
    expect(response.headers['location']).toBeUndefined();
    expect(listedNames(response.html)).toEqual(SORTED_WORDS.slice(0, 5).map(nameOf));
    expect(response.html).toMatch(
      /<h2\b[^>]*id="organizations-heading"[^>]*>\s*Organizations\s*<\/h2>/,
    );

    const section = organizationsSection(response.html);
    const alpha = plainText(section.split('</li>').find((row) => row.includes(nameOf('alpha')))!);
    expect(alpha).toContain('Softball · Austin, TX');
    const bravo = plainText(section.split('</li>').find((row) => row.includes(nameOf('Bravo')))!);
    expect(bravo).toContain('Soccer');
    expect(bravo).not.toContain('·');
    expect(response.html).toContain(`href="${seeded.byWord.get('alpha')!.path}"`);
    expect(response.html).not.toContain(seeded.draftsOnly.name);
    expect(response.html).not.toContain(seeded.noLeagues.name);
    expect(canonicals(response.html)).toHaveLength(1);
    expect(canonicals(response.html)[0].endsWith('/programs')).toBe(true);
  });
});
