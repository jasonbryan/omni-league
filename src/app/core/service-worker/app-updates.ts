import {
  DOCUMENT,
  DestroyRef,
  Injectable,
  InjectionToken,
  inject,
  signal,
  type Signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { SwUpdate, type VersionEvent } from '@angular/service-worker';
import { filter } from 'rxjs';
import { ChangesInFlight } from '../changes-in-flight';
import { ConvexConnection } from '../data/convex/connection';
import { PageSafety } from './page-safety';
import {
  mayReloadForUnrecoverable,
  mayReloadForVersion,
  tryRecordReloadForUnrecoverable,
  tryRecordReloadForVersion,
} from './reload-guard';

export const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
export const AUTO_APPLY_WINDOW_MS = 10_000;
export const EARLY_CHECK_DELAY_MS = 1_000;
export const EARLY_CHECK_INTERVAL_MS = 60_000;
export const STALE_PAGE_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const LEGACY_FIRST_RUN_KEY = 'omni-league:sw-version-first-run';

export const RELOAD_PAGE = new InjectionToken<() => void>('RELOAD_PAGE', {
  factory: () => {
    const document = inject(DOCUMENT);
    return () => {
      document.location.reload();
    };
  },
});

export const PAGE_LOADED_AT = new InjectionToken<number>('PAGE_LOADED_AT', {
  factory: () => performance.timeOrigin,
});

export type UpdateCard = 'none' | 'ready' | 'unrecoverable';

type Trigger = 'load' | 'navigation' | 'visible' | 'socket';

function pathOf(url: string): string {
  return url.split(/[?#]/, 1)[0] ?? url;
}

@Injectable({ providedIn: 'root' })
export class AppUpdates {
  private readonly swUpdate = inject(SwUpdate);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly reloadPage = inject(RELOAD_PAGE);
  private readonly destroyRef = inject(DestroyRef);
  private readonly safety = inject(PageSafety);
  private readonly changes = inject(ChangesInFlight);
  private readonly loadedAt = inject(PAGE_LOADED_AT);
  private readonly connection = inject(ConvexConnection);

  private readonly state = signal<UpdateCard>('none');
  readonly card: Signal<UpdateCard> = this.state.asReadonly();

  private started = false;
  private dismissed = false;
  private downloadedVersionHash: string | undefined;
  private autoReloadAllowed = true;
  private applying = false;
  private deferredTrigger: Trigger | undefined;
  private lastPath: string | undefined;
  private lastVisibleAt: number | undefined;
  private lastCheck: number | undefined;
  private earlyCheckTimer: ReturnType<typeof setTimeout> | undefined;
  private lastEarlyCheck: number | undefined;

  start(): boolean {
    if (!this.swUpdate.isEnabled) return false;
    if (this.started) return true;
    this.started = true;

    removeLegacyRecord();
    this.safety.watch();

    this.swUpdate.versionUpdates
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((event) => this.onVersionEvent(event));
    this.swUpdate.unrecoverable
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.onUnrecoverable());
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((event) => this.onNavigationEnd(event));
    this.safety.fieldMarked.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      if (this.downloadedVersionHash !== undefined) this.showPrompt();
    });
    this.changes.settled.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      const trigger = this.deferredTrigger;
      this.deferredTrigger = undefined;
      if (trigger && this.holds(trigger)) this.tryApply(trigger);
    });
    this.connection.disconnectedWhileOnline
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((disconnected) =>
        this.scheduleEarlyCheck(disconnected ? EARLY_CHECK_DELAY_MS : undefined),
      );
    this.destroyRef.onDestroy(() => clearTimeout(this.earlyCheckTimer));
    const onVisibilityChange = () => this.onVisibilityChange();
    this.document.addEventListener('visibilitychange', onVisibilityChange);
    this.destroyRef.onDestroy(() =>
      this.document.removeEventListener('visibilitychange', onVisibilityChange),
    );
    return true;
  }

  reload(): void {
    this.reloadPage();
  }

  later(): void {
    this.dismissed = true;
    if (this.state() === 'ready') this.state.set('none');
  }

  private onVersionEvent(event: VersionEvent): void {
    this.noteWhatTheSiteSaid(event);
    if (event.type !== 'VERSION_READY') return;
    const hash = event.latestVersion.hash;
    this.downloadedVersionHash = hash;
    this.autoReloadAllowed = mayReloadForVersion(hash);
    if (!this.autoReloadAllowed) {
      this.showPrompt();
      return;
    }
    const trigger = this.triggerAtReady();
    if (trigger) this.tryApply(trigger);
    else if (this.safety.hasUnsavedField()) this.showPrompt();
  }

  private noteWhatTheSiteSaid(event: VersionEvent): void {
    if (
      event.type !== 'NO_NEW_VERSION_DETECTED' &&
      event.type !== 'VERSION_DETECTED' &&
      event.type !== 'VERSION_READY'
    ) {
      return;
    }
    this.connection.markSiteReached();
    if (event.type !== 'NO_NEW_VERSION_DETECTED') this.connection.markNewerVersionDetected();
  }

  private scheduleEarlyCheck(delayMs: number | undefined): void {
    clearTimeout(this.earlyCheckTimer);
    if (delayMs === undefined) return;
    this.earlyCheckTimer = setTimeout(() => this.earlyCheck(), delayMs);
  }

  private earlyCheck(): void {
    const sinceLast =
      this.lastEarlyCheck === undefined ? Infinity : Date.now() - this.lastEarlyCheck;
    if (sinceLast < EARLY_CHECK_INTERVAL_MS) {
      this.scheduleEarlyCheck(EARLY_CHECK_INTERVAL_MS - sinceLast);
      return;
    }
    this.lastEarlyCheck = Date.now();
    this.swUpdate.checkForUpdate().catch(() => undefined);
    this.scheduleEarlyCheck(EARLY_CHECK_INTERVAL_MS);
  }

  private onUnrecoverable(): void {
    const mayReload = this.safety.isSafe() && navigator.onLine && mayReloadForUnrecoverable();
    if (mayReload && tryRecordReloadForUnrecoverable()) {
      this.reloadPage();
      return;
    }
    this.state.set('unrecoverable');
  }

  private onNavigationEnd(event: NavigationEnd): void {
    const path = pathOf(event.urlAfterRedirects);
    const previous = this.lastPath;
    this.lastPath = path;
    if (previous !== undefined && previous !== path) this.tryApply('navigation');
  }

  private onVisibilityChange(): void {
    if (this.document.visibilityState !== 'visible') return;
    const now = Date.now();
    this.lastVisibleAt = now;
    if (this.holds('visible')) this.tryApply('visible');
    if (this.lastCheck !== undefined && now - this.lastCheck < UPDATE_CHECK_INTERVAL_MS) return;
    this.lastCheck = now;
    this.swUpdate.checkForUpdate().catch(() => undefined);
  }

  private get pageAge(): number {
    return Date.now() - this.loadedAt;
  }

  private holds(trigger: Trigger): boolean {
    switch (trigger) {
      case 'load':
        return this.pageAge <= AUTO_APPLY_WINDOW_MS && !this.safety.interacted();
      case 'navigation':
        return true;
      case 'visible':
        return this.pageAge > STALE_PAGE_AGE_MS;
      case 'socket':
        return this.connection.socketDown() && !this.connection.hasEverConnected();
    }
  }

  private triggerAtReady(): Trigger | undefined {
    if (this.holds('socket')) return 'socket';
    if (this.holds('load')) return 'load';
    const sinceVisible =
      this.lastVisibleAt === undefined ? undefined : Date.now() - this.lastVisibleAt;
    if (
      this.holds('visible') &&
      sinceVisible !== undefined &&
      sinceVisible <= AUTO_APPLY_WINDOW_MS
    ) {
      return 'visible';
    }
    return undefined;
  }

  private tryApply(trigger: Trigger): void {
    if (this.downloadedVersionHash === undefined || !this.autoReloadAllowed || this.applying)
      return;
    if (this.safety.hasUnsavedField()) {
      this.showPrompt();
      return;
    }
    if (this.changes.active()) {
      this.deferredTrigger = trigger;
      return;
    }
    this.apply(this.downloadedVersionHash);
  }

  private apply(hash: string): void {
    if (!tryRecordReloadForVersion(hash)) {
      this.autoReloadAllowed = false;
      this.showPrompt();
      return;
    }
    this.applying = true;
    this.reloadPage();
  }

  private showPrompt(): void {
    if (!this.dismissed && this.state() === 'none') this.state.set('ready');
  }
}

function removeLegacyRecord(): void {
  try {
    localStorage.removeItem(LEGACY_FIRST_RUN_KEY);
  } catch {}
}
