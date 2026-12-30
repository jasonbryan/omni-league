import { Injectable, computed, effect, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import type { FunctionReturnType } from 'convex/server';
import { map } from 'rxjs';
import { isForbidden } from '../../../../convex/lib/forbidden';
import { AuthService } from '../../core/auth/auth.service';
import { api, injectQuery, skipToken } from '../../core/data/convex';
import { PageTitle } from '../../core/page-title';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';

export type OrganizerSeason = NonNullable<FunctionReturnType<typeof api.seasons.getOrganizerView>>;

export type SeasonLeague = OrganizerSeason['league'];

export type SeasonFreeAgents = NonNullable<
  FunctionReturnType<typeof api.freeAgents.listForOrganizer>
>;

export type SeasonWaitlist = NonNullable<FunctionReturnType<typeof api.waitlist.listForOrganizer>>;

export type SeasonState = 'loading' | 'ready' | 'not-found' | 'forbidden' | 'error';

/**
 * The season, which carries what the page shows of its league, is asked once Convex has accepted the token, so its first answer is the caller's own.
 * The free agents and the waitlist are asked only once it says the caller organizes the season, so a refused caller or an unknown slug
 * requests neither.
 */
@Injectable()
export class SeasonContext {
  private readonly auth = inject(AuthService);

  private readonly params = toSignal(
    inject(ActivatedRoute).paramMap.pipe(
      map((params) => ({
        orgSlug: params.get('orgSlug') ?? '',
        leagueSlug: params.get('leagueSlug') ?? '',
        seasonSlug: params.get('seasonSlug') ?? '',
      })),
    ),
    { requireSync: true },
  );

  readonly orgSlug = computed(() => this.params().orgSlug);
  readonly leagueSlug = computed(() => this.params().leagueSlug);
  readonly seasonSlug = computed(() => this.params().seasonSlug);

  private readonly seasonQuery = injectQuery(api.seasons.getOrganizerView, () =>
    this.auth.convexAuthenticated() ? this.params() : skipToken,
  );

  private readonly frameState = computed<SeasonState>(() => {
    const error = this.seasonQuery.error();
    if (error) return isForbidden(error) ? 'forbidden' : 'error';
    const season = this.seasonQuery.value();
    if (season === undefined) return 'loading';
    return season === null ? 'not-found' : 'ready';
  });

  private readonly freeAgentsQuery = injectQuery(api.freeAgents.listForOrganizer, () =>
    this.frameState() === 'ready' ? this.params() : skipToken,
  );

  private readonly waitlistQuery = injectQuery(api.waitlist.listForOrganizer, () =>
    this.frameState() === 'ready' ? this.params() : skipToken,
  );

  readonly state = computed<SeasonState>(() => {
    const frame = this.frameState();
    if (frame !== 'ready') return frame;
    const waiting = [this.freeAgentsQuery, this.waitlistQuery].some(
      (query) => query.value() === undefined && query.error() === undefined,
    );
    return waiting ? 'loading' : 'ready';
  });

  /** Listed only while the page loads: the free agents and the waitlist are skipped, not unanswered, once the season is refused or unknown. */
  readonly offlineWithoutAnswer = injectOfflineWithoutAnswer(() =>
    this.state() === 'loading' ? [this.seasonQuery, this.freeAgentsQuery, this.waitlistQuery] : [],
  );

  readonly season = computed<OrganizerSeason | null>(() =>
    this.state() === 'ready' ? (this.seasonQuery.value() ?? null) : null,
  );

  readonly league = computed<SeasonLeague | null>(() => this.season()?.league ?? null);

  /** `null` when the list failed: the rest of the page still shows. */
  readonly freeAgents = computed<SeasonFreeAgents | null>(() =>
    this.state() === 'ready' ? (this.freeAgentsQuery.value() ?? null) : null,
  );

  /** `null` when the list failed: the rest of the page still shows. */
  readonly waitlist = computed<SeasonWaitlist | null>(() =>
    this.state() === 'ready' ? (this.waitlistQuery.value() ?? null) : null,
  );

  constructor() {
    // The no-access and not-found views set their own title.
    const pageTitle = inject(PageTitle);
    effect(() => {
      const season = this.season();
      if (season) pageTitle.set([season.name, season.league.name]);
    });
  }
}
