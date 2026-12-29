import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { By, Title } from '@angular/platform-browser';
import { provideRouter, Router, RouterLink } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { CONVEX_CLIENT } from '../core/data/convex';
import {
  FakeConvexClient,
  type FakeSubscription,
} from '../core/data/convex/testing/fake-convex-client';
import { dispatchSubmit } from '../core/testing/dispatch-event';
import { PlainTestPage } from '../shell/testing/test-pages';
import { allRadiusClasses } from '../ui/testing/radius-classes';
import { FindPage } from './find-page';
import {
  at,
  COED_RESULTS,
  manyResults,
  NO_RESULTS,
  OPEN_DAY,
  SATURDAY_6S_ROW,
  SOCCER_FACETS,
  SUNDAY_4S_ROW,
} from './testing/find-data';
import { expectFindAlert } from '../ui/testing/alert';
import { expectBadge } from '../ui/testing/badge';

const QUERY = 'search:programs';

let client: FakeConvexClient;

async function open(url = '/programs'): Promise<RouterTestingHarness> {
  client = new FakeConvexClient();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'programs', component: FindPage },
        { path: '**', component: PlainTestPage },
      ]),
      { provide: CONVEX_CLIENT, useValue: client },
    ],
  });
  const harness = await RouterTestingHarness.create(url);
  await settle(harness);
  return harness;
}

async function settle(harness: RouterTestingHarness): Promise<void> {
  for (let i = 0; i < 3; i++) {
    TestBed.tick();
    await harness.fixture.whenStable();
  }
}

function subscription(): FakeSubscription {
  const active = client.activeSubscriptions.filter((s) => s.name === QUERY);
  expect(active).toHaveLength(1);
  return active[0];
}

const host = (harness: RouterTestingHarness) => harness.fixture.nativeElement as HTMLElement;
const text = (el: Element | null | undefined) =>
  (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const head = () => TestBed.inject(DOCUMENT).head;
const robots = () => head().querySelector('meta[name="robots"]')?.getAttribute('content') ?? null;
const canonical = () => head().querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null;
const input = (harness: RouterTestingHarness) =>
  host(harness).querySelector<HTMLInputElement>('main input[name="q"]')!;
const results = (harness: RouterTestingHarness) =>
  host(harness).querySelector('main section[aria-labelledby="results-heading"]');

async function search(harness: RouterTestingHarness, q: string): Promise<void> {
  const field = input(harness);
  field.value = q;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  host(harness).querySelector<HTMLButtonElement>('main form button[type="submit"]')!.click();
  await settle(harness);
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(at(OPEN_DAY));
});

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
  for (const el of head().querySelectorAll(
    'meta[property^="og:"], meta[name="robots"], meta[name="description"], link[rel="canonical"]',
  )) {
    el.remove();
  }
});

describe('FindPage before a search', () => {
  it('shows the heading, the intro, and the search form, and asks no query', async () => {
    const harness = await open();
    const main = host(harness).querySelector('main')!;
    expect(text(main.querySelector('h1'))).toBe('Find a program');
    expect(text(main.querySelector('h1 + p'))).toBe(
      'Beach volleyball, soccer, and softball leagues, tournaments, camps, and training programs on Omni League.',
    );
    const form = main.querySelector('form')!;
    expect(form.getAttribute('role')).toBe('search');
    expect(form.getAttribute('action')).toBe('/programs');
    expect(form.getAttribute('method')).toBe('get');
    expect(text(form.querySelector('label[for="find-q"]'))).toBe(
      'Program, organization, or location',
    );
    expect(input(harness).value).toBe('');
    expect(text(form.querySelector('button[type="submit"]'))).toBe('Search');
    expect(results(harness)).toBeNull();
    expect(client.activeSubscriptions.filter((s) => s.name === QUERY)).toEqual([]);
  });

  it('sets the title, the canonical, and no robots tag', async () => {
    await open();
    expect(TestBed.inject(Title).getTitle()).toBe('Find a program | Omni League');
    expect(canonical()).toBe(`${location.origin}/programs`);
    expect(robots()).toBeNull();
  });

  it('treats a blank q as no search', async () => {
    const harness = await open('/programs?q=%20%20');
    expect(results(harness)).toBeNull();
    expect(client.activeSubscriptions.filter((s) => s.name === QUERY)).toEqual([]);
  });
});

