import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  afterRenderEffect,
  computed,
  effect,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCircleCheck,
  lucideCircleDashed,
  lucideGlobe,
  lucideMapPin,
  lucideMapPinOff,
  lucidePlus,
  lucideTrophy,
} from '@ng-icons/lucide';
import { api, injectQuery, skipToken } from '../../core/data/convex';
import { keepFocusWhenAlertGoes } from '../../core/replaced-focus';
import { isPlainClick } from '../../shell/follow-link';
import { leaguePath } from '../league/league-path';
import { publicLeaguePath } from '../public-league/public-league-path';
import { AdminAlert } from './admin-alert';
import { AdminContext, bindAdminTitle } from './admin-context';
import { injectAdminTabOffline } from './admin-tab-offline';
import { NotSavedView } from '../../offline/not-saved-view';
import { adminPath } from './admin-path';
import { OUTLINE_BUTTON } from './button-classes';
import { CreateFormLanding } from './create-form-landing';
import { HlmBadge } from '../../ui/badge';
import { LeagueCreateForm } from './league-create-form';
import {
  PublishLeagueDialog,
  type PublishOutcome,
  type PublishTarget,
} from './publish-league-dialog';
import { injectSectionJump } from './section-jump';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';

const NAME_THEN_GO_TO_LOCATIONS_THEN_ALERT = ['#name', 'a[href]', '[data-slot="alert"]'];

