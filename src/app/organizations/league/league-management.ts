import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCalendarClock,
  lucideCalendarDays,
  lucideCircleCheck,
  lucideCircleDashed,
  lucideGlobe,
  lucideMapPin,
  lucidePencil,
  lucidePlus,
  lucideUsers,
} from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import { formatCalendarDate } from '../../../../convex/lib/seasonInput';
import { sportName } from '../../../../convex/lib/sports';
import { api, injectQuery, skipToken } from '../../core/data/convex';
import { isPlainClick } from '../../shell/follow-link';
import { AdminAlert } from '../admin/admin-alert';
import { adminPath } from '../admin/admin-path';
import { OUTLINE_BUTTON } from '../admin/button-classes';
import { HlmBadge } from '../../ui/badge';
import { ROW_TITLE_LINK } from '../admin/link-classes';
import { publicSeasonPath } from '../public-league/public-league-path';
import { LeagueContext } from './league-context';
import { LeagueDetailsForm } from './league-details-form';
import { LeagueLanding, type LandingTarget } from './league-landing';
import { seasonManagementPath } from '../season-management/season-management-path';
import { leaguePath } from './league-path';
import { seasonDates } from './season-dates';
import { PublishSeasonDialog, type PublishSeasonOutcome } from './publish-season-dialog';
import { SeasonCreateForm, type CreatedSeason, type SeasonShown } from './season-create-form';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { ProgramBreadcrumb } from '../admin/program-breadcrumb';

interface PublishedSeason {
  seasonId: Id<'seasons'>;
  name: string;
  slug: string;
}

/**
 * A draft league has no Publish buttons and no dialog: a note says why, and what to do depends on the role. An org admin gets a link to the Leagues page;
 * a league organizer is told to ask an org admin, with no link, because the admin area shows them the no-access view.
 */
