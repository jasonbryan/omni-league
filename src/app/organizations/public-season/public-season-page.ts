import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  Signal,
  afterNextRender,
  computed,
  effect,
  inject,
  linkedSignal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { api, injectOnline, injectQuery, skipToken } from '../../core/data/convex';
import { parseListPage } from '../../core/list-page';
import { injectNow } from '../../core/now';
import { bindPageMeta } from '../../core/page-meta';
import { injectNoStore } from '../../core/server-error-status';
import { NotFoundView } from '../../not-found/not-found-view';
import { NotSavedView } from '../../offline/not-saved-view';
import { ServerErrorView } from '../../server-error/server-error-view';
import { PageLoadStatus } from '../../public-layout/page-load-status';
import { injectPageLoadWait } from '../../public-layout/page-load-wait';
import { PublicLayout } from '../../public-layout/public-layout';
import { injectSectionJump } from '../admin/section-jump';
import { seasonDates } from '../league/season-dates';
import { publicSeasonCanonicalPath } from '../public-league/public-league-path';
import { readPublicPageNames } from '../public-league/public-page-names';
import { PublicSeasonContent } from './public-season-content';
import {
  PublicSeasonLanding,
  SCHEDULE_FRAGMENT,
  STANDINGS_FRAGMENT,
} from './public-season-landing';
import { PublicSeasonSkeleton } from './public-season-skeleton';
import type {
  PublicSeasonScheduleView,
  PublicSeasonStandingsView,
  PublicSeasonTeams,
  PublicSeasonView,
} from './public-season-view';

interface Unanswered {
  state: 'loading' | 'failed' | 'not-saved';
}

/** How a section whose own query answers apart from the page stands, with a load that stalls counted as failed. */
function injectSectionView<Answer, Answered extends { state: 'answered' }>(
  query: { value: () => Answer | undefined; error: () => unknown },
  answered: (answer: Answer) => Answered,
  page: { online: Signal<boolean>; shown: () => boolean; retryHref: () => string },
): Signal<Answered | Unanswered> {
  const phase = computed((): Answered | Unanswered => {
    const answer = query.value();
    if (answer !== undefined) return answered(answer);
    if (query.error() !== undefined) return { state: 'failed' };
    return { state: page.online() ? 'loading' : 'not-saved' };
  });
  const waitedOut = injectPageLoadWait(
    () => page.shown() && phase().state === 'loading',
    page.retryHref,
  );
  return computed(() => {
    const current = phase();
    return current.state === 'loading' && waitedOut() ? { state: 'failed' } : current;
  });
}

/**
 * The query arguments are the route's slugs and the teams page asked for, `?page=N`, read with `parseListPage` from every value of the parameter,
 * so the server and the browser ask for the same page and the server HTML holds only the page number the query result gives.
 */
