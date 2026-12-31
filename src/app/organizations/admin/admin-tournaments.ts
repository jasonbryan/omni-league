import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCalendarDays, lucidePlus, lucideSwords } from '@ng-icons/lucide';
import { map } from 'rxjs';
import {
  DRAFTS_STAY_OPEN,
  programTypeClosedReason,
  programTypeClosedTitle,
} from '../../../../convex/lib/programTypesOpen';
import { api, injectQuery, skipToken } from '../../core/data/convex';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { seasonDates } from '../league/season-dates';
import { AdminAlert } from './admin-alert';
import { injectPublishableType } from './publishable-type';
import { AdminContext, bindAdminTitle } from './admin-context';
import { injectAdminTabOffline } from './admin-tab-offline';
import { NotSavedView } from '../../offline/not-saved-view';
import { adminPath } from './admin-path';
import { NOTICE_LINK, ROW_TITLE_LINK } from './link-classes';
import { tournamentPath } from './tournament-path';
import {
  ProgramFilterBar,
  ProgramFilterBarSkeleton,
  injectProgramFilters,
} from './program-filter-bar';
import { runsOf } from '../../../../convex/lib/programStatus';
import { ProgramStatusBadge } from './program-status-badge';
import { PRIMARY_BUTTON } from './button-classes';
import { CreatePanel, type CreatedProgram } from './create-panel';
import { TournamentCreateForm } from './tournament-create-form';