@Component({
  selector: 'app-league-management',
  imports: [
    ProgramBreadcrumb,
    AdminAlert,
    HlmBadge,
    HlmCard,
    HlmSkeleton,
    LeagueDetailsForm,
    NgIcon,
    PublishSeasonDialog,
    RouterLink,
    SeasonCreateForm,
  ],
  providers: [
    provideIcons({
      lucideCalendarClock,
      lucideCalendarDays,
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
    '[attr.inert]': 'publishOpen() ? "" : null',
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
            @if (league.status === 'published') {
              <span hlmBadge variant="secondary"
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
          <!-- The fragment links are explicit: a bare #create-season would resolve against <base href="/"> to the home page. -->
          <a
            [href]="createPath()"
            data-slot="button"
            [class]="jumpClass"
            (click)="jumpTo($event, createSection)"
            ><ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />Create a
            season</a
          >
          <a
            [href]="detailsPath()"
            data-slot="button"
            [class]="outlineButton"
            (click)="jumpTo($event, detailsSection)"
            ><ng-icon name="lucidePencil" data-icon="inline-start" aria-hidden="true" />Edit
            details</a
          >
        </div>
      </div>
      <!-- The season form is taller than the cards beside it, and the last row takes what is left of its height. -->
      <div class="mt-6 grid items-start gap-4 md:gap-6 lg:grid-cols-3 lg:grid-rows-[auto_1fr]">
        <section
          aria-labelledby="seasons-heading"
          hlmCard
          size="bare"
          class="overflow-hidden lg:col-span-2"
        >
          <div
            class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
          >
            <h2 id="seasons-heading" tabindex="-1" class="font-semibold">Seasons</h2>
          </div>
          @if (league.status !== 'published') {
            <div class="border-b border-border px-4 py-3 md:px-5">
              @if (league.role === 'orgAdmin') {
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
                  title="Ask an org admin to publish the league"
                  description="Seasons of a draft league can’t be published. You can create and prepare seasons until the league is published."
                />
              }
            </div>
          }
          @if (published(); as published) {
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
                        @if (row.status === 'published') {
                          <span hlmBadge variant="secondary"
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
                  teams, and schedule. Seasons you create appear here as drafts until you publish
                  them.
                </p>
                <a
                  [href]="createPath()"
                  data-slot="button"
                  [class]="outlineButton + ' mt-4'"
                  (click)="jumpTo($event, createSection)"
                  ><ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />Create a
                  season</a
                >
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
          #createSection
          id="create-season"
          aria-labelledby="create-season-heading"
          hlmCard
          size="bare"
          class="overflow-clip lg:col-start-3 lg:row-span-2 lg:row-start-1"
        >
          <div
            class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
          >
            <h2 id="create-season-heading" class="font-semibold">Create a season</h2>
          </div>
          <app-season-create-form
            [leagueId]="league.leagueId"
            [leagueName]="league.name"
            [organizationSlug]="context.orgSlug()"
            [leagueSlug]="context.leagueSlug()"
            [division]="league.division"
            [detailsHref]="detailsPath()"
            (detailsOpened)="jumpTo($event, detailsSection)"
            [leaguePublished]="league.status === 'published'"
            [leagueHref]="leagueHref()"
            [publishedSeasonIds]="publishedSeasonIds()"
            (publishRequested)="publishCreated($event, league.name)"
            (seasonShown)="showSeason($event)"
          />
        </section>
        <section
          #detailsSection
          id="details"
          aria-labelledby="details-heading"
          hlmCard
          size="bare"
          class="overflow-clip lg:col-span-2"
        >
          <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-6">
            <h2 id="details-heading" class="font-semibold">League details</h2>
          </div>
          <app-league-details-form [league]="league" [seasons]="rows() ?? []" />
        </section>
      </div>
      @if (league.status === 'published') {
        <app-publish-season-dialog
          [payBillHref]="league.role === 'orgAdmin' ? paymentsPath() : null"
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

  protected readonly league = this.context.league;
  protected readonly jumpClass = `${OUTLINE_BUTTON} lg:hidden`;
  protected readonly outlineButton = OUTLINE_BUTTON;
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
  protected readonly createPath = computed(() => `${this.leagueHref()}#create-season`);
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
  protected readonly paymentsPath = computed(() => adminPath(this.context.orgSlug(), 'payments'));
  protected readonly detailsPath = computed(() => `${this.leagueHref()}#details`);
  private readonly createSectionRef = viewChild<ElementRef<HTMLElement>>('createSection');
  private readonly detailsSectionRef = viewChild<ElementRef<HTMLElement>>('detailsSection');
  private readonly publishDialog = viewChild(PublishSeasonDialog);
  private readonly createForm = viewChild(SeasonCreateForm);
  private publishOpener: 'row' | 'footer' = 'row';
  private readonly publishedNotice = viewChild<AdminAlert>('publishedNotice');

  protected readonly published = signal<PublishedSeason | null>(null);
  private publishing: PublishedSeason | null = null;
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
    else {
      const section =
        target.kind === 'create-season' ? this.createSectionRef() : this.detailsSectionRef();
      this.scrollToFieldOf(section?.nativeElement ?? null);
    }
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
    this.publishOpener = 'footer';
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
    const fromFooter = this.publishOpener === 'footer';
    if (outcome.published) {
      this.published.set(this.publishing);
      if (fromFooter) this.createForm()?.clearCreated();
      afterNextRender(() => this.publishedNotice()?.focus(), { injector: this.injector });
      return;
    }
    if (fromFooter) {
      afterNextRender(() => this.createForm()?.focusNextStep(), { injector: this.injector });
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

  protected showSeason({ event, slug }: SeasonShown): void {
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

  protected jumpTo(event: MouseEvent, section: HTMLElement): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    this.scrollToFieldOf(section);
  }

  private scrollToFieldOf(section: HTMLElement | null): void {
    section?.scrollIntoView();
    section?.querySelector<HTMLElement>('input')?.focus({ preventScroll: true });
  }
}
