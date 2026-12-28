import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { getFunctionName } from 'convex/server';
import { api } from '../../../convex/_generated/api';
import { CONVEX_CLIENT } from '../core/data/convex';
import { OFFLINE_SAVED_QUERIES } from '../core/data/convex/offline-saved-queries';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { plantSavedCopy } from '../core/data/convex/testing/saved-copy';
import { formatSavedTime } from '../offline/saved-time';
import { PlainTestPage } from '../shell/testing/test-pages';
import { FindPage } from './find-page';
import {
  at,
  browseResults,
  COED_RESULTS,
  GULF_OPEN_ROW,
  OPEN_DAY,
  SUNDAY_4S_ROW,
  THURSDAY_2S_ROW,
} from './testing/find-data';
import { ORGANIZATIONS } from './testing/organizations-data';

const NOW = at(OPEN_DAY);
const SAVED_AT = NOW - 3 * 60 * 60 * 1000;

let client: FakeConvexClient;

function stubOnLine(value: boolean): void {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(value);
}

async function open(url: string, socket: 'up' | 'down' = 'down'): Promise<RouterTestingHarness> {
  client = new FakeConvexClient();
  if (socket === 'down') client.setConnected(false, { neverConnected: true });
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
  for (let i = 0; i < 3; i++) {
    TestBed.tick();
    await harness.fixture.whenStable();
  }
  return harness;
}

