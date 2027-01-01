import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { merge } from 'rxjs';
import { AuthService } from '../core/auth/auth.service';
import { ChangesInFlight } from '../core/changes-in-flight';

export type HomeShapeKind = 'nextStep' | 'list' | 'new';

interface Remembered {
  shape: HomeShapeKind;
  epoch: number;
}

@Injectable({ providedIn: 'root' })
export class HomeShape {
  private readonly auth = inject(AuthService);
  private readonly remembered = signal<Remembered | null>(null);

  readonly current = computed(() => {
    const remembered = this.remembered();
    const sameSession = this.auth.signedIn() && remembered?.epoch === this.auth.authEpoch();
    return sameSession ? remembered.shape : null;
  });

  constructor() {
    merge(inject(ChangesInFlight).settled, this.auth.signedInByCheck)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.remembered.set(null));
  }

  record(shape: HomeShapeKind): void {
    if (this.auth.signedIn()) this.remembered.set({ shape, epoch: this.auth.authEpoch() });
  }
}