@Component({
  selector: 'app-public-season-page',
  imports: [
    NotFoundView,
    NotSavedView,
    PageLoadStatus,
    PublicLayout,
    PublicSeasonContent,
    PublicSeasonSkeleton,
    ServerErrorView,
  ],
  providers: [PublicSeasonLanding],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-public-layout>
      @if (view(); as view) {
        <app-public-season-content
          [view]="view"
          [schedule]="schedule()"
          [standings]="standings()"
          [retryHref]="retryHref()"
          [savedAt]="savedAt()"
          [now]="now()"
          [busy]="busy()"
          [viewerTeam]="viewerTeam()"
        />
      } @else if (state() === 'not-found') {
        <app-not-found-view [publicSite]="true" />
      } @else if (state() === 'error') {
        <app-server-error-view [retryHref]="retryHref()" />
      } @else if (state() === 'not-saved') {
        <app-not-saved-view [retryHref]="retryHref()" />
      } @else {
        <app-public-season-skeleton [names]="names()" [now]="now()" />
      }
      <app-page-load-status [stalled]="stalled()" />
    </app-public-layout>
  `,
})
export class PublicSeasonPage {
  private readonly route = inject(ActivatedRoute);
  private readonly orgSlug = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('orgSlug') ?? '')),
    { requireSync: true },
  );
  private readonly leagueSlug = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('leagueSlug') ?? '')),
    { requireSync: true },
  );
  private readonly seasonSlug = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('seasonSlug') ?? '')),
    { requireSync: true },
  );
  private readonly router = inject(Router);

  /** The state belongs to the navigation that brought the slugs. The read is untracked, so the names stay when that navigation ends. */
  protected readonly names = linkedSignal({
    source: () => ({
      orgSlug: this.orgSlug(),
      leagueSlug: this.leagueSlug(),
      seasonSlug: this.seasonSlug(),
    }),
    computation: (route) =>
      readPublicPageNames(untracked(this.router.currentNavigation)?.extras.state, route),
  });

  private readonly requestedPage = toSignal(
    this.route.queryParamMap.pipe(map((params) => parseListPage(params.getAll('page')))),
    { requireSync: true },
  );

  private readonly season = injectQuery(api.seasons.getPublicPage, () => ({
    orgSlug: this.orgSlug(),
    leagueSlug: this.leagueSlug(),
    seasonSlug: this.seasonSlug(),
  }));
  private readonly teams = injectQuery(api.teams.listPublic, () => ({
    orgSlug: this.orgSlug(),
    leagueSlug: this.leagueSlug(),
    seasonSlug: this.seasonSlug(),
    page: this.requestedPage(),
  }));
  private readonly scheduleQuery = injectQuery(api.leagueGames.listPublic, () => ({
    orgSlug: this.orgSlug(),
    leagueSlug: this.leagueSlug(),
    seasonSlug: this.seasonSlug(),
  }));
  private readonly standingsQuery = injectQuery(api.leagueStandings.forSeason, () => ({
    orgSlug: this.orgSlug(),
    leagueSlug: this.leagueSlug(),
    seasonSlug: this.seasonSlug(),
  }));
  private readonly auth = inject(AuthService);
  // Asked only once Convex has accepted the sign-in, so the server render and a signed-out visitor make no call.
  private readonly registration = injectQuery(api.seasons.getForRegistration, () =>
    this.auth.convexAuthenticated()
      ? { orgSlug: this.orgSlug(), leagueSlug: this.leagueSlug(), seasonSlug: this.seasonSlug() }
      : skipToken,
  );
  protected readonly viewerTeam = computed(() => this.registration.value()?.team ?? undefined);
  private readonly online = injectOnline();
  protected readonly now = injectNow();

  /**
   * While another page of teams loads, the previous one stays, so the panel keeps its height. Offline it does not: the rows would sit under
   * another page's URL. Another season's teams are never kept.
   */
  private readonly shownTeams = linkedSignal<
    { key: string; value: PublicSeasonTeams | undefined; online: boolean },
    { key: string; value: PublicSeasonTeams } | undefined
  >({
    source: () => ({
      key: `${this.orgSlug()}/${this.leagueSlug()}/${this.seasonSlug()}`,
      value: this.teams.value(),
      online: this.online(),
    }),
    computation: ({ key, value, online }, previous) => {
      if (value) return { key, value };
      return online && previous?.value?.key === key ? previous.value : undefined;
    },
  });

  protected readonly retryHref = computed(() =>
    publicSeasonCanonicalPath(
      this.orgSlug(),
      this.leagueSlug(),
      this.seasonSlug(),
      this.requestedPage(),
    ),
  );

  protected readonly busy = computed(
    () => this.shownTeams() !== undefined && this.teams.value() === undefined,
  );

  private readonly failed = computed(
    () => this.season.error() !== undefined || this.teams.error() !== undefined,
  );

  protected readonly view = computed((): PublicSeasonView | undefined => {
    if (this.failed()) return undefined;
    const season = this.season.value();
    const teams = this.shownTeams();
    if (!season || !teams) return undefined;
    return { season, teams: teams.value };
  });

  protected readonly savedAt = computed(() => {
    if (this.online()) return undefined;
    const times = [this.season, this.teams, this.scheduleQuery, this.standingsQuery]
      .map((query) => query.savedAt())
      .filter((time) => time !== undefined);
    return times.length > 0 ? Math.min(...times) : undefined;
  });

  private readonly phase = computed(() => {
    if (this.view()) return 'page';
    if (this.season.value() === null) return 'not-found';
    if (this.failed()) return 'error';
    const offlineWithoutSavedCopy = !this.online();
    if (offlineWithoutSavedCopy) return 'not-saved';
    return 'loading';
  });

  private readonly waitedOut = injectPageLoadWait(
    () => this.phase() === 'loading',
    () => this.retryHref(),
  );
  protected readonly stalled = computed(() => this.phase() === 'loading' && this.waitedOut());

  protected readonly state = computed(() => (this.stalled() ? 'error' : this.phase()));

  private readonly sectionPage = {
    online: this.online,
    shown: () => this.view() !== undefined,
    retryHref: () => this.retryHref(),
  };
  protected readonly schedule: Signal<PublicSeasonScheduleView> = injectSectionView(
    this.scheduleQuery,
    (games) => ({ state: 'answered' as const, games }),
    this.sectionPage,
  );
  protected readonly standings: Signal<PublicSeasonStandingsView> = injectSectionView(
    this.standingsQuery,
    (standings) => ({ state: 'answered' as const, standings }),
    this.sectionPage,
  );

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly landing = inject(PublicSeasonLanding);
  private readonly sectionJump = injectSectionJump((section) => section);

  constructor() {
    const setNoStore = injectNoStore();
    effect(() => {
      const failed = [this.schedule(), this.standings()].some(({ state }) => state === 'failed');
      if (this.view() && failed) setNoStore();
    });
    effect(() => this.landOnceSettled());
    // The names are computed on first read, and the skeleton reads them only after the navigation that carried the state has ended.
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe(() => this.names());
    bindPageMeta(() => {
      const view = this.view();
      if (!view) return null;
      const { season, teams } = view;
      const dates = seasonDates(season.startDate, season.endDate);
      const heading = `${season.league.name} · ${season.name}`;
      return {
        title: `${heading} | ${season.organization.name} | Omni League`,
        ogTitle: `${heading} | ${season.organization.name} | Omni League`,
        ogDescription: `${dates}. ${season.formatName}, teams need at least ${season.minimumRosterSize} players.`,
        ogType: 'website',
        // The page the queries served, built from their slugs and page number, never the request's: a page past the last is page 1.
        path: publicSeasonCanonicalPath(
          season.organization.slug,
          season.league.slug,
          season.slug,
          teams.page,
        ),
      };
    });
  }

  private landOnceSettled(): void {
    if (!this.landing.pending() || !this.view() || this.schedule().state === 'loading') return;
    const fragment =
      this.route.snapshot.fragment === STANDINGS_FRAGMENT ? STANDINGS_FRAGMENT : SCHEDULE_FRAGMENT;
    // The schedule sits above the standings, so both answer first or the target would move.
    if (fragment === STANDINGS_FRAGMENT && this.standings().state === 'loading') return;
    this.landing.settle();
    afterNextRender(
      () => {
        const section = this.host.querySelector<HTMLElement>(`#${fragment}`);
        if (section) this.sectionJump.jump(section);
      },
      { injector: this.injector },
    );
  }
}