describe('FindPage query', () => {
  it('asks the parsed q only, and keeps it in the field', async () => {
    const harness = await open('/programs?q=%20north%20%20beach%20&utm_source=x&ott=SECRET');
    expect(subscription().args).toEqual({ q: 'north beach', withCamps: true, withTraining: true });
    expect(input(harness).value).toBe('north beach');
  });

  it('uses the first value of a repeated q', async () => {
    await open('/programs?q=a&q=b');
    expect(subscription().args).toEqual({ q: 'a', withCamps: true, withTraining: true });
  });

  it('cuts q to 100 characters and 16 words', async () => {
    await open(`/programs?q=${'x'.repeat(300)}`);
    expect(subscription().args).toEqual({
      q: 'x'.repeat(100),
      withCamps: true,
      withTraining: true,
    });
    TestBed.resetTestingModule();
    const words = Array.from({ length: 20 }, (_, i) => `w${i + 1}`);
    await open(`/programs?q=${words.join('+')}`);
    expect(subscription().args).toEqual({
      q: words.slice(0, 16).join(' '),
      withCamps: true,
      withTraining: true,
    });
  });
});

describe('FindPage results', () => {
  let harness: RouterTestingHarness;
  beforeEach(async () => {
    harness = await open('/programs?q=coed');
    subscription().emit(COED_RESULTS);
    await settle(harness);
  });

  it('shows the count line when the filter bar has no count, and else leaves it to a screen reader', async () => {
    const line = () => results(harness)!.querySelector('[role="status"]')!;
    const barCount = () => text(host(harness).querySelector('app-league-filters [role="status"]'));
    expect(barCount()).toBe('');
    expect(line().classList.contains('sr-only')).toBe(false);

    subscription().emit({ ...COED_RESULTS, facets: SOCCER_FACETS.slice(0, 3) });
    await settle(harness);
    expect(barCount()).toBe('3 programs');
    expect(line().classList.contains('sr-only')).toBe(true);
    expect(text(line())).toBe('3 programs match “coed”');
  });

  it('shows the count line as a status and a row per league in the order given', () => {
    expect(text(results(harness)!.querySelector('[role="status"]'))).toBe(
      '3 programs match “coed”',
    );
    expect([...results(harness)!.querySelectorAll('ul > li h3')].map(text)).toEqual([
      'Sunday Reverse Coed 4s',
      'Thursday Night Coed 2s',
      'Saturday Coed 6s',
    ]);
  });

  it('gives each row’s link the organization, league, and sport names as navigation state, for the league page’s skeleton', () => {
    const links = harness.fixture.debugElement.queryAll(By.css('ul > li h3 a'));

    expect(links.map((link) => link.injector.get(RouterLink).state)).toEqual([
      {
        organization: { slug: 'gulf-coast-sport-social', name: 'Gulf Coast Sport & Social' },
        league: {
          slug: 'sunday-reverse-coed-4s',
          name: 'Sunday Reverse Coed 4s',
          sportName: 'Beach volleyball',
        },
      },
      {
        organization: { slug: 'gulf-coast-sport-social', name: 'Gulf Coast Sport & Social' },
        league: {
          slug: 'thursday-night-coed-2s',
          name: 'Thursday Night Coed 2s',
          sportName: 'Beach volleyball',
        },
      },
      {
        organization: { slug: 'lakeshore-sand-league', name: 'Lakeshore Sand League' },
        league: {
          slug: 'saturday-coed-6s',
          name: 'Saturday Coed 6s',
          sportName: 'Beach volleyball',
        },
      },
    ]);
  });

  it('shows each row with its mark, link, division, organization and locations, and season status', () => {
    const [sunday, , saturday] = [...results(harness)!.querySelectorAll('ul > li')];
    expect(text(sunday.querySelector('[aria-hidden="true"]'))).toBe('GC');
    const link = sunday.querySelector('h3 a')!;
    expect(link.getAttribute('href')).toBe(
      '/organizations/gulf-coast-sport-social/leagues/sunday-reverse-coed-4s',
    );
    expect(text(sunday)).toContain('Coed · 4v4 · BB');
    expect(text(sunday)).toContain('Gulf Coast Sport & Social · North Beach Sand Courts');
    expect(text(sunday.querySelector('[data-row-status] [data-slot="badge"]'))).toBe(
      'Registration open',
    );
    expectBadge(sunday.querySelector('[data-row-status] [data-slot="badge"]'), 'secondary', 'fit');
    expect(text(sunday)).toContain('Summer 2027 · closes May 23');

    expect(text(saturday)).toContain(
      'Lakeshore Sand League · Driftwood Beach Courts, Harbor Point Sand Courts',
    );
    expect(text(saturday)).toContain('No upcoming season');
    expect(saturday.querySelector('[data-row-status] [data-slot="badge"]')).toBeNull();
  });

  it('reads Full with its waitlist open, in the outline badge, for a league whose soonest-closing open season is full', async () => {
    const [summer] = SUNDAY_4S_ROW.seasons;
    subscription().emit({
      more: false,
      typeCounts: [],
      rows: [{ ...SUNDAY_4S_ROW, seasons: [{ ...summer, isFull: true }] }],
    });
    await settle(harness);
    const row = results(harness)!.querySelector('ul > li')!;
    const badge = row.querySelector('[data-row-status] [data-slot="badge"]');
    expect(text(badge)).toBe('Full');
    expectBadge(badge, 'outline', 'fit');
    expect(text(row)).toContain('Summer 2027 · waitlist open');
    expect(text(row)).not.toContain('closes');
  });

  it('shows the organization logo in the mark of a row whose organization has one, and the initials for the others', async () => {
    const logoUrl = 'https://example.convex.cloud/api/storage/gulf-logo';
    subscription().emit({
      more: false,
      typeCounts: [],
      rows: [
        { ...SUNDAY_4S_ROW, organization: { ...SUNDAY_4S_ROW.organization, logoUrl } },
        SATURDAY_6S_ROW,
      ],
    });
    await settle(harness);
    const [sunday, saturday] = [...results(harness)!.querySelectorAll('ul > li')];
    const image = sunday.querySelector('app-organization-mark img');
    expect(image?.getAttribute('src')).toBe(logoUrl);
    expect(image?.getAttribute('alt')).toBe('');
    expect(text(sunday.querySelector('app-organization-mark'))).toBe('');
    expect(saturday.querySelector('app-organization-mark img')).toBeNull();
    expect(text(saturday.querySelector('app-organization-mark'))).toBe('LS');
  });

  it('marks the view noindex with the canonical /programs and a title naming the search', () => {
    expect(robots()).toBe('noindex');
    expect(canonical()).toBe(`${location.origin}/programs`);
    expect(TestBed.inject(Title).getTitle()).toBe('coed | Find a program | Omni League');
  });

  it('says "1 program matches" for one row', async () => {
    subscription().emit({ more: false, typeCounts: [], rows: [SATURDAY_6S_ROW] });
    await settle(harness);
    expect(text(results(harness)!.querySelector('[role="status"]'))).toBe(
      '1 program matches “coed”',
    );
  });

  it('says there are more than 50 and to add a word', async () => {
    subscription().emit({ ...manyResults(50, true), facets: SOCCER_FACETS });
    await settle(harness);
    expect(results(harness)!.querySelectorAll('ul > li')).toHaveLength(50);
    const line = results(harness)!.querySelector('[role="status"]')!;
    expect(text(line)).toBe('Showing the first 50. Add a word to narrow the search.');
    expect(line.classList.contains('sr-only')).toBe(false);
  });

  it('follows the live result', async () => {
    subscription().emit({ more: false, typeCounts: [], rows: [SUNDAY_4S_ROW] });
    await settle(harness);
    expect(results(harness)!.querySelectorAll('ul > li')).toHaveLength(1);
  });
});

