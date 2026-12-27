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

export type ManagedCamp = NonNullable<FunctionReturnType<typeof api.camps.getForManagement>>;

export type CampSessionRow = FunctionReturnType<typeof api.campSessions.listForCamp>[number];

export type SessionsView =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'offline' }
  | { status: 'ready'; sessions: readonly CampSessionRow[] };

export type CampState = 'loading' | 'ready' | 'not-found' | 'forbidden' | 'error';

/**
 * The query waits until Convex has accepted the token, so its first answer is the caller's own.
 * The sessions are asked only once the camp has answered, so a refused caller never reaches them.
 */
@Injectable()
export class CampContext {
  private readonly auth = inject(AuthService);

  private readonly params = toSignal(
    inject(ActivatedRoute).paramMap.pipe(
      map((params) => ({
        orgSlug: params.get('orgSlug') ?? '',
        campSlug: params.get('campSlug') ?? '',
      })),
    ),
    { requireSync: true },
  );

  readonly orgSlug = computed(() => this.params().orgSlug);
  readonly campSlug = computed(() => this.params().campSlug);

  private readonly result = injectQuery(api.camps.getForManagement, () =>
    this.auth.convexAuthenticated() ? this.params() : skipToken,
  );

  /** Only the camp: the sessions are a section, and a page whose heading is known stays. */
  readonly offlineWithoutAnswer = injectOfflineWithoutAnswer(() => [this.result]);

  private readonly publishable = injectPublishableType('camp');
  readonly publishClosed = this.publishable.closed;

  private readonly frameState = computed<CampState>(() => {
    const error = this.result.error();
    if (error) return isForbidden(error) ? 'forbidden' : 'error';
    const value = this.result.value();
    if (value === undefined) return 'loading';
    return value === null ? 'not-found' : 'ready';
  });

  // The page waits for the answer, so the draft alert's text does not change once it shows.
  readonly state = computed<CampState>(() => {
    const frame = this.frameState();
    return frame === 'ready' && this.publishable.waiting() ? 'loading' : frame;
  });

  private readonly answered = computed(() =>
    this.frameState() === 'ready' ? (this.result.value() ?? null) : null,
  );

  readonly camp = computed<ManagedCamp | null>(() =>
    this.state() === 'ready' ? (this.result.value() ?? null) : null,
  );

  private readonly sessionsQuery = injectQuery(api.campSessions.listForCamp, () => {
    const camp = this.answered();
    return camp ? { campId: camp.campId } : skipToken;
  });

  // Listed only once the camp has answered, so the skipped query never turns the section into a line.
  private readonly sessionsOffline = injectOfflineWithoutAnswer(() =>
    this.answered() ? [this.sessionsQuery] : [],
  );

  readonly sessions = computed<SessionsView>(() => {
    if (this.sessionsQuery.error()) return { status: 'error' };
    const sessions = this.sessionsQuery.value();
    if (sessions !== undefined) return { status: 'ready', sessions };
    return this.sessionsOffline() ? { status: 'offline' } : { status: 'loading' };
  });
}
