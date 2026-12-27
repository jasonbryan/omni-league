import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { fetchRawHtml } from './support/raw-html';
import { seedTenant, type LeagueSeed } from './support/tenant';

const PUBLIC_PAGE_CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';
const ORIGIN = new URL(baseURL).origin;

const BAYSIDE = {
  name: 'Bayside Athletic Complex',
  address: '4410 Gullwing Commons Dr, Corpus Christi, TX 78412',
};
const FLOUR_BLUFF = {
  name: 'Flour Bluff Softball Park',
  address: '2001 Bluff Diamond Rd, Corpus Christi, TX 78418',
};
const NORTH_BEACH = {
  name: 'North Beach Sand Courts',
  address: '3500 Sandcourt Ln, Corpus Christi, TX 78402',
};

const GULF_COAST_LEAGUES: LeagueSeed[] = [
  { name: 'Coed 7v7 Rec', sport: 'soccer', locations: [BAYSIDE.name] },
  { name: 'Men Over-30 11v11', sport: 'soccer', locations: [BAYSIDE.name] },
  { name: 'Sunday Reverse Coed 4s', sport: 'beachVolleyball', locations: [NORTH_BEACH.name] },
  { name: 'Thursday Night Coed 2s', sport: 'beachVolleyball', locations: [NORTH_BEACH.name] },
  {
    name: 'Wednesday Coed Slow-Pitch',
    sport: 'softball',
    locations: [FLOUR_BLUFF.name, BAYSIDE.name],
  },
];

interface Target {
  name: string;
  path: string;
}

/**
 * The demo organization on a preview, and on a local run a tenant with the same five leagues in three sports, so the
 * expected chips are the same in both.
 */
async function threeSports(): Promise<Target> {
  if (remoteBaseUrl !== undefined) {
    return { name: 'Gulf Coast Sport & Social', path: '/organizations/gulf-coast-sport-social' };
  }
  const tenant = await seedTenant({
    name: 'E2E Sport View',
    locations: [BAYSIDE, FLOUR_BLUFF, NORTH_BEACH],
    leagues: GULF_COAST_LEAGUES,
  });
  return { name: tenant.name, path: tenant.path };
}

function metaContent(html: string, property: string): string | undefined {
  const tag = new RegExp(`<meta\\b[^>]*\\bproperty="${property}"[^>]*>`).exec(html)?.[0];
  return tag ? /\bcontent="([^"]*)"/.exec(tag)?.[1] : undefined;
}

function canonicalHrefs(html: string): string[] {
  return [...html.matchAll(/<link\b[^>]*\brel="canonical"[^>]*>/g)].map(
    ([tag]) => /\bhref="([^"]*)"/.exec(tag)?.[1] ?? '',
  );
}

const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

function chipsOf(html: string): { text: string; href: string | undefined; current: boolean }[] {
  const nav = /<nav\b[^>]*aria-label="Sports"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? '';
  return [...nav.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs, inner]) => ({
    text: textOf(inner),
    href: /\bhref="(?:https?:\/\/[^/"]+)?([^"]*)"/.exec(attrs)?.[1],
    current: /\baria-current="page"/.test(attrs),
  }));
}

function sectionOf(html: string, id: string): string {
  return (
    new RegExp(`<section\\b[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)</section>`).exec(html)?.[1] ?? ''
  );
}

function namesIn(section: string): string[] {
  return [...section.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/g)].map(([, inner]) => textOf(inner));
}

const THREE_SPORT_CHIPS = [
  'All sports 5 leagues',
  'Beach volleyball 2 leagues',
  'Soccer 2 leagues',
  'Softball 1 league',
];

test.describe('sport chips and the sport view: raw server HTML', () => {
  test('/sports/soccer: 200, the public Cache-Control, the Soccer chip current, only soccer leagues, only Bayside under Locations, title and canonical', async ({
    request,
  }) => {
    const target = await threeSports();
    const path = `${target.path}/sports/soccer`;
    for (const query of ['', '?ott=x', '?utm_source=x']) {
      const { status, headers, html } = await fetchRawHtml(request, `${path}${query}`);
      expect(status, query).toBe(200);
      expect(headers['cache-control']?.replace(/\s+/g, ''), query).toBe(
        PUBLIC_PAGE_CACHE.replace(/\s+/g, ''),
      );
      expect(headers['netlify-vary'], query).toBe('query');
      expect(headers['location'], query).toBeUndefined();

      expect(chipsOf(html).map((chip) => [chip.text, chip.current])).toEqual([
        [THREE_SPORT_CHIPS[0], false],
        [THREE_SPORT_CHIPS[1], false],
        [THREE_SPORT_CHIPS[2], true],
        [THREE_SPORT_CHIPS[3], false],
      ]);
      expect(html.match(/<h1\b/g), query).toHaveLength(1);
      expect(html, query).toMatch(new RegExp(`<h1\\b[^>]*>\\s*${target.name}\\s*</h1>`));
      const leagues = sectionOf(html, 'leagues');
      expect(textOf(/<h2\b[^>]*>([\s\S]*?)<\/h2>/.exec(leagues)?.[1] ?? ''), query).toBe(
        'Soccer leagues',
      );
      expect(namesIn(leagues), query).toEqual(['Coed 7v7 Rec', 'Men Over-30 11v11']);
      expect(namesIn(sectionOf(html, 'locations')), query).toEqual([BAYSIDE.name]);

      expect(html, query).toContain(`<title>Soccer | ${target.name} | Omni League</title>`);
      const canonical = `${ORIGIN}${path}`;
      expect(canonicalHrefs(html), query).toEqual([canonical]);
      expect(metaContent(html, 'og:url'), query).toBe(canonical);
      if (query) expect(html, query).not.toContain(query.slice(1));
    }
  });
});