describe('FindPage with no results', () => {
  it('says no leagues match, suggests other words, and links Clear the search to /programs', async () => {
    const harness = await open('/programs?q=pickleball');
    subscription().emit(NO_RESULTS);
    await settle(harness);
    const section = results(harness)!;
    expect(text(section.querySelector('[role="status"]'))).toBe('No programs match “pickleball”');
    expect(text(section)).toContain(
      'Omni League has beach volleyball, soccer, and softball programs. Try a program name, an organization, or a location such as “North Beach”.',
    );
    expect(section.querySelector('ul')).toBeNull();
    const clear = section.querySelector('a')!;
    expect(text(clear)).toBe('Clear the search');
    expect(clear.getAttribute('href')).toBe('/programs');
    expect(robots()).toBe('noindex');
  });
});

describe('FindPage suggestions', () => {
  it('lists each suggested search as a link, in order, in a list labelled by "Try fewer words:", before "Clear the search"', async () => {
    const harness = await open('/programs?q=coed%204s%20austin');
    subscription().emit({
      more: false,
      typeCounts: [],
      rows: [],
      suggestions: ['coed 4s', 'coed austin'],
    });
    await settle(harness);
    const section = results(harness)!;
    const label = [...section.querySelectorAll('p')].find((p) => text(p) === 'Try fewer words:')!;
    expect(label).toBeDefined();
    const list = section.querySelector('ul')!;
    expect(list.getAttribute('aria-labelledby')).toBe(label.id);
    expect(
      [...list.querySelectorAll('li a')].map((a) => [text(a), a.getAttribute('href')]),
    ).toEqual([
      ['coed 4s', '/programs?q=coed%204s'],
      ['coed austin', '/programs?q=coed%20austin'],
    ]);
    const clear = [...section.querySelectorAll('a')].find((a) => text(a) === 'Clear the search')!;
    expect(list.compareDocumentPosition(clear) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(label.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(text(section.querySelector('[role="status"]'))).toBe(
      'No programs match “coed 4s austin”',
    );
  });

  it('follows a suggestion to its search', async () => {
    const harness = await open('/programs?q=coed%204s%20austin');
    subscription().emit({ more: false, typeCounts: [], rows: [], suggestions: ['coed 4s'] });
    await settle(harness);
    results(harness)!.querySelector<HTMLAnchorElement>('ul a')!.click();
    await settle(harness);
    expect(TestBed.inject(Router).url).toBe('/programs?q=coed%204s');
    expect(subscription().args).toEqual({ q: 'coed 4s', withCamps: true, withTraining: true });
    expect(input(harness).value).toBe('coed 4s');
  });

  it('moves focus to the status line of the new results once they arrive, not before', async () => {
    const harness = await open('/programs?q=coed%204s%20austin');
    subscription().emit({ more: false, typeCounts: [], rows: [], suggestions: ['coed 4s'] });
    await settle(harness);
    const link = results(harness)!.querySelector<HTMLAnchorElement>('ul a')!;
    link.focus();
    link.click();
    await settle(harness);
    expect(results(harness)!.querySelector('[data-testid="find-skeleton"]')).not.toBeNull();
    expect(host(harness).ownerDocument.activeElement).not.toBe(
      results(harness)!.querySelector('[role="status"]'),
    );

    subscription().emit({ more: false, typeCounts: [], rows: [SUNDAY_4S_ROW] });
    await settle(harness);
    const status = results(harness)!.querySelector('[role="status"]');
    expect(text(status)).toBe('1 program matches “coed 4s”');
    expect(host(harness).ownerDocument.activeElement).toBe(status);
  });

  it('moves focus to the search field when Clear the search is followed', async () => {
    const harness = await open('/programs?q=pickleball');
    subscription().emit(NO_RESULTS);
    await settle(harness);
    const clear = [...results(harness)!.querySelectorAll('a')].find(
      (a) => text(a) === 'Clear the search',
    )!;
    clear.focus();
    clear.click();
    await settle(harness);
    expect(TestBed.inject(Router).url).toBe('/programs');
    expect(host(harness).ownerDocument.activeElement).toBe(input(harness));
  });

  it('leaves focus alone when a suggestion is opened in a new tab', async () => {
    const harness = await open('/programs?q=coed%204s%20austin');
    subscription().emit({ more: false, typeCounts: [], rows: [], suggestions: ['coed 4s'] });
    await settle(harness);
    const link = results(harness)!.querySelector<HTMLAnchorElement>('ul a')!;
    link.focus();
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
    await search(harness, 'coed');
    subscription().emit(COED_RESULTS);
    await settle(harness);
    expect(host(harness).ownerDocument.activeElement).not.toBe(
      results(harness)!.querySelector('[role="status"]'),
    );
  });

  it('shows no list when there are no suggestions', async () => {
    const harness = await open('/programs?q=pickleball');
    subscription().emit(NO_RESULTS);
    await settle(harness);
    expect(text(results(harness))).not.toContain('Try fewer words');
    expect(results(harness)!.querySelector('ul')).toBeNull();
  });

  it('shows no list when there are results', async () => {
    const harness = await open('/programs?q=coed');
    subscription().emit(COED_RESULTS);
    await settle(harness);
    expect(text(results(harness))).not.toContain('Try fewer words');
  });
});

describe('FindPage searching', () => {
  it('shows skeleton rows with a Searching status until the results arrive', async () => {
    const harness = await open('/programs?q=coed');
    const skeleton = results(harness)!.querySelector('[data-testid="find-skeleton"]');
    expect(skeleton).not.toBeNull();
    const status = skeleton!.querySelector('[role="status"]')!;
    expect(text(status)).toBe('Searching.');
    expect(status.className).toContain('sr-only');
    expect(skeleton!.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(5);
    expect(skeleton!.querySelector('a, h3')).toBeNull();

    subscription().emit(COED_RESULTS);
    await settle(harness);
    expect(results(harness)!.querySelector('[data-testid="find-skeleton"]')).toBeNull();
  });

  it('marks the skeleton as the page loading, so the layout leaves its footer out, until the results arrive', async () => {
    const harness = await open('/programs?q=coed');
    expect(host(harness).querySelectorAll('[data-page-loading]')).toHaveLength(1);
    expect(
      results(harness)!
        .querySelector('[data-testid="find-skeleton"]')!
        .hasAttribute('data-page-loading'),
    ).toBe(true);

    subscription().emit(COED_RESULTS);
    await settle(harness);
    expect(host(harness).querySelector('[data-page-loading]')).toBeNull();
    expect(host(harness).querySelector('footer')).not.toBeNull();
  });

  it('leaves no page-loading mark with no results or a failed search', async () => {
    const harness = await open('/programs?q=pickleball');
    expect(host(harness).querySelector('[data-page-loading]')).not.toBeNull();
    subscription().emit(NO_RESULTS);
    await settle(harness);
    expect(host(harness).querySelector('[data-page-loading]')).toBeNull();
    expect(host(harness).querySelector('footer')).not.toBeNull();

    await search(harness, 'coed');
    expect(host(harness).querySelector('[data-page-loading]')).not.toBeNull();
    subscription().fail(new Error('boom'));
    await settle(harness);
    expect(host(harness).querySelector('[data-page-loading]')).toBeNull();
    expect(host(harness).querySelector('footer')).not.toBeNull();
  });

  it('draws each skeleton logo rounded-xl and each badge rounded-full', async () => {
    const harness = await open('/programs?q=coed');
    const skeleton = results(harness)!.querySelector('[data-testid="find-skeleton"]')!;
    const logos = skeleton.querySelectorAll('.divide-y > div > span:first-child');
    const badges = skeleton.querySelectorAll(
      '.min-w-0 > span:nth-child(2), .min-w-0 > span:last-child, .divide-y > div > span:last-child',
    );
    expect(logos.length).toBeGreaterThan(0);
    expect(badges).toHaveLength(logos.length * 3);
    expect(allRadiusClasses(logos)).toEqual(Array.from(logos, () => ['rounded-xl']));
    expect(allRadiusClasses(badges)).toEqual(Array.from(badges, () => ['rounded-full']));
  });

  it('a new search from the form changes the URL, shows the skeleton, then its results', async () => {
    const harness = await open('/programs?q=coed');
    subscription().emit(COED_RESULTS);
    await settle(harness);

    await search(harness, '  north   beach ');
    expect(TestBed.inject(Router).url).toBe('/programs?q=north%20beach');
    expect(subscription().args).toEqual({ q: 'north beach', withCamps: true, withTraining: true });
    expect(results(harness)!.querySelector('[data-testid="find-skeleton"]')).not.toBeNull();
    expect(results(harness)!.querySelector('ul')).toBeNull();

    subscription().emit({ more: false, typeCounts: [], rows: [SUNDAY_4S_ROW] });
    await settle(harness);
    expect(text(results(harness)!.querySelector('[role="status"]'))).toBe(
      '1 program matches “north beach”',
    );
  });

  it('an empty search goes to /programs and shows the form only', async () => {
    const harness = await open('/programs?q=coed');
    subscription().emit(COED_RESULTS);
    await settle(harness);
    await search(harness, '   ');
    expect(TestBed.inject(Router).url).toBe('/programs');
    expect(results(harness)).toBeNull();
    expect(robots()).toBeNull();
    expect(client.activeSubscriptions.filter((s) => s.name === QUERY)).toEqual([]);
  });

  it('Back shows the earlier search in the field and its results', async () => {
    const harness = await open('/programs?q=coed');
    subscription().emit(COED_RESULTS);
    await settle(harness);
    await search(harness, 'north beach');
    subscription().emit({ more: false, typeCounts: [], rows: [SUNDAY_4S_ROW] });
    await settle(harness);

    await TestBed.inject(Router).navigateByUrl('/programs?q=coed');
    await settle(harness);
    expect(input(harness).value).toBe('coed');
    expect(subscription().args).toEqual({ q: 'coed', withCamps: true, withTraining: true });
  });
});

describe('FindPage when the search fails', () => {
  it('replaces the results with an alert with Try again, keeps the form usable, and a new search recovers', async () => {
    const harness = await open('/programs?q=coed');
    subscription().fail(new Error('connect ECONNREFUSED internal-db.corp.example:443'));
    await settle(harness);

    const main = host(harness).querySelector('main')!;
    const alert = main.querySelector('[role="alert"]')!;
    expect(text(alert)).toContain('The search could not be completed.');
    expectFindAlert(alert);
    const retry = alert.querySelector('a')!;
    expect(text(retry)).toBe('Try again');
    expect(retry.getAttribute('href')).toBe('/programs?q=coed');
    expect(text(main)).not.toContain('internal-db');
    expect(results(harness)!.querySelector('ul')).toBeNull();
    expect(main.querySelector('h1')?.textContent).toContain('Find a program');
    expect(input(harness).value).toBe('coed');

    await search(harness, 'soccer');
    subscription().emit({ more: false, typeCounts: [], rows: [SUNDAY_4S_ROW] });
    await settle(harness);
    expect(main.querySelector('[role="alert"]')).toBeNull();
    expect(results(harness)!.querySelectorAll('ul > li')).toHaveLength(1);
  });
});

describe('FindPage layout', () => {
  it('sits in the public layout, whose footer links to the page itself', async () => {
    const harness = await open();
    const footerLinks = [...host(harness).querySelectorAll('footer nav a')].map((a) => [
      text(a),
      a.getAttribute('href'),
    ]);
    expect(footerLinks[0]).toEqual(['Find a program', '/programs']);
    expect(host(harness).querySelector('main#main[tabindex="-1"]')).not.toBeNull();
  });
});

describe('FindPage form submitted during event replay', () => {
  it('leaves the search to the browser: no preventDefault and no navigation', async () => {
    const harness = await open();
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate');
    input(harness).value = 'coed';
    input(harness).dispatchEvent(new Event('input', { bubbles: true }));
    const form = host(harness).querySelector<HTMLFormElement>('main form')!;
    const { preventDefaultCalls } = dispatchSubmit(form, { replayed: true });
    await settle(harness);
    expect(preventDefaultCalls()).toBe(0);
    expect(navigate).not.toHaveBeenCalled();
    expect(router.url).toBe('/programs');
  });

  it('searches through the router when the submit is not a replay', async () => {
    const harness = await open();
    input(harness).value = 'coed';
    input(harness).dispatchEvent(new Event('input', { bubbles: true }));
    const form = host(harness).querySelector<HTMLFormElement>('main form')!;
    const { preventDefaultCalls } = dispatchSubmit(form);
    await settle(harness);
    expect(preventDefaultCalls()).toBe(1);
    expect(TestBed.inject(Router).url).toBe('/programs?q=coed');
  });
});