@Component({
  selector: 'app-admin-tournaments',
  imports: [
    NotSavedView,
    AdminAlert,
    CreatePanel,
    HlmCard,
    HlmSkeleton,
    NgIcon,
    ProgramFilterBar,
    ProgramFilterBarSkeleton,
    ProgramStatusBadge,
    RouterLink,
    TournamentCreateForm,
  ],
  providers: [
    provideIcons({
      lucideCalendarDays,
      lucidePlus,
      lucideSwords,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': 'offline.hostClass()' },
  template: `
    @if (offline.shown()) {
      <app-not-saved-view body="signedIn" [retryHref]="offline.retryHref()" />
    } @else if (organization(); as organization) {
      <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div class="min-w-0">
          <p class="text-sm font-medium text-muted-foreground">{{ organization.name }}</p>
          <h1 class="mt-1 text-2xl font-semibold tracking-tight text-balance md:text-3xl">
            Tournaments
          </h1>
          <p class="mt-2 max-w-2xl text-sm text-muted-foreground">
            A tournament is a one-time event with a bracket. Drafts are visible only to your staff.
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
          <ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />Create a
          tournament
        </button>
      </div>
      <section
        aria-labelledby="tournaments-heading"
        hlmCard
        size="bare"
        class="mt-6 overflow-hidden"
      >
        <div
          class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
        >
          <h2 id="tournaments-heading" class="font-semibold">Tournaments</h2>
        </div>
        @if (created(); as created) {
          <div class="border-b border-border px-4 py-3 md:px-5">
            <app-admin-alert
              kind="success"
              [title]="created.name + ' created.'"
              description="It stays a draft until you publish it."
              ><a [routerLink]="tournamentHref(created.slug)" [class]="noticeLink"
                >Open {{ created.name }}</a
              ></app-admin-alert
            >
          </div>
        }
        @if (failed()) {
          <div class="px-4 py-4 md:px-5">
            <app-admin-alert
              kind="error"
              title="The tournaments could not be loaded."
              description="Check your connection and try again."
            />
          </div>
        } @else if (filtered(); as filtered) {
          @if (closed()) {
            <div class="px-4 pt-4 md:px-5">
              <app-admin-alert
                kind="info"
                [title]="closedTitle"
                [description]="closedDescription"
              />
            </div>
          }
          @if (filtered.total > 0) {
            <app-program-filter-bar [view]="filtered" [noun]="nouns" />
            @if (filtered.matching.length > 0) {
              <ul id="tournaments-list" role="list" class="divide-y divide-border">
                @for (row of filtered.matching; track row.tournamentId) {
                  <li class="px-4 py-3.5 md:px-5">
                    <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                      <h3 class="me-1 font-medium">
                        <a [routerLink]="tournamentHref(row.slug)" [class]="rowLink">{{
                          row.name
                        }}</a>
                      </h3>
                      <app-program-status-badge [status]="row.shownStatus" />
                    </div>
                    <p class="mt-1.5 flex items-start gap-1.5 text-sm text-muted-foreground">
                      <ng-icon
                        name="lucideCalendarDays"
                        class="mt-0.5 shrink-0 text-base"
                        aria-hidden="true"
                      /><span
                        ><span class="sr-only">Dates: </span
                        >{{ dates(row.startDate, row.endDate) }}</span
                      >
                    </p>
                  </li>
                }
              </ul>
            }
          } @else {
            <div class="flex flex-col items-center px-6 py-10 text-center">
              <span
                class="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground"
                ><ng-icon name="lucideSwords" class="text-xl" aria-hidden="true"
              /></span>
              <p class="mt-4 font-medium">No tournaments yet</p>
              <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
                Create a tournament to run a one-time event with a bracket.
              </p>
            </div>
          }
        } @else {
          <p role="status" class="sr-only">Loading the tournaments.</p>
          <app-program-filter-bar-skeleton programType="tournament" />
          <div aria-hidden="true" class="divide-y divide-border">
            @for (placeholder of placeholders; track placeholder) {
              <div class="flex gap-3 px-4 py-3.5 md:px-5">
                <div class="flex-1">
                  <div hlmSkeleton class="rounded-md h-4 w-48 max-w-full"></div>
                  <div hlmSkeleton class="rounded-md mt-2 h-3.5 w-64 max-w-full"></div>
                </div>
              </div>
            }
          </div>
        }
      </section>
      <app-create-panel
        kind="tournament"
        noun="tournament"
        [locations]="locations()"
        [locationsFailed]="locationsFailed()"
        [locationsPath]="locationsPath()"
        [opener]="createButton"
        [busy]="createForm()?.saving() ?? false"
        [waitingFor]="copyLoading() ? 'Loading the tournament to copy.' : null"
        [requestedBy]="requestedCopy()"
      >
        <ng-template>
          @if (copyFailed()) {
            <div class="px-4 pt-4 md:px-5 md:pt-5">
              <app-admin-alert
                kind="error"
                title="The tournament to copy could not be loaded."
                description="The form is empty. Check your connection and reload to try again."
              />
            </div>
          }
          <app-tournament-create-form
            [organizationId]="organization.organizationId"
            [organizationName]="organization.name"
            [locations]="locations()!"
            [copy]="copySource()"
            (created)="tournamentCreated($event)"
          />
        </ng-template>
      </app-create-panel>
    }
  `,
})
export class AdminTournaments {
  private readonly context = inject(AdminContext);

  protected readonly organization = this.context.organization;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly noticeLink = NOTICE_LINK;
  protected readonly placeholders = [1, 2, 3];
  protected readonly dates = seasonDates;
  protected readonly rowLink = ROW_TITLE_LINK;
  protected readonly nouns = { one: 'tournament', many: 'tournaments' };

  private readonly list = injectQuery(api.tournaments.listForOrganization, () => {
    const organization = this.context.organization();
    return organization
      ? { organizationId: organization.organizationId, withArchived: true }
      : skipToken;
  });

  private readonly locationList = injectQuery(api.locations.listForAdmin, () => {
    const organization = this.context.organization();
    return organization ? { organizationId: organization.organizationId } : skipToken;
  });

  private readonly publishable = injectPublishableType('tournament');
  protected readonly closed = this.publishable.closed;
  protected readonly closedTitle = programTypeClosedTitle('tournament');
  protected readonly closedDescription = `${programTypeClosedReason('tournament')} ${DRAFTS_STAY_OPEN}`;
  // The list waits for the answer, so the note never pushes the rows down when it arrives.
  private readonly programs = injectProgramFilters('tournament', () =>
    this.publishable.waiting()
      ? undefined
      : this.list.value()?.map((tournament) => ({
          ...tournament,
          runs: runsOf(tournament),
        })),
  );
  protected readonly filtered = this.programs.view;
  protected readonly failed = computed(() => this.list.error() !== undefined);
  protected readonly locations = computed(() => this.locationList.value());
  protected readonly locationsFailed = computed(() => this.locationList.error() !== undefined);

  private readonly route = inject(ActivatedRoute);
  private readonly copyOf = toSignal(
    this.route.queryParamMap.pipe(map((params) => params.get('copyOf') ?? '')),
    { requireSync: true },
  );
  private readonly fragment = toSignal(this.route.fragment, { requireSync: true });
  // With a fragment the landing opens the panel, so a choice made while it loads cancels both.
  protected readonly requestedCopy = computed(() =>
    this.fragment() === null ? this.copyOf() : '',
  );
  private readonly source = injectQuery(api.tournaments.getForCopy, () => {
    const organization = this.context.organization();
    const slug = this.copyOf();
    return organization && slug !== '' ? { organizationSlug: organization.slug, slug } : skipToken;
  });
  protected readonly copySource = computed(() =>
    this.copyOf() === '' ? null : (this.source.value() ?? null),
  );
  protected readonly copyFailed = computed(() => this.source.error() !== undefined);
  protected readonly copyLoading = computed(
    () => this.copyOf() !== '' && this.source.value() === undefined && !this.copyFailed(),
  );
  protected tournamentHref(slug: string): string {
    return tournamentPath(this.context.slug(), slug);
  }
  protected readonly locationsPath = computed(() => adminPath(this.context.slug(), 'locations'));

  private readonly createPanel = viewChild(CreatePanel);
  protected readonly createForm = viewChild(TournamentCreateForm);
  protected readonly created = signal<CreatedProgram | null>(null);

  protected readonly offline = injectAdminTabOffline({
    section: 'tournaments',
    queries: () => [this.list, this.locationList, ...(this.copyOf() === '' ? [] : [this.source])],
    queryString: () =>
      [
        this.copyOf() === '' ? '' : `copyOf=${encodeURIComponent(this.copyOf())}`,
        this.programs.queryString(),
      ]
        .filter(Boolean)
        .join('&'),
  });

  constructor() {
    bindAdminTitle('Tournaments', { offline: this.offline.shown });
  }

  protected startCreate(): void {
    this.created.set(null);
    this.createPanel()?.open();
  }

  protected tournamentCreated(tournament: CreatedProgram): void {
    this.createPanel()?.created(() => {
      this.created.set(tournament);
    });
  }
}
