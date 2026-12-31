import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideGlobe, lucideMapPin, lucidePlus, lucideTrophy } from '@ng-icons/lucide';
import { api, injectQuery, skipToken } from '../../core/data/convex';
import { leaguePath } from '../league/league-path';
import { publicLeaguePath } from '../public-league/public-league-path';
import { AdminAlert } from './admin-alert';
import { AdminContext, bindAdminTitle } from './admin-context';
import { injectAdminTabOffline } from './admin-tab-offline';
import { NotSavedView } from '../../offline/not-saved-view';
import { adminPath } from './admin-path';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from './button-classes';
import { CreatePanel, type CreatedProgram } from './create-panel';
import { HlmBadge } from '../../ui/badge';
import { LeagueCreateForm } from './league-create-form';
import { NOTICE_LINK } from './link-classes';
import {
  ProgramFilterBar,
  ProgramFilterBarSkeleton,
  injectProgramFilters,
} from './program-filter-bar';
import { ProgramStatusBadge } from './program-status-badge';
import {
  PublishLeagueDialog,
  type PublishOutcome,
  type PublishTarget,
} from './publish-league-dialog';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';

@Component({
  selector: 'app-admin-leagues',
  imports: [
    NotSavedView,
    AdminAlert,
    CreatePanel,
    HlmBadge,
    HlmCard,
    HlmSkeleton,
    LeagueCreateForm,
    NgIcon,
    ProgramFilterBar,
    ProgramFilterBarSkeleton,
    ProgramStatusBadge,
    PublishLeagueDialog,
    RouterLink,
  ],
  providers: [
    provideIcons({
      lucideGlobe,
      lucideMapPin,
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
        <button
          #createButton
          type="button"
          data-slot="button"
          aria-haspopup="dialog"
          [class]="primaryButton"
          (click)="startCreate()"
        >
          <ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />Create a league
        </button>
      </div>
      <section aria-labelledby="leagues-heading" hlmCard size="bare" class="mt-6 overflow-hidden">
        <div
          class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
        >
          <h2 id="leagues-heading" class="font-semibold">Leagues</h2>
        </div>
        @if (created(); as created) {
          <div class="border-b border-border px-4 py-3 md:px-5">
            <app-admin-alert
              kind="success"
              [title]="created.name + ' created as a draft.'"
              description="Only your staff see it until you publish it."
              ><a [routerLink]="leaguePath(created.slug)" [class]="noticeLink"
                >Add the first season</a
              ></app-admin-alert
            >
          </div>
        }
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
        } @else if (filtered(); as filtered) {
          @if (filtered.total > 0) {
            <app-program-filter-bar [view]="filtered" [noun]="nouns" />
            @if (filtered.matching.length > 0) {
              <ul id="leagues-list" role="list" class="divide-y divide-border">
                @for (row of filtered.matching; track row.leagueId) {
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
                        <app-program-status-badge [status]="row.shownStatus" />
                        <span hlmBadge variant="muted">{{ row.sportName }}</span>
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
                    @if (row.status === 'draft') {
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
            }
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
          <app-program-filter-bar-skeleton programType="league" />
          <div aria-hidden="true" class="divide-y divide-border">
            @for (placeholder of placeholders; track placeholder) {
              <div class="flex gap-3 px-4 py-3.5 md:px-5">
                <div class="flex-1">
                  <div hlmSkeleton aria-hidden="true" class="rounded-md h-4 w-48 max-w-full"></div>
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
      <app-create-panel
        kind="league"
        noun="league"
        [locations]="locations()"
        [locationsFailed]="locationsFailed()"
        [locationsPath]="locationsPath()"
        [opener]="createButton"
        [busy]="createForm()?.saving() ?? false"
      >
        <ng-template>
          <app-league-create-form
            [organizationId]="organization.organizationId"
            [organizationName]="organization.name"
            [organizationSlug]="organization.slug"
            [locations]="locations()!"
            (created)="leagueCreated($event)"
          />
        </ng-template>
      </app-create-panel>
      <app-publish-league-dialog (dismissed)="publishDismissed($event)" />
    }
  `,
})
export class AdminLeagues {
  private readonly context = inject(AdminContext);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly organization = this.context.organization;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly noticeLink = NOTICE_LINK;
  protected readonly placeholders = [1, 2, 3];

  private readonly list = injectQuery(api.leagues.listForAdmin, () => {
    const organization = this.context.organization();
    return organization
      ? { organizationId: organization.organizationId, withArchived: true }
      : skipToken;
  });

  private readonly locationList = injectQuery(api.locations.listForAdmin, () => {
    const organization = this.context.organization();
    return organization ? { organizationId: organization.organizationId } : skipToken;
  });

  protected readonly nouns = { one: 'league', many: 'leagues' };
  private readonly programs = injectProgramFilters('league', () =>
    this.list.value()?.map((league) => ({
      ...league,
      runs: league.seasonDates,
    })),
  );
  protected readonly filtered = this.programs.view;
  protected readonly failed = computed(() => this.list.error() !== undefined);
  protected readonly locations = computed(() => this.locationList.value());
  protected readonly locationsFailed = computed(() => this.locationList.error() !== undefined);
  protected readonly locationsPath = computed(() => adminPath(this.context.slug(), 'locations'));

  protected leaguePath(leagueSlug: string): string {
    return leaguePath(this.context.slug(), leagueSlug);
  }

  private readonly createPanel = viewChild(CreatePanel);
  protected readonly createForm = viewChild(LeagueCreateForm);
  private readonly publishDialog = viewChild(PublishLeagueDialog);
  private readonly publishedNotice = viewChild<AdminAlert>('publishedNotice');

  protected readonly published = signal<PublishTarget | null>(null);
  protected readonly publishOpen = computed(() => this.publishDialog()?.isOpen() ?? false);
  protected readonly publicPath = computed(() => {
    const league = this.published();
    return league ? publicLeaguePath(this.context.slug(), league.slug) : '';
  });

  protected readonly created = signal<CreatedProgram | null>(null);

  protected readonly offline = injectAdminTabOffline({
    section: 'leagues',
    queries: () => [this.list, this.locationList],
    queryString: () => this.programs.queryString(),
  });

  constructor() {
    bindAdminTitle('Leagues', { offline: this.offline.shown });
  }

  protected startCreate(): void {
    this.created.set(null);
    this.published.set(null);
    this.createPanel()?.open();
  }

  protected leagueCreated(league: CreatedProgram): void {
    this.createPanel()?.created(() => this.created.set(league));
  }

  protected publish(row: PublishTarget): void {
    this.published.set(null);
    this.created.set(null);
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
}
