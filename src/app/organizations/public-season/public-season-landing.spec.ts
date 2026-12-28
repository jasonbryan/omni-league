import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { CONVEX_CLIENT } from '../../core/data/convex';
import {
  FakeConvexClient,
  type FakeSubscription,
} from '../../core/data/convex/testing/fake-convex-client';
import { PublicSeasonPage } from './public-season-page';
import { NO_STANDINGS, seasonQueryResults, STANDINGS } from './testing/season-data';

const PATH =
  '/organizations/gulf-coast-sport-social/leagues/sunday-reverse-coed-4s/seasons/summer-2027';
const SCHEDULE_QUERY = 'leagueGames:listPublic';
const STANDINGS_QUERY = 'leagueStandings:forSeason';
const PAGE_QUERIES = ['seasons:getPublicPage', 'teams:listPublic'];

@Component({ template: '' })
class Elsewhere {}

describe('PublicSeasonPage landing at #standings', () => {
  let client: FakeConvexClient;
  let harness: RouterTestingHarness;
  let scrolled: ReturnType<typeof vi.fn<() => void>>;
  const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');

  beforeEach(() => {
    localStorage.clear();
    // jsdom has no scrollIntoView.
    scrolled = vi.fn<() => void>();
    Element.prototype.scrollIntoView = scrolled;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    window.dispatchEvent(new Event('online'));
    if (original) Object.defineProperty(Element.prototype, 'scrollIntoView', original);
    else delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await harness.fixture.whenStable();
    }
  };

  async function open(url: string): Promise<void> {
    client = new FakeConvexClient();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: 'organizations/:orgSlug/leagues/:leagueSlug/seasons/:seasonSlug',
            component: PublicSeasonPage,
          },
          { path: '**', component: Elsewhere },
        ]),
        { provide: CONVEX_CLIENT, useValue: client },
      ],
    });
    harness = await RouterTestingHarness.create(url);
    await settle();
  }

  function subscription(name: string): FakeSubscription {
    return client.activeSubscriptions.find((active) => active.name === name)!;
  }

  async function answer(name: string, value: unknown = seasonQueryResults()[name]): Promise<void> {
    subscription(name).emit(value);
    await settle();
  }

  const answerPage = async () => {
    for (const name of PAGE_QUERIES) await answer(name);
  };
  const section = () =>
    harness.routeNativeElement!.querySelector<HTMLElement>('main section#standings');
  const expectLanded = () => {
    expect(scrolled.mock.contexts).toEqual([section()]);
    expect(document.activeElement).toBe(section());
  };

  it('scrolls to the section and focuses it once the standings answer, and not again', async () => {
    await open(`${PATH}#standings`);
    await answerPage();
    await answer(SCHEDULE_QUERY);
    expect(scrolled).not.toHaveBeenCalled();
    await answer(STANDINGS_QUERY, STANDINGS);
    expectLanded();
    scrolled.mockClear();
    await answer(STANDINGS_QUERY, { ...STANDINGS, hasResult: false });
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('waits for the schedule too, which sits above the section and would move it', async () => {
    await open(`${PATH}#standings`);
    await answerPage();
    await answer(STANDINGS_QUERY, STANDINGS);
    expect(scrolled).not.toHaveBeenCalled();
    await answer(SCHEDULE_QUERY);
    expectLanded();
  });

  it('lands when the app arrives from another page', async () => {
    await open('/app/teams/team_sharks');
    await harness.navigateByUrl(`${PATH}#standings`);
    await settle();
    await answerPage();
    await answer(SCHEDULE_QUERY);
    await answer(STANDINGS_QUERY, STANDINGS);
    expectLanded();
  });

  it('lands on the section when the standings fail', async () => {
    await open(`${PATH}#standings`);
    await answerPage();
    await answer(SCHEDULE_QUERY);
    subscription(STANDINGS_QUERY).fail(new Error('Server Error'));
    await settle();
    expectLanded();
  });

  it.each([
    ['there is no published game', NO_STANDINGS],
    ['the query answers null', null],
  ])('settles with no scroll when %s', async (_label, standings) => {
    await open(`${PATH}#standings`);
    await answerPage();
    await answer(SCHEDULE_QUERY);
    await answer(STANDINGS_QUERY, standings);
    await answer(STANDINGS_QUERY, STANDINGS);
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('does not land after the user scrolls before the standings answer', async () => {
    await open(`${PATH}#standings`);
    await answerPage();
    await answer(SCHEDULE_QUERY);
    document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
    await answer(STANDINGS_QUERY, STANDINGS);
    expect(scrolled).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(section());
  });
});
