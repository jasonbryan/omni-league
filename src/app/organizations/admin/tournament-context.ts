import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import type { FunctionReturnType } from 'convex/server';
import { map } from 'rxjs';
import { isForbidden } from '../../../../convex/lib/forbidden';
import { AuthService } from '../../core/auth/auth.service';
import { api, injectQuery, skipToken } from '../../core/data/convex';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';
import { injectPublishableType } from './publishable-type';

export type ManagedTournament = NonNullable<
  FunctionReturnType<typeof api.tournaments.getForManagement>
>;

export type TournamentWaitlist = NonNullable<
  FunctionReturnType<typeof api.waitlist.listForTournament>
>;

export type TournamentTeamsAnswer = NonNullable<
  FunctionReturnType<typeof api.teams.listForTournamentOrganizer>
>;

export type TeamsView =
  | { status: 'loading' }
  | { status: 'offline' }
  | { status: 'error' }
  | { status: 'ready'; teams: TournamentTeamsAnswer };

export type BracketSetup = NonNullable<FunctionReturnType<typeof api.tournamentGames.getSetup>>;

export type BracketGameView = NonNullable<
  BracketSetup['bracket']
>['rounds'][number]['games'][number];

/** What the result form needs of a game: a pool game has no next game to lock it. */
export type ResultGameView = Pick<
  BracketGameView,
  'gameId' | 'slot' | 'teams' | 'winnerTeamId' | 'result'
> &
  Partial<Pick<BracketGameView, 'locked' | 'lockedBy' | 'reports'>>;

export type BracketView =
  | { status: 'loading' }
  | { status: 'offline' }
  | { status: 'error' }
  | { status: 'ready'; setup: BracketSetup };

export type PoolsSetup = NonNullable<FunctionReturnType<typeof api.tournamentGames.getPools>>;

export type PoolsView =
  | { status: 'loading' }
  | { status: 'offline' }
  | { status: 'error' }
  | { status: 'ready'; setup: PoolsSetup };

export type PoolBracketSetup = NonNullable<
  FunctionReturnType<typeof api.tournamentGames.getPoolBracket>
>;

export type PoolBracketView =
  | { status: 'loading' }
  | { status: 'offline' }
  | { status: 'error' }
  | { status: 'ready'; setup: PoolBracketSetup };

export type TournamentState = 'loading' | 'ready' | 'not-found' | 'forbidden' | 'error';

/**
 * The query waits until Convex has accepted the token, so its first answer is the caller's own. The waitlist is asked only once the
 * tournament has answered, so a refused caller or an unknown web address never reaches it, and the page stays on its skeleton until both answer.
 * The teams, and the seeds and bracket (or, for Pools, then bracket, the pools) are asked at the same time, but the page does not wait for them.
 */
@Injectable()
export class TournamentContext {
  private readonly auth = inject(AuthService);

  private readonly params = toSignal(
    inject(ActivatedRoute).paramMap.pipe(
      map((params) => ({
        orgSlug: params.get('orgSlug') ?? '',
        tournamentSlug: params.get('tournamentSlug') ?? '',
      })),
    ),
    { requireSync: true },
  );

  readonly orgSlug = computed(() => this.params().orgSlug);
  readonly tournamentSlug = computed(() => this.params().tournamentSlug);

  private readonly result = injectQuery(api.tournaments.getForManagement, () =>
    this.auth.convexAuthenticated() ? this.params() : skipToken,
  );

  private readonly frameState = computed<TournamentState>(() => {
    const error = this.result.error();
    if (error) return isForbidden(error) ? 'forbidden' : 'error';
    const value = this.result.value();
    if (value === undefined) return 'loading';
    return value === null ? 'not-found' : 'ready';
  });

  private readonly waitlistQuery = injectQuery(api.waitlist.listForTournament, () =>
    this.frameState() === 'ready' ? this.params() : skipToken,
  );

  private readonly teamsQuery = injectQuery(api.teams.listForTournamentOrganizer, () =>
    this.frameState() === 'ready' ? this.params() : skipToken,
  );

