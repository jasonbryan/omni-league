import { Injectable, computed, type Signal } from '@angular/core';
import type { FunctionReturnType } from 'convex/server';
import { api } from '../data/convex/api';
import { injectQuery } from '../data/convex/inject-query';
import { injectNowAtDeadlines } from '../now-at-deadlines';

export type SendingStatusResult = FunctionReturnType<typeof api.authEmail.sendingStatus>;

const RESUMED = { paused: false, resumesAt: null } as const;

@Injectable({ providedIn: 'root' })
export class SendingStatus {
  private readonly result = injectQuery(api.authEmail.sendingStatus, {});

  private readonly now = injectNowAtDeadlines(() => {
    const resumesAt = this.result.value()?.resumesAt;
    return resumesAt == null ? [] : [resumesAt];
  });

  /**
   * `undefined` until the first result. Convex reruns the query only when the rows it read change,
   * so a pause it reported ends here once the client clock reaches `resumesAt`.
   */
  readonly status: Signal<SendingStatusResult | undefined> = computed(() => {
    const result = this.result.value();
    if (!result?.paused || result.resumesAt === null) return result;
    // `Date.now()` as well, for a cached result whose `resumesAt` passed before it arrived.
    const now = Math.max(this.now(), Date.now());
    return now >= result.resumesAt ? { ...result, ...RESUMED } : result;
  });
}
