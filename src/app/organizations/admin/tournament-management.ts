import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCalendarClock,
  lucideCalendarDays,
  lucideCopy,
  lucideGlobe,
  lucideMapPin,
  lucidePencil,
  lucideUsers,
} from '@ng-icons/lucide';
import { formatCalendarDate } from '../../../../convex/lib/seasonInput';
import { editableOf, sameEditable } from '../../../../convex/lib/tournamentEdit';
import { everyTeamPrice, teamPriceRules } from '../../../../convex/lib/teamPricing';
import { api, injectMutation } from '../../core/data/convex';
import { NotFoundView } from '../../not-found/not-found-view';
import { ServerErrorView } from '../../server-error/server-error-view';
import { HlmBadge } from '../../ui/badge';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { seasonDates } from '../league/season-dates';
import { TOURNAMENT_PRICE_TEXTS } from '../prices/price-text';
import { PricesCard } from '../prices/prices-card';
import type { ProgramPricing, SavePrices } from '../prices/program-pricing';
import { publicProgramNames } from '../public-program/public-program-names';
import { publicProgramPath } from '../public-program/public-program-path';
import { programTypeClosedNote } from '../../../../convex/lib/programTypesOpen';
import { mayInOrganization } from '../../../../convex/lib/permissions';
import { AdminAlert } from './admin-alert';
import { adminPath } from './admin-path';
import { ArchiveProgram } from './archive-program';
import { ArchivedNotice } from './archived-notice';
import { BracketPanel } from './bracket-panel';
import { FormPanel } from '../../core/forms/form-panel';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from './button-classes';
import { PoolBracketPanel } from './pool-bracket-panel';
import { PoolsPanel } from './pools-panel';
import {
  PublishTournamentDialog,
  type PublishTournamentOutcome,
} from './publish-tournament-dialog';
import { TournamentDetailsForm, type EarlierDetails } from './tournament-details-form';
import { TournamentEditLanding } from './tournament-edit-landing';
import { TournamentTeams } from './tournament-teams';
import { TournamentContext } from './tournament-context';
import { tournamentPath } from './tournament-path';
import { inputErrorOf } from './tournament-form';
import { SavedNotice, type SavedChange } from './saved-notice';
import { WaitlistPanel } from './waitlist-panel';
import { PageTitle } from '../../core/page-title';
import { injectProgramArchived } from './program-archived';
import { ProgramBreadcrumb } from './program-breadcrumb';
import { ProgramStatusBadge } from './program-status-badge';
import { ProgramNoAccess } from './program-no-access';
import { paymentsViewer } from './payments-viewer';

const DRAFT_DESCRIPTION = 'Only your staff can see it. Publish it to put its page online.';
const UNDO_FAILED = 'The earlier details could not be restored. Try again.';

interface DetailsSave extends SavedChange {
  earlier: EarlierDetails;
}

