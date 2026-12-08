import { Injectable, computed, type Signal } from '@angular/core';
import { api } from '../data/convex/api';
import { injectQuery } from '../data/convex/inject-query';

@Injectable({ providedIn: 'root' })
export class GoogleSignInStatus {
  private readonly result = injectQuery(api.auth.googleSignInEnabled, {});

  /** `undefined` until the deployment answers. */
  readonly enabled: Signal<boolean | undefined> = computed(() => this.result.value());
}