@Component({
  selector: 'app-admin-leagues',
  imports: [
    NotSavedView,
    AdminAlert,
    HlmBadge,
    HlmCard,
    HlmSkeleton,
    LeagueCreateForm,
    NgIcon,
    PublishLeagueDialog,
    RouterLink,
  ],
  providers: [
    provideIcons({
      lucideCircleCheck,
      lucideCircleDashed,
      lucideGlobe,
      lucideMapPin,
      lucideMapPinOff,
      lucidePlus,
      lucideTrophy,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class]': 'offline.hostClass()',
    '[attr.inert]': 'publishOpen() ? "" : null',
  },
  template: `
    @if (offline.shown()) {
      <app-not-saved-view body="signedIn" [retryHref]="offline.retryHref()" />
    } @else if (organization(); as organization) {
      <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div class="min-w-0">
          <p class="text-sm font-medium text-muted-foreground">{{ organization.name }}</p>
          <h1 class="mt-1 text-2xl font-semibold tracking-tight text-balance md:text-3xl">
            Leagues
          </h1>
          <p class="mt-2 max-w-2xl text-sm text-muted-foreground">
            Drafts are visible only to your staff. Publish a league to put it on your public page.
          </p>
        </div>
        <!-- The fragment link is explicit: a bare #create-league would resolve against <base href="/"> to the home page. -->
        <a [href]="createPath()" data-slot="button" [class]="jumpClass" (click)="jumpToForm($event)"
          ><ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />Create a
          league</a
        >
      </div>
      <div class="mt-6 grid items-start gap-4 md:gap-6 lg:grid-cols-3">
        <section
          aria-labelledby="leagues-heading"
          hlmCard
          size="bare"
          class="overflow-hidden lg:col-span-2"
        >
          <div
            class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
          >
            <h2 id="leagues-heading" class="font-semibold">Leagues</h2>
          </div>
          @if (published(); as published) {
            <div class="border-b border-border px-4 py-3 md:px-5">
              <app-admin-alert
                #publishedNotice
                kind="success"
                [title]="published.name + ' is published.'"
                description="It’s on your public page now."
                ><a [routerLink]="publicPath()">View public page</a></app-admin-alert
              >
            </div>
          }
          @if (failed()) {
            <div class="px-4 py-4 md:px-5">
              <app-admin-alert
                kind="error"
                title="The leagues could not be loaded."
                description="Check your connection and try again."
              />
            </div>
          } @else if (rows(); as rows) {
            @if (rows.length > 0) {
              <ul id="leagues-list" role="list" class="divide-y divide-border">
                @for (row of rows; track row.leagueId) {
                  <li class="flex flex-wrap items-start gap-x-3 gap-y-3 px-4 py-3.5 md:px-5">
                    <div class="min-w-0 flex-1">
                      <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                        <!-- inline-block: a name that wraps keeps the link's box over both lines, so
                             the focused link is not "covered" by the heading at its centre (2.4.11). -->
                        <h3 class="me-1 font-medium">
                          <a
                            [routerLink]="leaguePath(row.slug)"
                            class="inline-block underline underline-offset-4 hover:text-primary pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                            >{{ row.name }}</a
                          >
                        </h3>
                        @if (row.status === 'published') {
                          <span hlmBadge variant="default"
                            ><ng-icon
                              name="lucideCircleCheck"
                              data-icon="inline-start"
                              aria-hidden="true"
                            />Published</span
                          >
                        } @else {
                          <span hlmBadge variant="outline"
                            ><ng-icon
                              name="lucideCircleDashed"
                              data-icon="inline-start"
                              aria-hidden="true"
                            />Draft</span
                          >
                        }
                        <span hlmBadge variant="secondary">{{ row.sportName }}</span>
                      </div>
                      @if (row.divisionLabel) {
                        <p data-slot="league-division" class="mt-1 text-sm font-medium">
                          {{ row.divisionLabel }}
                        </p>
                      }
                      <p class="mt-1.5 flex items-start gap-1.5 text-sm text-muted-foreground">
                        <ng-icon
                          name="lucideMapPin"
                          class="mt-0.5 shrink-0 text-base"
                          aria-hidden="true"
                        /><span
                          ><span class="sr-only">{{
                            row.locationNames.length === 1 ? 'Location: ' : 'Locations: '
                          }}</span
                          >{{ row.locationNames.join(', ') }}</span
                        >
                      </p>
                    </div>
                    @if (row.status !== 'published') {
                      <button
                        type="button"
                        data-slot="button"
                        aria-haspopup="dialog"
                        [attr.data-league-id]="row.leagueId"
                        [class]="outlineButton"
                        (click)="publish(row)"
                      >
                        <ng-icon
                          name="lucideGlobe"
                          data-icon="inline-start"
                          aria-hidden="true"
                        />Publish<span class="sr-only"> {{ row.name }}</span>
                      </button>
                    }
                  </li>
                }
              </ul>
            } @else {
              <div class="flex flex-col items-center px-6 py-10 text-center">
                <span
                  class="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground"
                  ><ng-icon name="lucideTrophy" class="text-xl" aria-hidden="true"
                /></span>
                <p class="mt-4 font-medium">No leagues yet</p>
                <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
                  Leagues you create appear here as drafts until you publish them.
                </p>
              </div>
            }
          } @else {
            <p role="status" class="sr-only">Loading the leagues.</p>
            <div aria-hidden="true" class="divide-y divide-border">
              @for (placeholder of placeholders; track placeholder) {
                <div class="flex gap-3 px-4 py-3.5 md:px-5">
                  <div class="flex-1">
                    <div
                      hlmSkeleton
                      aria-hidden="true"
                      class="rounded-md h-4 w-48 max-w-full"
                    ></div>
                    <div
                      hlmSkeleton
                      aria-hidden="true"
                      class="rounded-md mt-2 h-3.5 w-64 max-w-full"
                    ></div>
                  </div>
                </div>
              }
            </div>
          }
        </section>
        <section
          #createSection
          id="create-league"
          tabindex="-1"
          aria-labelledby="create-league-heading"
          hlmCard
          size="bare"
          class="overflow-clip focus:outline-none"
        >
          <div
            class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
          >
            <h2 id="create-league-heading" class="font-semibold">Create a league</h2>
          </div>
          @if (locations(); as locations) {
            @if (locations.length > 0) {
              <app-league-create-form
                [organizationId]="organization.organizationId"
                [organizationName]="organization.name"
                [organizationSlug]="organization.slug"
                [locations]="locations"
              />
            } @else {
              <div class="flex flex-col items-center px-6 py-10 text-center">
                <span
                  class="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground"
                  ><ng-icon name="lucideMapPinOff" class="text-xl" aria-hidden="true"
                /></span>
                <p class="mt-4 font-medium">Add a location first</p>
                <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
                  Every league is held at one or more of your locations.
                </p>
                <div class="mt-5">
                  <a [routerLink]="locationsPath()" data-slot="button" [class]="outlineButton"
                    ><ng-icon name="lucideMapPin" data-icon="inline-start" aria-hidden="true" />Go
                    to Locations</a
                  >
                </div>
              </div>
            }
          } @else if (locationsFailed()) {
            <div class="px-4 py-4 md:px-5">
              <app-admin-alert
                #locationsAlert
                kind="error"
                title="The locations could not be loaded."
                description="Check your connection and try again."
              />
            </div>
          }
          @if (skeletonShown()) {
            <p role="status" class="sr-only">Loading the locations.</p>
            <div
              aria-hidden="true"
              data-slot="create-league-skeleton"
              class="px-4 py-4 md:px-5 md:py-5"
            >
              <div class="mb-5">
                <div class="flex h-5 items-center">
                  <div hlmSkeleton class="rounded-md h-3.5 w-full"></div>
                </div>
                <div class="flex h-5 items-center">
                  <div hlmSkeleton class="rounded-md h-3.5 w-24"></div>
                </div>
              </div>
              <div class="flex flex-col gap-5">
                @for (field of skeletonFields; track field) {
                  <div class="flex flex-col gap-2">
                    <div class="flex h-5 items-center">
                      <div hlmSkeleton class="rounded-md h-3.5 w-16"></div>
                    </div>
                    <div
                      hlmSkeleton
                      data-slot="skeleton-input"
                      class="h-9 w-full rounded-lg pointer-coarse:h-11"
                    ></div>
                    <div>
                      <div class="flex h-5 items-center">
                        <div hlmSkeleton class="rounded-md h-3.5 w-full"></div>
                      </div>
                      <div class="flex h-5 items-center">
                        <div hlmSkeleton class="rounded-md h-3.5 w-full"></div>
                      </div>
                      <div class="flex h-5 items-center">
                        <div hlmSkeleton class="rounded-md h-3.5 w-24"></div>
                      </div>
                    </div>
                  </div>
                }
                <div>
                  <div class="mb-1.5 flex h-5 items-center">
                    <div hlmSkeleton class="rounded-md h-3.5 w-16"></div>
                  </div>
                  <div class="flex flex-wrap gap-2">
                    @for (chip of skeletonChips; track chip) {
                      <div
                        hlmSkeleton
                        data-slot="skeleton-chip"
                        class="h-9 w-24 rounded-full pointer-coarse:h-11"
                      ></div>
                    }
                  </div>
                </div>
                <div>
                  <div class="flex h-5 items-center">
                    <div hlmSkeleton class="rounded-md h-3.5 w-20"></div>
                  </div>
                  <div
                    data-slot="skeleton-location"
                    class="mt-3 flex h-5 items-center gap-3 pointer-coarse:h-11"
                  >
                    <div hlmSkeleton class="size-4 shrink-0 rounded-sm"></div>
                    <div hlmSkeleton class="rounded-md h-3.5 w-48 max-w-full"></div>
                  </div>
                </div>
              </div>
            </div>
          }
        </section>
      </div>
      <app-publish-league-dialog (dismissed)="publishDismissed($event)" />
    }
  `,
})
export class AdminLeagues {
  private readonly context = inject(AdminContext);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly landing = inject(CreateFormLanding);

  protected readonly organization = this.context.organization;
  protected readonly jumpClass = `${OUTLINE_BUTTON} lg:hidden`;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly placeholders = [1, 2, 3];
  protected readonly skeletonFields = [1, 2];
  protected readonly skeletonChips = [1, 2, 3];

  private readonly list = injectQuery(api.leagues.listForAdmin, () => {
    const organization = this.context.organization();
    return organization ? { organizationId: organization.organizationId } : skipToken;
  });

  private readonly locationList = injectQuery(api.locations.listForAdmin, () => {
    const organization = this.context.organization();
    return organization ? { organizationId: organization.organizationId } : skipToken;
  });

  protected readonly rows = computed(() => this.list.value());
  protected readonly failed = computed(() => this.list.error() !== undefined);
  protected readonly locations = computed(() => this.locationList.value());
  protected readonly locationsFailed = computed(() => this.locationList.error() !== undefined);
  protected readonly locationsLoading = computed(
    () => this.locations() === undefined && !this.locationsFailed(),
  );
  protected readonly createPath = computed(
    () => `${adminPath(this.context.slug(), 'leagues')}#create-league`,
  );
  protected readonly locationsPath = computed(() => adminPath(this.context.slug(), 'locations'));

  protected leaguePath(leagueSlug: string): string {
    return leaguePath(this.context.slug(), leagueSlug);
  }

  private readonly createSection = viewChild<ElementRef<HTMLElement>>('createSection');
  private readonly locationsAlertHost = viewChild<unknown, ElementRef<HTMLElement>>(
    'locationsAlert',
    { read: ElementRef },
  );
  private readonly sectionJump = injectSectionJump((section) => {
    for (const selector of NAME_THEN_GO_TO_LOCATIONS_THEN_ALERT) {
      const target = section.querySelector<HTMLElement>(selector);
      if (target) return target;
    }
    return null;
  });
  private readonly publishDialog = viewChild(PublishLeagueDialog);
  private readonly publishedNotice = viewChild<AdminAlert>('publishedNotice');

  protected readonly published = signal<PublishTarget | null>(null);
  protected readonly publishOpen = computed(() => this.publishDialog()?.isOpen() ?? false);
  protected readonly publicPath = computed(() => {
    const league = this.published();
    return league ? publicLeaguePath(this.context.slug(), league.slug) : '';
  });

  protected readonly skeletonShown = signal(true);

  protected readonly offline = injectAdminTabOffline({
    section: 'leagues',
    queries: () => [this.list, this.locationList],
  });

  constructor() {
    bindAdminTitle('Leagues', { offline: this.offline.shown });
    effect(() => this.landOnceItsTargetRenders());
    keepFocusWhenAlertGoes(
      () => this.locationsAlertHost()?.nativeElement,
      () => this.createSection()?.nativeElement,
    );
    // WebKit moves the scroll when the content's arrival and the skeleton's removal reach the same
    // layout, so the skeleton goes one render later, after a layout with both in the page.
    afterRenderEffect({
      earlyRead: () => {
        if (!this.locationsLoading()) this.createSection()?.nativeElement.getBoundingClientRect();
      },
      write: () => this.skeletonShown.set(this.locationsLoading()),
    });
  }

  private landOnceItsTargetRenders(): void {
    if (!this.landing.pending() || this.locationsLoading()) return;
    const section = this.createSection()?.nativeElement;
    if (!section) return;
    this.landing.settle();
    afterNextRender(() => this.sectionJump.jump(section), { injector: this.injector });
  }

  protected publish(row: PublishTarget): void {
    this.published.set(null);
    this.publishDialog()?.open({ leagueId: row.leagueId, name: row.name, slug: row.slug });
  }

  /** A published league moves focus to the status, because the button that had it is gone; a dialog that was cancelled puts focus back on that row's Publish button. */
  protected publishDismissed(outcome: PublishOutcome): void {
    if (outcome.published) {
      this.published.set({
        leagueId: outcome.leagueId,
        name: outcome.name,
        slug: outcome.slug,
      });
      afterNextRender(() => this.publishedNotice()?.focus(), { injector: this.injector });
      return;
    }
    afterNextRender(
      () =>
        this.host.nativeElement
          .querySelector<HTMLElement>(`button[data-league-id="${outcome.leagueId}"]`)
          ?.focus(),
      { injector: this.injector },
    );
  }

  protected jumpToForm(event: MouseEvent): void {
    if (!isPlainClick(event)) return;
    const section = this.createSection()?.nativeElement;
    if (!section) return;
    event.preventDefault();
    this.sectionJump.jump(section);
  }
}