@Component({
  selector: 'app-tournament-management',
  imports: [
    ProgramBreadcrumb,
    ProgramNoAccess,
    ProgramStatusBadge,
    AdminAlert,
    ArchiveProgram,
    ArchivedNotice,
    BracketPanel,
    FormPanel,
    HlmBadge,
    HlmCard,
    HlmSkeleton,
    NgIcon,
    NotFoundView,
    PoolBracketPanel,
    PoolsPanel,
    PricesCard,
    PublishTournamentDialog,
    RouterLink,
    SavedNotice,
    ServerErrorView,
    TournamentDetailsForm,
    TournamentTeams,
    WaitlistPanel,
  ],
  providers: [
    provideIcons({
      lucideCalendarClock,
      lucideCalendarDays,
      lucideCopy,
      lucideGlobe,
      lucideMapPin,
      lucidePencil,
      lucideUsers,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'block',
    '[attr.inert]': 'publishOpen() || archiveOpen() || panelDialogOpen() ? "" : null',
  },
  template: `
    @switch (state()) {
      @case ('ready') {
        @if (tournament(); as tournament) {
          <div class="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8">
            <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
              <div class="min-w-0">
                <app-program-breadcrumb
                  programType="tournament"
                  [role]="tournament.role"
                  [organizationName]="tournament.organization.name"
                  [organizationSlug]="tournament.organization.slug"
                  [name]="tournament.name"
                  [slug]="tournament.slug"
                />
                <h1 class="mt-1 text-2xl font-semibold tracking-tight text-balance md:text-3xl">
                  {{ tournament.name }}
                </h1>
                <div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  <app-program-status-badge [status]="tournament.status" />
                  <span hlmBadge variant="muted">{{ tournament.sportName }}</span>
                </div>
                <p class="mt-2 font-medium" data-slot="tournament-division">
                  {{ tournament.divisionLabel }}
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                @if (managesOrganization()) {
                  <a
                    [routerLink]="copyPath()"
                    [queryParams]="{ copyOf: tournament.slug }"
                    fragment="create-tournament"
                    data-slot="button"
                    [class]="outlineButton"
                    ><ng-icon name="lucideCopy" data-icon="inline-start" aria-hidden="true" />Copy
                    to a new tournament</a
                  >
                }
                <app-archive-program
                  programType="tournament"
                  [program]="tournament"
                  [notice]="archivedNotice"
                  (opened)="published.set(false)"
                />
                @if (tournament.status === 'published') {
                  <a
                    [routerLink]="publicPath()"
                    [state]="names()"
                    data-slot="button"
                    [class]="outlineButton"
                    ><ng-icon name="lucideGlobe" data-icon="inline-start" aria-hidden="true" />View
                    public page</a
                  >
                } @else if (!archived() && !publishClosed()) {
                  <button
                    #publishButton
                    type="button"
                    data-slot="button"
                    aria-haspopup="dialog"
                    [class]="primaryButton"
                    (click)="publish()"
                  >
                    <ng-icon
                      name="lucideGlobe"
                      data-icon="inline-start"
                      aria-hidden="true"
                    />Publish
                  </button>
                }
              </div>
            </div>
            <app-archived-notice #archivedNotice programType="tournament" [program]="tournament" />
            @if (published() && !archived()) {
              <app-admin-alert
                #publishedNotice
                class="mt-6"
                kind="success"
                [title]="tournament.name + ' is published.'"
                description="Its page is public now."
                ><a [routerLink]="publicPath()" [state]="names()"
                  >View public page</a
                ></app-admin-alert
              >
            } @else if (tournament.status === 'draft') {
              <app-admin-alert
                class="mt-6"
                kind="info"
                title="This tournament is a draft"
                [description]="draftDescription()"
              />
            }
            <section
              aria-labelledby="details-heading"
              hlmCard
              size="bare"
              class="mt-6 overflow-hidden"
            >
              <div
                class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
              >
                <h2 id="details-heading" class="font-semibold">Details</h2>
                @if (!archived()) {
                  <button
                    #editButton
                    type="button"
                    data-slot="button"
                    aria-haspopup="dialog"
                    [class]="outlineButton"
                    (click)="startEdit(editButton)"
                  >
                    <ng-icon name="lucidePencil" data-icon="inline-start" aria-hidden="true" />Edit
                    details
                  </button>
                }
              </div>
              <app-saved-notice
                #savedNotice
                [change]="notice()"
                [offered]="undoOffered()"
                spacing="px-4 pt-4 md:px-5"
              />
              <dl class="grid py-1.5 sm:grid-cols-2">
                <div class="px-4 py-2.5 md:px-5">
                  <dt class="flex items-center gap-2 text-sm text-muted-foreground">
                    <ng-icon
                      name="lucideCalendarDays"
                      class="shrink-0 text-base"
                      aria-hidden="true"
                    />Dates
                  </dt>
                  <dd class="mt-1 font-medium">{{ dates() }}</dd>
                </div>
                <div class="px-4 py-2.5 md:px-5">
                  <dt class="flex items-center gap-2 text-sm text-muted-foreground">
                    <ng-icon
                      name="lucideCalendarClock"
                      class="shrink-0 text-base"
                      aria-hidden="true"
                    />Registration closes
                  </dt>
                  <dd class="mt-1 font-medium">{{ closes() }}</dd>
                </div>
                <div class="px-4 py-2.5 md:px-5">
                  <dt class="flex items-center gap-2 text-sm text-muted-foreground">
                    <ng-icon
                      name="lucideUsers"
                      class="shrink-0 text-base"
                      aria-hidden="true"
                    />Teams
                  </dt>
                  <dd class="mt-1 font-medium">Up to {{ tournament.maximumTeams }} teams</dd>
                  <dd class="text-sm text-muted-foreground">
                    Teams of at least {{ tournament.minimumRosterSize }} players
                  </dd>
                </div>
                @if (tournament.locations.length) {
                  <div class="px-4 py-2.5 md:px-5">
                    <dt class="flex items-center gap-2 text-sm text-muted-foreground">
                      <ng-icon
                        name="lucideMapPin"
                        class="shrink-0 text-base"
                        aria-hidden="true"
                      />{{ tournament.locations.length === 1 ? 'Location' : 'Locations' }}
                    </dt>
                    @for (location of tournament.locations; track location.name) {
                      <dd class="mt-1">
                        <span class="font-medium">{{ location.name }}</span>
                        <span class="block text-sm text-muted-foreground">{{
                          location.address
                        }}</span>
                      </dd>
                    }
                  </div>
                }
              </dl>
            </section>
            @if (pricing(); as pricing) {
              <app-prices-card class="mt-4 md:mt-6" [pricing]="pricing" [save]="savePrices" />
            }
            <app-tournament-teams
              class="mt-4 md:mt-6"
              [tournament]="tournament"
              [view]="teams()"
              [retryHref]="retryHref()"
            />
            <app-waitlist-panel
              class="mt-4 md:mt-6"
              subject="tournament"
              [waitlist]="waitlist()"
              [teamCount]="tournament.teamCount"
              [maxTeams]="tournament.maximumTeams"
              [promotionClosed]="tournament.bracketCreated"
              [paymentsViewer]="paymentsViewer()"
            />
            @if (tournament.structure === 'pools') {
              <app-pools-panel
                class="mt-4 md:mt-6"
                [tournament]="tournament"
                [view]="pools()"
                [retryHref]="retryHref()"
              />
              <app-pool-bracket-panel
                class="mt-4 md:mt-6"
                [tournament]="tournament"
                [view]="poolBracket()"
                [retryHref]="retryHref()"
              />
            } @else {
              <app-bracket-panel
                class="mt-4 md:mt-6"
                [tournament]="tournament"
                [view]="bracket()"
                [retryHref]="retryHref()"
              />
            }
          </div>
          <app-publish-tournament-dialog
            [paymentsViewer]="paymentsViewer()"
            (dismissed)="publishDismissed($event)"
          />
          <app-form-panel
            #editPanel
            panelId="edit-details"
            heading="Edit details"
            [busy]="detailsForm()?.saving() ?? false"
          >
            <ng-template>
              <app-tournament-details-form [tournament]="tournament" (saved)="saved($event)" />
            </ng-template>
          </app-form-panel>
        }
      }
      @case ('loading') {
        <div class="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8">
          <p role="status" class="sr-only">Loading the tournament.</p>
          <div hlmSkeleton aria-hidden="true" class="rounded-md h-4 w-56 max-w-full"></div>
          <div hlmSkeleton aria-hidden="true" class="rounded-md mt-3 h-8 w-64 max-w-full"></div>
          <div hlmSkeleton aria-hidden="true" class="rounded-md mt-3 h-5 w-40"></div>
          <div aria-hidden="true" hlmCard size="bare" class="mt-6 overflow-hidden">
            <div class="border-b border-border px-4 py-3 md:px-5">
              <div hlmSkeleton aria-hidden="true" class="rounded-md h-5 w-24"></div>
            </div>
            <div class="grid py-1.5 sm:grid-cols-2">
              @for (row of rows; track row) {
                <div class="px-4 py-2.5 md:px-5">
                  <div hlmSkeleton aria-hidden="true" class="rounded-md h-3.5 w-24"></div>
                  <div
                    hlmSkeleton
                    aria-hidden="true"
                    class="rounded-md mt-2 h-4 w-48 max-w-full"
                  ></div>
                </div>
              }
            </div>
          </div>
        </div>
      }
      @case ('forbidden') {
        <app-program-no-access programType="tournament" />
      }
      @case ('not-found') {
        <app-not-found-view />
      }
      @default {
        <app-server-error-view [retryHref]="retryHref()" />
      }
    }
  `,
})
export class TournamentManagement {
  private readonly context = inject(TournamentContext);
  private readonly injector = inject(Injector);
  private readonly pageTitle = inject(PageTitle);
  private readonly landing = inject(TournamentEditLanding);
  private readonly setPrices = injectMutation(api.tournaments.setPrices);
  private readonly undoDetails = injectMutation(api.tournaments.undoUpdateDetails);

  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly publishClosed = this.context.publishClosed;
  protected readonly draftDescription = computed(() =>
    this.publishClosed() ? programTypeClosedNote('tournament') : DRAFT_DESCRIPTION,
  );
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly rows = [1, 2, 3, 4];

  protected readonly state = this.context.state;
  protected readonly tournament = this.context.tournament;
  protected readonly archived = injectProgramArchived();
  protected readonly managesOrganization = computed(() =>
    mayInOrganization(this.tournament()?.role, 'manageOrganization'),
  );
  protected readonly waitlist = this.context.waitlist;
  protected readonly teams = this.context.teams;
  protected readonly bracket = this.context.bracket;
  protected readonly pools = this.context.pools;
  protected readonly poolBracket = this.context.poolBracket;
  protected readonly pricing = computed<ProgramPricing | null>(() => {
    const tournament = this.tournament();
    if (!tournament) return null;
    const floorCents = tournament.priceLimits?.floorCents;
    return {
      rules: teamPriceRules(tournament.minimumRosterSize, floorCents),
      prices: everyTeamPrice(tournament),
      floorCents,
      locked: tournament.pricesLocked,
      available: tournament.pricesAvailable,
      texts: TOURNAMENT_PRICE_TEXTS,
    };
  });
  protected readonly savePrices: SavePrices = ({ prices, expected }) =>
    this.setPrices.run({
      tournamentId: this.tournament()!.tournamentId,
      ...everyTeamPrice(prices),
      expected: everyTeamPrice(expected),
    });
  protected readonly paymentsViewer = computed(() => {
    const tournament = this.tournament();
    return paymentsViewer(tournament?.role, tournament?.organization.slug ?? '');
  });
  protected readonly dates = computed(() => {
    const tournament = this.tournament();
    return tournament ? seasonDates(tournament.startDate, tournament.endDate) : '';
  });
  protected readonly closes = computed(() => {
    const tournament = this.tournament();
    return tournament ? formatCalendarDate(tournament.registrationDeadline) : '';
  });
  protected readonly publicPath = computed(() => {
    const tournament = this.tournament();
    return tournament
      ? publicProgramPath('tournament', tournament.organization.slug, tournament.slug)
      : '';
  });
  protected readonly copyPath = computed(() => {
    const tournament = this.tournament();
    return tournament ? adminPath(tournament.organization.slug, 'tournaments') : '';
  });
  protected readonly names = computed(() => {
    const tournament = this.tournament();
    return tournament
      ? publicProgramNames('tournament', tournament.organization, tournament)
      : undefined;
  });
  protected readonly retryHref = computed(() =>
    tournamentPath(this.context.orgSlug(), this.context.tournamentSlug()),
  );

  private readonly editButton = viewChild<ElementRef<HTMLButtonElement>>('editButton');
  private readonly editPanel = viewChild<FormPanel>('editPanel');
  private readonly savedNotice = viewChild<SavedNotice>('savedNotice');
  protected readonly detailsForm = viewChild(TournamentDetailsForm);
  private readonly publishButton = viewChild<ElementRef<HTMLButtonElement>>('publishButton');
  private readonly publishDialog = viewChild(PublishTournamentDialog);
  private readonly publishedNotice = viewChild<AdminAlert>('publishedNotice');
  private readonly teamsPanel = viewChild(TournamentTeams);
  private readonly bracketPanel = viewChild(BracketPanel);
  private readonly poolsPanel = viewChild(PoolsPanel);
  private readonly poolBracketPanel = viewChild(PoolBracketPanel);

  protected readonly published = signal(false);
  private readonly tournamentId = computed(() => this.tournament()?.tournamentId);
  protected readonly notice = linkedSignal<string | undefined, DetailsSave | null>({
    source: this.tournamentId,
    computation: () => null,
  });
  // Someone else's save leaves the tournament holding neither set of values, and Undo would revert it.
  protected readonly undoOffered = computed(() => {
    const notice = this.notice();
    const tournament = this.tournament();
    if (!notice || !tournament) return false;
    const held = editableOf(tournament);
    const { written, earlier } = notice.earlier;
    return sameEditable(held, written) || sameEditable(held, earlier);
  });
  protected readonly publishOpen = computed(() => this.publishDialog()?.isOpen() ?? false);
  private readonly archiveProgram = viewChild(ArchiveProgram);
  protected readonly archiveOpen = computed(() => this.archiveProgram()?.isOpen() ?? false);
  protected readonly panelDialogOpen = computed(
    () =>
      (this.teamsPanel()?.dialogOpen() ?? false) ||
      (this.bracketPanel()?.dialogOpen() ?? false) ||
      (this.poolsPanel()?.dialogOpen() ?? false) ||
      (this.poolBracketPanel()?.dialogOpen() ?? false),
  );

  constructor() {
    effect(() => this.landOnceAnswered());
    // The no-access and not-found views set their own title.
    effect(() => {
      const tournament = this.tournament();
      if (tournament) {
        this.pageTitle.set([tournament.name, tournament.organization.name]);
      }
    });
  }

  private landOnceAnswered(): void {
    if (!this.landing.pending()) return;
    const state = this.state();
    if (state === 'loading') return;
    this.landing.settle();
    if (state !== 'ready') return;
    afterNextRender(
      () => {
        const opener = this.editButton()?.nativeElement;
        if (opener) this.startEdit(opener);
      },
      { injector: this.injector },
    );
  }

  /** Waits for a running Undo, which would otherwise put back values under the open form. */
  protected startEdit(opener: HTMLElement): void {
    if (this.savedNotice()?.undoing()) return;
    this.notice.set(null);
    this.editPanel()?.open(opener);
  }

  protected saved(earlier: EarlierDetails): void {
    const { tournamentId } = this.tournament()!;
    this.editPanel()?.close({
      onClosed: () =>
        this.notice.set({
          earlier,
          saved: 'Details saved.',
          undo: {
            restored: 'Earlier details restored.',
            run: () => this.undoDetails.run({ tournamentId, ...earlier }),
            failureOf: (failure) => ({ message: inputErrorOf(failure)?.message ?? UNDO_FAILED }),
          },
        }),
      whenOpenerGone: () => this.savedNotice()?.focus(),
    });
  }

  protected publish(): void {
    const tournament = this.tournament();
    if (!tournament) return;
    this.published.set(false);
    this.publishDialog()?.open({ tournamentId: tournament.tournamentId, name: tournament.name });
  }

  /** A published tournament moves focus to the status, because the button that had it is gone; a dialog that was cancelled puts focus back on Publish. */
  protected publishDismissed(outcome: PublishTournamentOutcome): void {
    if (outcome.published) {
      this.published.set(true);
      afterNextRender(() => this.publishedNotice()?.focus(), { injector: this.injector });
      return;
    }
    afterNextRender(() => this.publishButton()?.nativeElement.focus(), {
      injector: this.injector,
    });
  }
}
