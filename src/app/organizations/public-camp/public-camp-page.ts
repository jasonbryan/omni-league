import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { campAgesLabel } from '../../../../convex/lib/campInput';
import { coachesText } from '../../../../convex/lib/coachInput';
import { AuthService } from '../../core/auth/auth.service';
import { api, injectOnline, injectQuery, skipToken } from '../../core/data/convex';
import { injectNow } from '../../core/now';
import { bindPageMeta } from '../../core/page-meta';
import { NotFoundView } from '../../not-found/not-found-view';
import { NotSavedView } from '../../offline/not-saved-view';
import { PageLoadStatus } from '../../public-layout/page-load-status';
import { injectPageLoadWait } from '../../public-layout/page-load-wait';
import { PublicLayout } from '../../public-layout/public-layout';
import { ServerErrorView } from '../../server-error/server-error-view';
import { seasonDates } from '../league/season-dates';
import { PublicCampContent } from './public-camp-content';
import { readPublicProgramNames } from '../public-program/public-program-names';
import { publicProgramPath } from '../public-program/public-program-path';
import { PublicProgramSkeleton } from '../public-program/public-program-skeleton';
import type { PublicCampData } from './public-camp-view';

function description(camp: PublicCampData): string {
  const ages = campAgesLabel(camp.minimumAge, camp.maximumAge);
  const coaches = coachesText(camp.coachNames);
  const who = `${camp.sportName} · ${ages}.${coaches && ` ${coaches}.`}`;
  const count = camp.sessions.length;
  const sessions = `${count} ${count === 1 ? 'session' : 'sessions'}`;
  const first = camp.sessions[0];
  if (!first) return who;
  const lastEnd = camp.sessions.reduce((end, { endDate }) => (endDate > end ? endDate : end), '');
  return `${who} ${sessions}, ${seasonDates(first.startDate, lastEnd)}.`;
}

@Component({
  selector: 'app-public-camp-page',
  imports: [
    NotFoundView,
    NotSavedView,
    PageLoadStatus,
    PublicCampContent,
    PublicProgramSkeleton,
    PublicLayout,
    ServerErrorView,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-public-layout>
      @if (camp(); as camp) {
        <app-public-camp-content
          [camp]="camp"
          [savedAt]="savedAt()"
          [now]="now()"
          [registeredSessionIds]="registeredSessionIds()"
          [registeredMinors]="registeredMinors()"
          [waitlist]="waitlist()"
          [paymentDueSessionIds]="paymentDueSessionIds()"
        />
      } @else if (state() === 'not-found') {
        <app-not-found-view [publicSite]="true" />
      } @else if (state() === 'error') {
        <app-server-error-view [retryHref]="retryHref()" />
      } @else if (state() === 'not-saved') {
        <app-not-saved-view [retryHref]="retryHref()" />
      } @else {
        <app-public-program-skeleton type="camp" [names]="names()" />
      }
      <app-page-load-status [stalled]="stalled()" />
    </app-public-layout>
  `,
})
export class PublicCampPage {
  private readonly route = inject(ActivatedRoute);
  private readonly orgSlug = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('orgSlug') ?? '')),
    { requireSync: true },
  );
  private readonly campSlug = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('campSlug') ?? '')),
    { requireSync: true },
  );
  private readonly arrivedState = inject(Router).currentNavigation()?.extras.state;

  protected readonly names = computed(() =>
    readPublicProgramNames('camp', this.arrivedState, {
      orgSlug: this.orgSlug(),
      slug: this.campSlug(),
    }),
  );

  private readonly result = injectQuery(api.camps.getPublicPage, () => ({
    orgSlug: this.orgSlug(),
    campSlug: this.campSlug(),
  }));
  private readonly auth = inject(AuthService);
  private readonly registrations = injectQuery(api.campRegistrations.listMineForCamp, () =>
    this.auth.signedIn() && this.auth.convexAuthenticated()
      ? { orgSlug: this.orgSlug(), campSlug: this.campSlug() }
      : skipToken,
  );
  protected readonly registeredSessionIds = computed(() =>
    this.viewerReady() ? (this.registrations.value() ?? []) : [],
  );
  private readonly minors = injectQuery(api.campRegistrations.listMyMinorsForCamp, () =>
    this.auth.signedIn() && this.auth.convexAuthenticated()
      ? { orgSlug: this.orgSlug(), campSlug: this.campSlug() }
      : skipToken,
  );
  protected readonly registeredMinors = computed(() =>
    this.viewerReady() ? (this.minors.value() ?? []) : [],
  );
  private readonly waiting = injectQuery(api.campWaitlist.listMineForCamp, () =>
    this.auth.signedIn() && this.auth.convexAuthenticated()
      ? { orgSlug: this.orgSlug(), campSlug: this.campSlug() }
      : skipToken,
  );
  protected readonly waitlist = computed(() =>
    this.viewerReady() ? (this.waiting.value() ?? []) : [],
  );
  private readonly paymentDue = injectQuery(api.campRegistrations.listPaymentDueForCamp, () =>
    this.auth.signedIn() && this.auth.convexAuthenticated()
      ? { orgSlug: this.orgSlug(), campSlug: this.campSlug() }
      : skipToken,
  );
  protected readonly paymentDueSessionIds = computed(() =>
    this.viewerReady() ? (this.paymentDue.value() ?? []) : [],
  );
  /** The answers apply together, so each row changes once and not once for each answer. */
  private readonly viewerReady = computed(() => {
    if (!this.auth.signedIn() || !this.auth.convexAuthenticated()) return true;
    return [this.registrations, this.minors, this.waiting, this.paymentDue].every(
      (query) => query.value() !== undefined || query.error() !== undefined,
    );
  });
  private readonly online = injectOnline();
  protected readonly now = injectNow();

  protected readonly retryHref = computed(() =>
    publicProgramPath('camp', this.orgSlug(), this.campSlug()),
  );

  protected readonly camp = computed(() =>
    this.result.error() === undefined ? (this.result.value() ?? undefined) : undefined,
  );

  protected readonly savedAt = computed(() => (this.online() ? undefined : this.result.savedAt()));

  private readonly phase = computed(() => {
    if (this.camp()) return 'page';
    if (this.result.value() === null) return 'not-found';
    if (this.result.error() !== undefined) return 'error';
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

  constructor() {
    bindPageMeta(() => {
      const camp = this.camp();
      if (!camp) return null;
      const title = `${camp.name} | ${camp.organization.name} | Omni League`;
      return {
        title,
        ogTitle: title,
        ogDescription: description(camp),
        ogType: 'website',
        path: publicProgramPath('camp', camp.organization.slug, camp.slug),
      };
    });
  }
}