const host = (harness: RouterTestingHarness) => harness.fixture.nativeElement as HTMLElement;
const text = (el: Element | null | undefined) =>
  (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('FindPage offline', () => {
  it('lists the search among the saved queries, with its own returns validator', () => {
    const entry = OFFLINE_SAVED_QUERIES.find(
      (listed) => getFunctionName(listed.query) === 'search:programs',
    );
    expect(entry).toBeDefined();
  });

  it('opens a search viewed online from its saved copy, with the saved-copy note under the intro', async () => {
    plantSavedCopy(
      api.search.programs,
      { q: 'coed', withCamps: true, withTraining: true },
      COED_RESULTS,
      SAVED_AT,
    );
    stubOnLine(false);
    const harness = await open('/programs?q=coed');
    const main = host(harness).querySelector('main')!;
    expect([...main.querySelectorAll('section ul > li h3')].map(text)).toEqual([
      'Sunday Reverse Coed 4s',
      'Thursday Night Coed 2s',
      'Saturday Coed 6s',
    ]);
    expect(text(main.querySelector('[data-saved-copy-note]'))).toBe(
      `Saved copy from ${formatSavedTime(SAVED_AT, NOW).text}. It may have changed since.`,
    );
    expect(main.querySelector('app-not-saved-view')).toBeNull();
  });

  it('shows the status each saved row was saved with: Full for a full season, and today’s status for a row saved before seasons held isFull', async () => {
    const [sunday, thursday] = [SUNDAY_4S_ROW, THURSDAY_2S_ROW];
    const results = {
      ...COED_RESULTS,
      rows: [
        sunday,
        { ...thursday, seasons: sunday.seasons.map((season) => ({ ...season, isFull: true })) },
      ],
    };
    plantSavedCopy(
      api.search.programs,
      { q: 'coed', withCamps: true, withTraining: true },
      results,
      SAVED_AT,
    );
    stubOnLine(false);
    const harness = await open('/programs?q=coed');
    const [before, full] = [...host(harness).querySelectorAll('main section ul > li')];
    expect(text(before.querySelector('[data-row-status] [data-slot="badge"]'))).toBe(
      'Registration open',
    );
    expect(text(before)).toContain('Summer 2027 · closes May 23');
    expect(text(full.querySelector('[data-row-status] [data-slot="badge"]'))).toBe('Full');
    expect(text(full)).toContain('Summer 2027 · waitlist open');
  });

  it('shows the not-saved view for a search that was not viewed', async () => {
    plantSavedCopy(
      api.search.programs,
      { q: 'coed', withCamps: true, withTraining: true },
      COED_RESULTS,
      SAVED_AT,
    );
    stubOnLine(false);
    const harness = await open('/programs?q=soccer');
    expect(host(harness).querySelector('app-not-saved-view')).not.toBeNull();
    expect(text(host(harness).querySelector('main h1'))).toBe(
      "This page isn't saved on this device",
    );
    expect(host(harness).querySelector('main a')?.getAttribute('href')).toBe('/programs?q=soccer');
    expect(host(harness).querySelector('main form')).toBeNull();
  });

  it('opens a saved no-results search with its saved suggestions, and a suggestion that was not viewed shows the not-saved view', async () => {
    plantSavedCopy(
      api.search.programs,
      { q: 'coed 4s austin', withCamps: true, withTraining: true },
      { rows: [], more: false, typeCounts: [], suggestions: ['coed 4s'] },
      SAVED_AT,
    );
    stubOnLine(false);
    const harness = await open('/programs?q=coed%204s%20austin');
    const main = host(harness).querySelector('main')!;
    expect(text(main)).toContain('Try fewer words:');
    const link = main.querySelector<HTMLAnchorElement>(
      'ul[aria-labelledby="suggestions-heading"] a',
    )!;
    expect(link.getAttribute('href')).toBe('/programs?q=coed%204s');
    link.click();
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await harness.fixture.whenStable();
    }
    expect(host(harness).querySelector('app-not-saved-view')).not.toBeNull();
  });

  it('lists the program queries among the saved queries', () => {
    const listed = OFFLINE_SAVED_QUERIES.map(({ query }) => getFunctionName(query));
    expect(listed).toContain('search:programs');
    expect(listed).toContain('search:programsBrowse');
  });

  it('opens a type browse viewed online from its saved copy', async () => {
    plantSavedCopy(
      api.search.programsBrowse,
      { type: 'tournament', withCamps: true, withTraining: true, page: 1 },
      { ...browseResults([GULF_OPEN_ROW]), typeCounts: [{ type: 'tournament', count: 1 }] },
      SAVED_AT,
    );
    stubOnLine(false);
    const harness = await open('/programs?type=tournament');
    const main = host(harness).querySelector('main')!;
    expect([...main.querySelectorAll('section ul > li h3')].map(text)).toEqual([
      'Gulf Coast Beach Open',
    ]);
    expect(main.querySelector('[data-saved-copy-note]')).not.toBeNull();
  });

  it('shows the not-saved view for a type browse that was not viewed', async () => {
    plantSavedCopy(
      api.search.programsBrowse,
      { type: 'tournament', withCamps: true, withTraining: true, page: 1 },
      { ...browseResults([GULF_OPEN_ROW]), typeCounts: [{ type: 'tournament', count: 1 }] },
      SAVED_AT,
    );
    stubOnLine(false);
    const harness = await open('/programs?type=league');
    expect(host(harness).querySelector('app-not-saved-view')).not.toBeNull();
  });

  it('lists the organizations browse query among the saved queries', () => {
    expect(
      OFFLINE_SAVED_QUERIES.some(
        (listed) => getFunctionName(listed.query) === 'search:organizations',
      ),
    ).toBe(true);
  });

  it('opens the organizations viewed online from their saved copy, with the saved-copy note under the intro', async () => {
    plantSavedCopy(api.search.organizations, { page: 1 }, ORGANIZATIONS, SAVED_AT);
    stubOnLine(false);
    const harness = await open('/programs');
    const main = host(harness).querySelector('main')!;
    expect(main.querySelector('form[role="search"]')).not.toBeNull();
    expect([...main.querySelectorAll('section ul > li h3')].map(text)).toEqual([
      'Front Range Rec Sports',
      'Gulf Coast Sport & Social',
      'Saguaro Valley Softball',
    ]);
    expect(text(main.querySelector('[data-saved-copy-note]'))).toBe(
      `Saved copy from ${formatSavedTime(SAVED_AT, NOW).text}. It may have changed since.`,
    );
    expect(main.querySelector('app-not-saved-view')).toBeNull();
  });

  it('shows the not-saved view for a page of organizations that was not viewed', async () => {
    plantSavedCopy(api.search.organizations, { page: 1 }, ORGANIZATIONS, SAVED_AT);
    stubOnLine(false);
    const harness = await open('/programs?page=2');
    expect(host(harness).querySelector('app-not-saved-view')).not.toBeNull();
    expect(host(harness).querySelector('[data-saved-copy-note]')).toBeNull();
  });

  it('shows the not-saved view for the organizations when nothing was saved', async () => {
    stubOnLine(false);
    const harness = await open('/programs');
    expect(host(harness).querySelector('app-not-saved-view')).not.toBeNull();
  });

  it('online before the first live result shows the saved copy with no note', async () => {
    plantSavedCopy(
      api.search.programs,
      { q: 'coed', withCamps: true, withTraining: true },
      COED_RESULTS,
      SAVED_AT,
    );
    stubOnLine(true);
    const harness = await open('/programs?q=coed', 'up');
    expect(host(harness).querySelectorAll('main section ul > li')).toHaveLength(3);
    expect(host(harness).querySelector('[data-saved-copy-note]')).toBeNull();
  });
});
