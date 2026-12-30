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
  viewChildren,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCalendarClock,
  lucideCalendarDays,
  lucideCheck,
  lucideCircleCheck,
  lucideCircleDashed,
  lucideGlobe,
  lucideMapPin,
  lucidePencil,
  lucidePlus,
  lucideUsers,
} from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import {
  ageGroupLabel,
  customLevelLabel,
  formatLabel,
  genderLabel,
  levelLabel,
} from '../../../../convex/lib/divisions';
import { formatCalendarDate } from '../../../../convex/lib/seasonInput';
import { sportName } from '../../../../convex/lib/sports';
import { mayInOrganization } from '../../../../convex/lib/permissions';
import { api, injectMutation, injectQuery, skipToken } from '../../core/data/convex';
import { isPlainClick } from '../../shell/follow-link';
import { AdminAlert } from '../admin/admin-alert';
import { adminPath } from '../admin/admin-path';
import { ArchiveProgram } from '../admin/archive-program';
import { ArchivedNotice } from '../admin/archived-notice';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../admin/button-classes';
import { CREATED_STATUS, CREATED_TITLE } from '../admin/footer-status';
import { FormPanel } from '../../core/forms/form-panel';
import { inputErrorOf } from '../admin/league-form';
import { SavedNotice, type SavedChange } from '../admin/saved-notice';
import { HlmBadge } from '../../ui/badge';
import { ROW_TITLE_LINK } from '../admin/link-classes';
import { publicSeasonPath } from '../public-league/public-league-path';
import { LeagueContext, type OrganizerLeague } from './league-context';
import { LeagueDetailsForm, type EarlierLeague } from './league-details-form';
import { LeagueLanding, type LandingTarget } from './league-landing';
import { seasonManagementPath } from '../season-management/season-management-path';
import { leaguePath } from './league-path';
import { seasonDates } from './season-dates';
import { PublishSeasonDialog, type PublishSeasonOutcome } from './publish-season-dialog';
import { minimumRosterText, SeasonCreateForm, type CreatedSeason } from './season-create-form';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { injectProgramArchived } from '../admin/program-archived';
import { ProgramStatusBadge } from '../admin/program-status-badge';
import { ProgramBreadcrumb } from '../admin/program-breadcrumb';
import { paymentsViewer } from '../admin/payments-viewer';

const UNDO_FAILED = 'The earlier details could not be restored. Try again.';

interface DetailsSave extends SavedChange {
  earlier: EarlierLeague;
}

interface PublishedSeason {
  seasonId: Id<'seasons'>;
  name: string;
  slug: string;
}

/**
 * A draft league has no Publish buttons and no dialog: a note says why, and what to do depends on the role. An owner or admin gets a link to the Leagues page;
 * a manager is told to ask an owner or admin, with no link, because the admin area shows them the no-access view.
 */