  private readonly playsPools = computed(
    () => this.frameState() === 'ready' && this.result.value()?.structure === 'pools',
  );

  private readonly playsBracket = computed(
    () => this.frameState() === 'ready' && !this.playsPools(),
  );

  private readonly bracketQuery = injectQuery(api.tournamentGames.getSetup, () =>
    this.playsBracket() ? this.params() : skipToken,
  );

  private readonly poolsQuery = injectQuery(api.tournamentGames.getPools, () =>
    this.playsPools() ? this.params() : skipToken,
  );

  private readonly poolBracketQuery = injectQuery(api.tournamentGames.getPoolBracket, () =>
    this.playsPools() ? this.params() : skipToken,
  );

  // A skipped query never answers, so each one is listed only while it is asked.
  private readonly teamsOffline = injectOfflineWithoutAnswer(() =>
    this.frameState() === 'ready' ? [this.teamsQuery] : [],
  );
  private readonly bracketOffline = injectOfflineWithoutAnswer(() =>
    this.playsBracket() ? [this.bracketQuery] : [],
  );
  private readonly poolsOffline = injectOfflineWithoutAnswer(() =>
    this.playsPools() ? [this.poolsQuery] : [],
  );
  private readonly poolBracketOffline = injectOfflineWithoutAnswer(() =>
    this.playsPools() ? [this.poolBracketQuery] : [],
  );

  private readonly publishable = injectPublishableType('tournament');
  readonly publishClosed = this.publishable.closed;

  // The page waits for the publishable types too, so the draft alert's text does not change once it shows.
  readonly state = computed<TournamentState>(() => {
    const frame = this.frameState();
    if (frame !== 'ready') return frame;
    const waiting =
      (this.waitlistQuery.value() === undefined && this.waitlistQuery.error() === undefined) ||
      this.publishable.waiting();
    return waiting ? 'loading' : 'ready';
  });

  /** Listed only while the page loads: the waitlist is skipped, not unanswered, once the tournament is refused or unknown. */
  readonly offlineWithoutAnswer = injectOfflineWithoutAnswer(() =>
    this.state() === 'loading' ? [this.result, this.waitlistQuery] : [],
  );

  readonly tournament = computed<ManagedTournament | null>(() =>
    this.state() === 'ready' ? (this.result.value() ?? null) : null,
  );

  /** `null` when the list failed: the rest of the page still shows. */
  readonly waitlist = computed<TournamentWaitlist | null>(() =>
    this.state() === 'ready' ? (this.waitlistQuery.value() ?? null) : null,
  );

  readonly teams = computed<TeamsView>(() => {
    if (this.state() !== 'ready') return { status: 'loading' };
    const teams = this.teamsQuery.value();
    if (this.teamsQuery.error() || teams === null) return { status: 'error' };
    if (teams === undefined) return { status: this.teamsOffline() ? 'offline' : 'loading' };
    return { status: 'ready', teams };
  });

  readonly bracket = computed<BracketView>(() => {
    if (this.state() !== 'ready') return { status: 'loading' };
    const setup = this.bracketQuery.value();
    if (this.bracketQuery.error() || setup === null) return { status: 'error' };
    if (setup === undefined) return { status: this.bracketOffline() ? 'offline' : 'loading' };
    return { status: 'ready', setup };
  });

  readonly pools = computed<PoolsView>(() => {
    if (this.state() !== 'ready') return { status: 'loading' };
    const setup = this.poolsQuery.value();
    if (this.poolsQuery.error() || setup === null) return { status: 'error' };
    if (setup === undefined) return { status: this.poolsOffline() ? 'offline' : 'loading' };
    return { status: 'ready', setup };
  });

  readonly poolBracket = computed<PoolBracketView>(() => {
    if (this.state() !== 'ready') return { status: 'loading' };
    const setup = this.poolBracketQuery.value();
    if (this.poolBracketQuery.error() || setup === null) return { status: 'error' };
    if (setup === undefined) return { status: this.poolBracketOffline() ? 'offline' : 'loading' };
    return { status: 'ready', setup };
  });
}