@Component({
  selector: 'app-league-management',
  imports: [
    ProgramBreadcrumb,
    ProgramStatusBadge,
    AdminAlert,
    ArchiveProgram,
    ArchivedNotice,
    FormPanel,
    HlmBadge,
    HlmCard,
    HlmSkeleton,
    LeagueDetailsForm,
    NgIcon,
    PublishSeasonDialog,
    RouterLink,
    SavedNotice,
    SeasonCreateForm,
  ],
  providers: [
    provideIcons({
      lucideCalendarClock,
      lucideCalendarDays,
      lucideCheck,
      lucideCircleCheck,
      lucideCircleDashed,
      lucideGlobe,
      lucideMapPin,
      lucidePencil,
      lucidePlus,
      lucideUsers,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'block mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8',
    '[attr.inert]': 'publishOpen() || archiveOpen() ? "" : null',
  },
  template: `
    @if (league(); as league) {
      <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div class="min-w-0">
          <app-program-breadcrumb
            programType="league"
            [role]="league.role"
            [organizationName]="league.organization.name"
            [organizationSlug]="league.organization.slug"
            [name]="league.name"
            [slug]="league.slug"
          />
          <h1 class="mt-1 text-2xl font-semibold tracking-tight text-balance md:text-3xl">
            {{ league.name }}
          </h1>
          <div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <app-program-status-badge [status]="league.status" />
            <span hlmBadge variant="muted">{{ sport() }}</span>
          </div>
          @if (league.locationNames.length > 0) {
            <p class="flex items-start gap-1.5 text-sm text-muted-foreground mt-2">
              <ng-icon
                name="lucideMapPin"
                class="mt-0.5 shrink-0 text-base"
                aria-hidden="true"
              /><span
                ><span class="sr-only">{{
                  league.locationNames.length === 1 ? 'Location: ' : 'Locations: '
                }}</span
                >{{ league.locationNames.join(', ') }}</span
              >
            </p>
          }
          @if (league.division; as division) {
            <p class="mt-2 font-medium" data-slot="league-division">{{ division.label }}</p>
          }
        </div>
        <div class="flex flex-wrap gap-2">
          @if (!archived()) {
            <button
              #createButton
              type="button"
              data-slot="button"
              aria-haspopup="dialog"
              [class]="primaryButton"
              (click)="startCreate(createButton)"
            >
              <ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />Create a
              season
            </button>
            <button
              #detailsButton
              type="button"
              data-slot="button"
              aria-haspopup="dialog"
              [class]="outlineButton"
              (click)="startEdit(detailsButton)"
            >
              <ng-icon name="lucidePencil" data-icon="inline-start" aria-hidden="true" />Edit
              details
            </button>
          }
          <app-archive-program
            programType="league"
            [program]="league"
            [notice]="archivedNotice"
            (opened)="clearNotices()"
          />
        </div>
      </div>
      <app-archived-notice #archivedNotice programType="league" [program]="league" />
      <app-saved-notice
        #detailsNotice
        [change]="createPanelTells() ? null : detailsSave()"
        [offered]="undoOffered()"
        spacing="mt-6"
      />
      <div class="mt-6 flex flex-col gap-4 md:gap-6">
        <section aria-labelledby="seasons-heading" hlmCard size="bare" class="overflow-hidden">
          <div
            class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
          >
            <h2 id="seasons-heading" tabindex="-1" class="font-semibold">Seasons</h2>
          </div>
          @if (league.status === 'draft') {
            <div class="border-b border-border px-4 py-3 md:px-5">
              @if (managesOrganization()) {
                <app-admin-alert
                  kind="info"
                  title="Publish the league first"
                  description="Seasons of a draft league can’t be published."
                  ><a [routerLink]="leaguesPath()">Publish {{ league.name }} in Leagues</a>, then
                  come back to publish its seasons.</app-admin-alert
                >
              } @else {
                <app-admin-alert
                  kind="info"
                  title="Ask an owner or admin to publish the league"
                  description="Seasons of a draft league can’t be published. You can create and prepare seasons until the league is published."
                />
              }
            </div>
          }
          <div role="status" data-slot="created-status">
            @if (archived() ? null : created(); as season) {
              <div class="px-4 pt-3 md:px-5">
                <div #createdNotice tabindex="-1" [class]="createdClass">
                  <ng-icon
                    name="lucideCheck"
                    class="mt-0.5 shrink-0 text-base"
                    aria-hidden="true"
                  />
                  <div class="flex min-w-0 flex-wrap items-center gap-x-3">
                    <span
                      data-slot="created-title"
                      [class]="createdTitleClass"
                      style="display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere"
                      >{{ season.name }} created as a draft.</span
                    >
                    @if (publishable()) {
                      <button
                        type="button"
                        data-slot="button"
                        data-created-action
                        aria-haspopup="dialog"
                        [class]="outlineButton"
                        (click)="publishCreated(season, league.name)"
                      >
                        <ng-icon
                          name="lucideGlobe"
                          data-icon="inline-start"
                          aria-hidden="true"
                        />Publish season<span class="sr-only"> {{ season.name }}</span>
                      </button>
                    } @else {
                      <a
                        data-created-action
                        [href]="seasonRowHref(season.slug)"
                        class="inline-flex items-center font-medium underline underline-offset-4 pointer-coarse:min-h-11"
                        (click)="showSeason($event, season.slug)"
                        >Show it in Seasons</a
                      >
                    }
                  </div>
                </div>
              </div>
            }
          </div>
          @if (archived() ? null : published(); as published) {
            <div class="border-b border-border px-4 py-3 md:px-5">
              <app-admin-alert
                #publishedNotice
                kind="success"
                [title]="published.name + ' is published.'"
                description="It’s on the league’s public page now."
                ><a [routerLink]="publishedSeasonPath()">View season page</a></app-admin-alert
              >
            </div>
          }
          @if (failed()) {
            <div class="px-4 py-4 md:px-5">
              <app-admin-alert
                kind="error"
                title="The seasons could not be loaded."
                description="Check your connection and try again."
              />
            </div>
          } @else if (rows(); as rows) {
            @if (rows.length > 0) {
              <ul id="seasons-list" role="list" class="divide-y divide-border">
                @for (row of rows; track row.seasonId) {
                  <li
                    [id]="'season-' + row.slug"
                    class="flex flex-wrap items-start gap-x-3 gap-y-3 px-4 py-3.5 md:px-5"
                  >
                    <div class="min-w-0 flex-1">
                      <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                        <h3 tabindex="-1" class="me-1 font-medium">
                          <a [routerLink]="seasonHref(row.slug)" [class]="seasonLink">{{
                            row.name
                          }}</a>
                        </h3>
                        @if (row.status === 'published' && !archived()) {
                          <span hlmBadge variant="secondary"
                            ><ng-icon
                              name="lucideCircleCheck"
                              data-icon="inline-start"
                              aria-hidden="true"
                            />Published</span
                          >
                        } @else if (row.status === 'draft') {
                          <span hlmBadge variant="outline"
                            ><ng-icon
                              name="lucideCircleDashed"
                              data-icon="inline-start"
                              aria-hidden="true"
                            />Draft</span
                          >
                        }
                      </div>
                      <div class="mt-1.5 flex flex-col gap-1">
                        <p class="flex items-start gap-1.5 text-sm text-muted-foreground">
                          <ng-icon
                            name="lucideCalendarDays"
                            class="mt-0.5 shrink-0 text-base"
                            aria-hidden="true"
                          /><span
                            ><span class="sr-only">Dates: </span
                            >{{ dates(row.startDate, row.endDate) }}</span
                          >
                        </p>
                        <p class="flex items-start gap-1.5 text-sm text-muted-foreground">
                          <ng-icon
                            name="lucideCalendarClock"
                            class="mt-0.5 shrink-0 text-base"
                            aria-hidden="true"
                          /><span>Registration deadline {{ day(row.registrationDeadline) }}</span>
                        </p>
                        <p class="flex items-start gap-1.5 text-sm text-muted-foreground">
                          <ng-icon
                            name="lucideUsers"
                            class="mt-0.5 shrink-0 text-base"
                            aria-hidden="true"
                          /><span
                            >{{ row.formatName }} · at least
                            {{ row.minimumRosterSize }} players</span
                          >
                        </p>
                      </div>
                    </div>
                    @if (league.status === 'published' && row.status !== 'published') {
                      <button
                        type="button"
                        data-slot="button"
                        aria-haspopup="dialog"
                        [attr.data-season-id]="row.seasonId"
                        [class]="outlineButton"
                        (click)="publish(row, league.name)"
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
                  ><ng-icon name="lucideCalendarDays" class="text-xl" aria-hidden="true"
                /></span>
                <p class="mt-4 font-medium">No seasons yet</p>
                <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
                  Each run of {{ league.name }} is a season, with its own dates, registration,
                  teams, and schedule.
                  @if (!archived()) {
                    Seasons you create appear here as drafts until you publish them.
                  }
                </p>
                @if (!archived()) {
                  <button
                    #emptyCreateButton
                    type="button"
                    data-slot="button"
                    aria-haspopup="dialog"
                    [class]="outlineButton + ' mt-4'"
                    (click)="startCreate(emptyCreateButton)"
                  >
                    <ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />Create
                    a season
                  </button>
                }
              </div>
            }
          } @else {
            <p role="status" class="sr-only">Loading the seasons.</p>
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
          id="details"
          aria-labelledby="details-heading"
          hlmCard
          size="bare"
          class="overflow-hidden"
        >
          <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5">
            <h2 id="details-heading" class="font-semibold">League details</h2>
          </div>
          <dl class="grid py-1.5 sm:grid-cols-2">
            @for (detail of details(); track detail.term) {
              <div class="px-4 py-2.5 md:px-5">
                <dt class="text-sm text-muted-foreground">{{ detail.term }}</dt>
                <dd class="mt-1 font-medium wrap-anywhere">{{ detail.value }}</dd>
              </div>
            }
          </dl>
        </section>
      </div>
      <app-form-panel
        #createPanel
        panelId="create-season"
        heading="Create a season"
        [busy]="createForm()?.saving() || undoingDetails()"
        (closed)="createClosed()"
      >
        <ng-template>
          <app-season-create-form
            [leagueId]="league.leagueId"
            [leagueName]="league.name"
            [organizationSlug]="context.orgSlug()"
            [leagueSlug]="context.leagueSlug()"
            [division]="league.division"
            [detailsHref]="detailsHref()"
            [held]="undoingDetails()"
            (detailsOpened)="openDetailsOverCreate($event)"
            (created)="seasonCreated($event)"
          >
            <app-saved-notice
              #panelNotice
              [change]="createPanelTells() ? detailsSave() : null"
              [offered]="undoOffered() && !createForm()?.saving()"
              spacing="mt-3"
              (undone)="undoneInCreatePanel = true"
            />
          </app-season-create-form>
        </ng-template>
      </app-form-panel>
      <app-form-panel
        #detailsPanel
        panelId="edit-league-details"
        heading="Edit details"
        [busy]="detailsForm()?.saving() ?? false"
      >
        <ng-template>
          <app-league-details-form
            [league]="league"
            [seasons]="rows() ?? []"
            (saved)="detailsSaved($event)"
          />
        </ng-template>
      </app-form-panel>
      @if (league.status === 'published') {
        <app-publish-season-dialog
          [paymentsViewer]="paymentsViewer()"
          (dismissed)="publishDismissed($event)"
        />
      }
    }
  `,
})
export class LeagueManagement {
  private readonly context = inject(LeagueContext);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly landing = inject(LeagueLanding);
  private readonly undoDetails = injectMutation(api.leagues.undoUpdate);

  protected readonly league = this.context.league;
  protected readonly archived = injectProgramArchived();
  protected readonly managesOrganization = computed(() =>
    mayInOrganization(this.league()?.role, 'manageOrganization'),
  );
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly createdClass = CREATED_STATUS;
  protected readonly createdTitleClass = CREATED_TITLE;
  protected readonly placeholders = [1, 2, 3];
  protected readonly seasonLink = ROW_TITLE_LINK;
  protected readonly dates = seasonDates;
  protected readonly day = formatCalendarDate;

  private readonly list = injectQuery(api.seasons.listForOrganizer, () => {
    const league = this.context.league();
    return league ? { leagueId: league.leagueId } : skipToken;
  });

  protected readonly rows = computed(() => this.list.value());
  protected readonly failed = computed(() => this.list.error() !== undefined);
  protected readonly sport = computed(() => {
    const league = this.context.league();
    return league ? sportName(league.sport) : '';
  });
  protected readonly leagueHref = computed(() =>
    leaguePath(this.context.orgSlug(), this.context.leagueSlug()),
  );
  protected seasonHref(slug: string): string {
    return seasonManagementPath(this.context.orgSlug(), this.context.leagueSlug(), slug);
  }
  protected readonly details = computed(() => {
    const league = this.context.league();
    if (!league) return [];
    const { gender, playersPerSide, level, customLevel, ageGroup } = league.division;
    return [
      { term: 'Name', value: league.name },
      { term: 'Gender', value: genderLabel(gender, ageGroup) },
      { term: 'Format', value: formatLabel(playersPerSide) },
      {
        term: 'Level',
        value: customLevel
          ? customLevelLabel(customLevel.name, level, league.sport)
          : levelLabel(level),
      },
      { term: 'Age group', value: ageGroupLabel(ageGroup) },
      { term: 'Minimum roster size', value: minimumRosterText(league.division) },
    ];
  });
  protected readonly publishedSeasonIds = computed<ReadonlySet<string>>(
    () =>
      new Set(
        (this.rows() ?? []).filter((row) => row.status === 'published').map((row) => row.seasonId),
      ),
  );

  protected readonly publishedSeasonPath = computed(() => {
    const published = this.published();
    return published
      ? publicSeasonPath(this.context.orgSlug(), this.context.leagueSlug(), published.slug)
      : null;
  });

  protected readonly leaguesPath = computed(() => adminPath(this.context.orgSlug(), 'leagues'));
  protected readonly paymentsViewer = computed(() =>
    paymentsViewer(this.league()?.role, this.context.orgSlug()),
  );
  protected readonly detailsHref = computed(() => `${this.leagueHref()}#details`);
  private readonly createButton = viewChild<ElementRef<HTMLButtonElement>>('createButton');
  private readonly detailsButton = viewChild<ElementRef<HTMLButtonElement>>('detailsButton');
  private readonly createPanel = viewChild<FormPanel>('createPanel');
  private readonly detailsPanel = viewChild<FormPanel>('detailsPanel');
  private readonly createdNotice = viewChild<ElementRef<HTMLElement>>('createdNotice');
  private readonly detailsNotice = viewChild<SavedNotice>('detailsNotice');
  private readonly panelNotice = viewChild<SavedNotice>('panelNotice');
  private readonly savedNotices = viewChildren(SavedNotice);
  private readonly publishDialog = viewChild(PublishSeasonDialog);
  protected readonly createForm = viewChild(SeasonCreateForm);
  protected readonly detailsForm = viewChild(LeagueDetailsForm);
  private publishOpener: 'row' | 'notice' = 'row';
  private readonly publishedNotice = viewChild<AdminAlert>('publishedNotice');

  private readonly leagueId = computed(() => this.league()?.leagueId);
  protected readonly published = signal<PublishedSeason | null>(null);
  protected readonly created = linkedSignal<string | undefined, CreatedSeason | null>({
    source: this.leagueId,
    computation: () => null,
  });
  protected readonly publishable = computed(() => {
    const season = this.created();
    return (
      season !== null &&
      this.league()?.status === 'published' &&
      !this.publishedSeasonIds().has(season.seasonId)
    );
  });
  protected readonly detailsSave = linkedSignal<string | undefined, DetailsSave | null>({
    source: this.leagueId,
    computation: () => null,
  });
  /** The details were edited over the create panel, which covers the page's own notice. */
  protected readonly createPanelTells = signal(false);
  protected undoneInCreatePanel = false;
  protected readonly undoingDetails = computed(() =>
    this.savedNotices().some((notice) => notice.undoing()),
  );
  // Someone else's save leaves the league holding neither set of values, and Undo would revert it.
  protected readonly undoOffered = computed(() => {
    const save = this.detailsSave();
    const league = this.league();
    if (!save || !league) return false;
    const { league: earlier, written } = save.earlier;
    return leagueHolds(league, written) || leagueHolds(league, earlier);
  });
  private publishing: PublishedSeason | null = null;
  private readonly archiveProgram = viewChild(ArchiveProgram);
  protected readonly archiveOpen = computed(() => this.archiveProgram()?.isOpen() ?? false);
  protected readonly publishOpen = computed(() => this.publishDialog()?.isOpen() ?? false);

  constructor() {
    effect(() => this.landOnceItsTargetRenders());
  }

  private landOnceItsTargetRenders(): void {
    const target = this.landing.target();
    if (target === null || this.league() === null) return;
    if (target.kind === 'season' && this.rows() === undefined && !this.failed()) return;
    this.landing.settle();
    afterNextRender(() => this.land(target), { injector: this.injector });
  }

  private land(target: LandingTarget): void {
    if (target.kind === 'season') this.focusSeasonRowOrHeading(target.slug);
    else if (target.kind === 'create-season') {
      const opener = this.createButton()?.nativeElement;
      if (opener) this.startCreate(opener);
    } else {
      const opener = this.detailsButton()?.nativeElement;
      if (opener) this.startEdit(opener);
    }
  }

  protected startCreate(opener: HTMLElement): void {
    if (!this.clearNotices()) return;
    this.createPanel()?.open(opener);
  }

  /** Waits for a running Undo, which would otherwise put back values under the open form. */
  protected startEdit(opener: HTMLElement): void {
    if (!this.clearNotices()) return;
    this.detailsPanel()?.open(opener);
  }

  /** The create panel stays open underneath, so what was typed there is not lost. */
  protected openDetailsOverCreate(event: MouseEvent): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    if (!this.clearNotices()) return;
    this.createPanelTells.set(true);
    this.detailsPanel()?.open(event.currentTarget as HTMLElement);
  }

  protected clearNotices(): boolean {
    if (this.undoingDetails()) return false;
    this.created.set(null);
    this.published.set(null);
    this.detailsSave.set(null);
    this.createPanelTells.set(false);
    this.undoneInCreatePanel = false;
    return true;
  }

  /** The page takes over the notice that went with the panel, unless its Undo has run. */
  protected createClosed(): void {
    if (this.undoneInCreatePanel) this.detailsSave.set(null);
    this.undoneInCreatePanel = false;
    this.createPanelTells.set(false);
  }

  protected seasonCreated(season: CreatedSeason): void {
    this.createPanel()?.close({
      onClosed: () => this.created.set(season),
      whenOpenerGone: () => this.createdNotice()?.nativeElement.focus(),
    });
  }

  protected detailsSaved(earlier: EarlierLeague): void {
    const { leagueId } = this.league()!;
    this.detailsPanel()?.close({
      onClosed: () => {
        this.detailsSave.set({
          earlier,
          saved: 'League details saved.',
          undo: {
            restored: 'Earlier details restored.',
            run: () => this.undoDetails.run({ leagueId, ...earlier }),
            failureOf: (failure) => ({ message: inputErrorOf(failure)?.message ?? UNDO_FAILED }),
          },
        });
        if (this.createPanelTells()) this.showPanelNotice();
      },
      whenOpenerGone: () => this.detailsNotice()?.focus(),
    });
  }

  /** Waits a frame, because focus going back to the link scrolls first. */
  private showPanelNotice(): void {
    afterNextRender(() => requestAnimationFrame(() => this.panelNotice()?.scrollIntoView()), {
      injector: this.injector,
    });
  }

  protected publish(
    row: PublishedSeason & { registrationDeadline: string },
    leagueName: string,
  ): void {
    this.publishOpener = 'row';
    this.published.set(null);
    this.publishing = { seasonId: row.seasonId, name: row.name, slug: row.slug };
    this.publishDialog()?.open({
      seasonId: row.seasonId,
      name: row.name,
      registrationDeadline: row.registrationDeadline,
      leagueName,
    });
  }

  protected publishCreated(season: CreatedSeason, leagueName: string): void {
    this.publishOpener = 'notice';
    this.published.set(null);
    this.publishing = { seasonId: season.seasonId, name: season.name, slug: season.slug };
    this.publishDialog()?.open({
      seasonId: season.seasonId,
      name: season.name,
      registrationDeadline: season.registrationDeadline,
      leagueName,
    });
  }

  /** A published season moves focus to the status, because the button that had it is gone; a dialog that was cancelled puts focus back on the button that opened it. */
  protected publishDismissed(outcome: PublishSeasonOutcome): void {
    const fromNotice = this.publishOpener === 'notice';
    if (outcome.published) {
      this.published.set(this.publishing);
      if (fromNotice) this.created.set(null);
      afterNextRender(() => this.publishedNotice()?.focus(), { injector: this.injector });
      return;
    }
    if (fromNotice) {
      afterNextRender(
        () => this.host.nativeElement.querySelector<HTMLElement>('[data-created-action]')?.focus(),
        { injector: this.injector },
      );
      return;
    }
    afterNextRender(
      () =>
        this.host.nativeElement
          .querySelector<HTMLElement>(`button[data-season-id="${outcome.seasonId}"]`)
          ?.focus(),
      { injector: this.injector },
    );
  }

  protected seasonRowHref(slug: string): string {
    return `${this.leagueHref()}#season-${slug}`;
  }

  protected showSeason(event: MouseEvent, slug: string): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    this.landing.settle();
    this.focusSeasonRowOrHeading(slug);
    if (this.rows() === undefined && !this.failed()) this.landing.land({ kind: 'season', slug });
  }

  private focusSeasonRowOrHeading(slug: string): void {
    const row = [...this.host.nativeElement.querySelectorAll('#seasons-list > li')].find(
      (item) => item.id === `season-${slug}`,
    );
    const target =
      row?.querySelector<HTMLElement>('h3') ??
      this.host.nativeElement.querySelector<HTMLElement>('#seasons-heading');
    target?.scrollIntoView();
    target?.focus({ preventScroll: true });
  }
}

function leagueHolds(
  { name, division }: OrganizerLeague,
  values: EarlierLeague['league'],
): boolean {
  return (
    values.name === name &&
    values.gender === division.gender &&
    values.playersPerSide === division.playersPerSide &&
    values.level === division.level &&
    values.customLevelId === division.customLevel?.customLevelId &&
    values.ageGroup === division.ageGroup &&
    values.minimumRosterSize === division.minimumRosterSize
  );
}
