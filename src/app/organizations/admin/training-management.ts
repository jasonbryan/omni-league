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
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideBan,
  lucideCalendarClock,
  lucideCalendarDays,
  lucideCalendarPlus,
  lucideCheck,
  lucideChevronDown,
  lucideChevronUp,
  lucideClock,
  lucideRepeat,
  lucideUndo2,
  lucideUserRound,
  lucideUsers,
} from '@ng-icons/lucide';
import { ConvexError } from 'convex/values';
import type { Id } from '../../../../convex/_generated/dataModel';
import { dateAtUtcMinus12 } from '../../../../convex/lib/registration';
import { formatCalendarDate } from '../../../../convex/lib/seasonInput';
import { priceRules } from '../../../../convex/lib/priceFields';
import { trainingAgesLabel } from '../../../../convex/lib/trainingInput';
import { everyTrainingPrice, offeredTrainingPrices } from '../../../../convex/lib/trainingPricing';
import {
  MAX_TRAINING_CLASS_PLACES,
  WEEKDAY_NAMES,
  checkTrainingClassPlaces,
  trainingClassDate,
  trainingClassTimes,
} from '../../../../convex/lib/trainingPattern';
import {
  api,
  injectMutation,
  injectOnline,
  injectOfflineCause,
  offlineTitle,
  ConvexOfflineError,
} from '../../core/data/convex';
import { isPlainClick } from '../../shell/follow-link';
import { OfflineLine } from '../../offline/offline-line';
import { HlmBadge } from '../../ui/badge';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { TRAINING_PRICE_TEXTS } from '../prices/price-text';
import { PricesCard } from '../prices/prices-card';
import type { ProgramPricing, SavePrices } from '../prices/program-pricing';
import { AdminAlert } from './admin-alert';
import { adminPath } from './admin-path';
import { OUTLINE_BUTTON } from './button-classes';
import { ProgramFrame } from './program-frame';
import { TRAINING_PUBLISH_MESSAGES } from '../../../../convex/lib/trainingInput';
import { openRows } from './open-rows';
import { PlacesEditor, type PlacesRule, type PlacesSave } from './places-editor';
import { RegistrantMarks } from './registrant-marks';
import { injectSectionJump } from './section-jump';
import { TrainingContext, type TrainingClassRow } from './training-context';
import { trainingPath } from './training-path';
import { TrainingRegistrants } from './training-registrants';
import { TrainingWaitlist } from './training-waitlist';
import { SCHEDULE_FRAGMENT, TrainingScheduleLanding } from './training-schedule-landing';
import { TrainingScheduleForm } from './training-schedule-form';

const CANCEL_FAILED = 'Check your connection and try again.';
const RESTORE_FAILED = 'could not be restored. Try again.';

type Outcome =
  | { kind: 'scheduled'; count: number }
  | { kind: 'cancelled'; row: TrainingClassRow }
  | { kind: 'restored'; date: string };

@Component({
  selector: 'app-training-management',
  imports: [
    AdminAlert,
    HlmBadge,
    HlmCard,
    HlmSkeleton,
    OfflineLine,
    NgIcon,
    PlacesEditor,
    PricesCard,
    ProgramFrame,
    RegistrantMarks,
    TrainingRegistrants,
    TrainingScheduleForm,
    TrainingWaitlist,
  ],
  providers: [
    provideIcons({
      lucideBan,
      lucideCalendarClock,
      lucideCalendarDays,
      lucideCalendarPlus,
      lucideCheck,
      lucideChevronDown,
      lucideChevronUp,
      lucideClock,
      lucideRepeat,
      lucideUndo2,
      lucideUserRound,
      lucideUsers,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block', '[attr.inert]': 'publishOpen() || markOfflineOpen() ? "" : null' },
  template: `
    <app-program-frame
      programType="training"
      agesLabel="Ages"
      [state]="state()"
      [program]="training()"
      [ages]="ages()"
      [retryHref]="retryHref()"
      [publishClosed]="context.publishClosed()"
      [unready]="noClasses()"
      [unreadyHint]="noClassesHint"
      [publishProgram]="publishProgram()"
    >
      <ng-template #detailsBeforeAges>
        @if (training(); as training) {
          <div class="px-4 py-2.5 md:px-5">
            <dt class="flex items-center gap-2 text-sm text-muted-foreground">
              <ng-icon name="lucideUserRound" class="shrink-0 text-base" aria-hidden="true" />Coach
            </dt>
            <dd class="mt-1 font-medium wrap-anywhere">{{ training.coachName }}</dd>
          </div>
        }
      </ng-template>
      <ng-template #detailsAfterLocations>
        @if (pattern(); as pattern) {
          <div class="px-4 py-2.5 md:px-5">
            <dt class="flex items-center gap-2 text-sm text-muted-foreground">
              <ng-icon name="lucideRepeat" class="shrink-0 text-base" aria-hidden="true" />
              Weekly classes
            </dt>
            <dd data-slot="pattern" class="mt-1 font-medium">{{ pattern.summary }}</dd>
          </div>
          <div class="px-4 py-2.5 md:px-5">
            <dt class="flex items-center gap-2 text-sm text-muted-foreground">
              <ng-icon
                name="lucideCalendarClock"
                class="shrink-0 text-base"
                aria-hidden="true"
              />Series registration closes
            </dt>
            <dd data-slot="pattern-deadline" class="mt-1 font-medium">
              {{ pattern.deadline }}
            </dd>
            <dd data-slot="pattern-single" class="text-sm text-muted-foreground">
              {{ pattern.single }}
            </dd>
          </div>
        }
      </ng-template>
      <ng-template #sections>
        @if (pricing(); as pricing) {
          <app-prices-card class="mt-4 md:mt-6" [pricing]="pricing" [save]="savePrices" />
        }
        @if (training(); as training) {
          <section
            id="classes"
            aria-labelledby="classes-heading"
            hlmCard
            size="bare"
            class="mt-4 overflow-hidden md:mt-6"
          >
            <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5">
              <h2 id="classes-heading" class="font-semibold">Classes</h2>
            </div>
            <div role="status" data-slot="class-status">
              @if (outcome(); as outcome) {
                <div #statusBox tabindex="-1" [class]="statusClass">
                  <ng-icon name="lucideCheck" class="shrink-0 text-base" aria-hidden="true" />
                  @switch (outcome.kind) {
                    @case ('scheduled') {
                      <span class="font-medium"
                        >{{ outcome.count }}
                        {{ outcome.count === 1 ? 'class' : 'classes' }} scheduled.</span
                      >
                    }
                    @case ('cancelled') {
                      <span class="font-medium">{{ dateOf(outcome.row) }} cancelled.</span>
                      <button
                        type="button"
                        class="inline-flex items-center gap-1 rounded-md font-medium underline underline-offset-4 pointer-coarse:min-h-11"
                        [class.opacity-50]="!online() && !working()"
                        [attr.aria-disabled]="working() !== null || !online() ? 'true' : null"
                        (click)="undo(outcome.row)"
                      >
                        <ng-icon name="lucideUndo2" class="text-base" aria-hidden="true" />{{
                          working() === outcome.row.trainingClassId ? 'Undoing…' : 'Undo'
                        }}
                      </button>
                      @if (undoNote(); as note) {
                        <span class="basis-full">{{ note }}</span>
                      }
                    }
                    @default {
                      <span class="font-medium">{{ outcome.date }} restored.</span>
                    }
                  }
                </div>
              }
            </div>
            @if (failure(); as failure) {
              <div class="px-4 pt-4 md:px-5">
                <app-admin-alert
                  #failureAlert
                  kind="error"
                  [title]="failure.title"
                  [description]="failure.description"
                />
              </div>
            }
            @switch (classes().status) {
              @case ('error') {
                <div class="px-4 py-4 md:px-5">
                  <app-admin-alert
                    kind="error"
                    title="The classes could not be loaded."
                    description="Check your connection and try again."
                  />
                </div>
              }
              @case ('offline') {
                <div class="px-4 py-4 md:px-5">
                  <app-offline-line text="The classes show when you're connected." />
                </div>
              }
              @case ('ready') {
                @if (rows().length > 0) {
                  @if (firstUpcomingPlaces(); as firstUpcomingPlaces) {
                    <div data-slot="all-places" class="border-b border-border px-4 py-4 md:px-5">
                      <h3 class="text-sm font-semibold">Change places for every class</h3>
                      <p class="mt-1 text-sm text-muted-foreground">
                        Every class from today on gets these places.
                      </p>
                      <app-places-editor
                        class="mt-3"
                        [target]="training.trainingId"
                        subject="every upcoming class"
                        [places]="firstUpcomingPlaces"
                        [registered]="0"
                        [maximum]="maxPlaces"
                        [rule]="seriesRule"
                        [save]="saveAllPlaces"
                      />
                    </div>
                  }
                  <ul id="classes-list" role="list" class="divide-y divide-border">
                    @for (row of rows(); track row.trainingClassId) {
                      <li
                        class="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-4 py-3.5 md:px-5"
                        [attr.data-status]="row.status"
                      >
                        <div class="min-w-0">
                          <h3 class="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
                            <span
                              data-slot="class-date"
                              [class.line-through]="row.status === 'cancelled'"
                              >{{ dateOf(row) }}</span
                            >
                            @if (row.status === 'cancelled') {
                              <span hlmBadge variant="outline-muted"
                                ><ng-icon
                                  name="lucideBan"
                                  data-icon="inline-start"
                                  aria-hidden="true"
                                />Cancelled</span
                              >
                            }
                          </h3>
                          <p
                            data-slot="class-times"
                            class="mt-1.5 flex items-start gap-1.5 text-sm text-muted-foreground"
                          >
                            <ng-icon
                              name="lucideClock"
                              class="mt-0.5 shrink-0 text-base"
                              aria-hidden="true"
                            /><span>{{ timesOf(row) }}</span>
                          </p>
                          @if (row.status === 'cancelled') {
                            <p
                              data-slot="class-registered"
                              class="mt-1 flex items-start gap-1.5 text-sm text-muted-foreground"
                            >
                              <ng-icon
                                name="lucideUsers"
                                class="mt-0.5 shrink-0 text-base"
                                aria-hidden="true"
                              /><span
                                >{{ row.registeredCount }} of {{ row.places }} registered</span
                              >
                            </p>
                          }
                        </div>
                        <div class="flex flex-wrap items-center gap-2">
                          @if (row.status === 'scheduled') {
                            <button
                              type="button"
                              data-slot="button"
                              [class]="outlineButton"
                              [attr.aria-expanded]="isOpen(row) ? 'true' : 'false'"
                              [attr.aria-controls]="isOpen(row) ? registrantsId(row) : null"
                              (click)="toggleRegistrants(row)"
                            >
                              <ng-icon
                                [name]="isOpen(row) ? 'lucideChevronUp' : 'lucideChevronDown'"
                                data-icon="inline-start"
                                aria-hidden="true"
                              /><span data-slot="class-registered"
                                >{{ row.registeredCount }} of {{ row.places }} registered</span
                              ><span class="sr-only"> in {{ dateOf(row) }}</span>
                            </button>
                          }
                          @if (row.status === 'cancelled') {
                            <button
                              type="button"
                              data-slot="button"
                              [class]="outlineButton"
                              [class.opacity-50]="!online() && working() !== row.trainingClassId"
                              [attr.aria-disabled]="working() !== null || !online() ? 'true' : null"
                              (click)="restore(row)"
                            >
                              @if (working() === row.trainingClassId) {
                                Restoring…
                              } @else {
                                <ng-icon
                                  name="lucideUndo2"
                                  data-icon="inline-start"
                                  aria-hidden="true"
                                />Restore<span class="sr-only"> {{ dateOf(row) }}</span>
                              }
                            </button>
                          } @else if (row.registeredCount > 0 || row.waitlistCount) {
                            <span
                              data-slot="class-required"
                              class="text-sm text-muted-foreground"
                              >{{
                                row.registeredCount > 0 ? 'Has registrations' : 'Has a waitlist'
                              }}</span
                            >
                          } @else {
                            <button
                              type="button"
                              data-slot="button"
                              [class]="outlineButton"
                              [class.opacity-50]="!online() && working() !== row.trainingClassId"
                              [attr.aria-disabled]="working() !== null || !online() ? 'true' : null"
                              (click)="cancel(row)"
                            >
                              @if (working() === row.trainingClassId) {
                                Cancelling…
                              } @else {
                                <ng-icon
                                  name="lucideBan"
                                  data-icon="inline-start"
                                  aria-hidden="true"
                                />Cancel<span class="sr-only"> {{ dateOf(row) }}</span>
                              }
                            </button>
                          }
                        </div>
                        @if (row.status === 'scheduled') {
                          <app-places-editor
                            class="basis-full"
                            [target]="row.trainingClassId"
                            [subject]="dateOf(row)"
                            [places]="row.places"
                            [registered]="row.registeredCount"
                            [maximum]="maxPlaces"
                            [rule]="classRule"
                            [save]="saveClassPlaces"
                          />
                          @if (isOpen(row)) {
                            <div [id]="registrantsId(row)" class="basis-full min-w-0">
                              <app-training-registrants
                                [trainingClassId]="row.trainingClassId"
                                [className]="dateOf(row)"
                                [retryHref]="retryHref()"
                                [registeredCount]="row.registeredCount"
                                [seriesPriceCents]="training.seriesPriceCents"
                                [classPriceCents]="training.classPriceCents"
                                [marked]="marks.markedIn(registrantsId(row))"
                                (markOffline)="marks.open(registrantsId(row), $event)"
                              />
                            </div>
                          }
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
                    <p class="mt-4 font-medium">No classes yet</p>
                    <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
                      Enter a weekly pattern, and every class is created for you.
                    </p>
                    <div class="mt-5">
                      <!-- The fragment link is explicit: a bare #schedule would resolve against <base href="/"> to the home page. -->
                      <a
                        [href]="schedulePath()"
                        data-slot="button"
                        [class]="outlineButton"
                        (click)="jumpToForm($event)"
                      >
                        <ng-icon
                          name="lucideCalendarPlus"
                          data-icon="inline-start"
                          aria-hidden="true"
                        />Schedule classes
                      </a>
                    </div>
                  </div>
                }
              }
              @default {
                <p role="status" class="sr-only">Loading the classes.</p>
                <div aria-hidden="true" class="divide-y divide-border">
                  @for (placeholder of placeholders; track placeholder) {
                    <div class="px-4 py-3.5 md:px-5">
                      <div hlmSkeleton class="rounded-md h-4 w-40 max-w-full"></div>
                      <div hlmSkeleton class="rounded-md mt-2 h-3.5 w-32 max-w-full"></div>
                    </div>
                  }
                </div>
              }
            }
          </section>
          @if (training.status === 'published' && rows().length > 0) {
            <app-training-waitlist
              [trainingId]="training.trainingId"
              [trainingName]="training.name"
              [retryHref]="retryHref()"
              [payBillHref]="payBillHref()"
              [waitlistCount]="training.waitlistCount ?? 0"
            />
          }
          @if (scheduling() === 'form' || scheduling() === 'loading') {
            <section
              #scheduleSection
              id="schedule"
              tabindex="-1"
              aria-labelledby="schedule-heading"
              hlmCard
              size="bare"
              class="mt-4 overflow-clip focus:outline-none md:mt-6"
            >
              <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5">
                <h2 id="schedule-heading" class="font-semibold">Schedule classes</h2>
              </div>
              @if (scheduling() === 'form') {
                <app-training-schedule-form
                  class="max-w-2xl"
                  [trainingId]="training.trainingId"
                  (scheduled)="scheduled($event)"
                />
              } @else {
                <p role="status" class="sr-only">Loading the schedule.</p>
                <div aria-hidden="true" class="flex flex-col gap-5 px-4 py-4 md:px-5 md:py-5">
                  @for (field of skeletonFields; track field) {
                    <div class="flex flex-col gap-2">
                      <div hlmSkeleton class="rounded-md h-3.5 w-24"></div>
                      <div
                        hlmSkeleton
                        data-slot="skeleton-input"
                        class="h-9 w-full rounded-lg pointer-coarse:h-11"
                      ></div>
                    </div>
                  }
                </div>
              }
            </section>
          }
        }
      </ng-template>
    </app-program-frame>
    <app-registrant-marks #marks program="training" [organizationSlug]="context.orgSlug()" />
  `,
})
export class TrainingManagement {
  protected readonly context = inject(TrainingContext);
  private readonly injector = inject(Injector);
  private readonly landing = inject(TrainingScheduleLanding);
  private readonly cancelCall = injectMutation(api.trainingClasses.cancel);
  private readonly restoreCall = injectMutation(api.trainingClasses.restore);
  private readonly placesCall = injectMutation(api.trainingClasses.updatePlaces);
  private readonly allPlacesCall = injectMutation(api.trainingClasses.updateAllPlaces);
  private readonly restorePlacesCall = injectMutation(api.trainingClasses.restorePlaces);
  private readonly publishCall = injectMutation(api.trainings.publish);
  private readonly setPrices = injectMutation(api.trainings.setPrices);
  private readonly cause = injectOfflineCause();

  protected readonly online = injectOnline();
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly noClassesHint = TRAINING_PUBLISH_MESSAGES.noClasses;
  protected readonly statusClass =
    'flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground';
  protected readonly placeholders = [1, 2];
  protected readonly skeletonFields = [1, 2, 3];
  protected readonly maxPlaces = MAX_TRAINING_CLASS_PLACES;
  protected readonly classRule: PlacesRule = checkTrainingClassPlaces;
  /** The server names the class that is too full, so the field checks the range alone. */
  protected readonly seriesRule: PlacesRule = (places) => checkTrainingClassPlaces(places, 0);

  protected readonly state = this.context.state;
  protected readonly training = this.context.training;
  protected readonly classes = this.context.classes;
  protected readonly rows = computed(() => {
    const view = this.classes();
    return view.status === 'ready' ? view.classes : [];
  });
  protected readonly firstUpcomingPlaces = computed(() => {
    const today = dateAtUtcMinus12(Date.now());
    return (
      this.rows().find((row) => row.status === 'scheduled' && row.date >= today)?.places ?? null
    );
  });
  protected readonly ages = computed(() => {
    const training = this.training();
    return training ? trainingAgesLabel(training.minimumAge, training.maximumAge) : '';
  });
  protected readonly pattern = computed(() => {
    const pattern = this.training()?.pattern;
    if (!pattern) return null;
    return {
      summary: `${WEEKDAY_NAMES[pattern.weekday]}s, ${trainingClassTimes(pattern.startTime, pattern.endTime)}, for ${pattern.weeks} ${pattern.weeks === 1 ? 'week' : 'weeks'}, ${pattern.placesPerClass} ${pattern.placesPerClass === 1 ? 'place' : 'places'} per class`,
      deadline: formatCalendarDate(pattern.registrationDeadline),
      single: pattern.allowSingleRegistration
        ? 'Single-class registration is allowed.'
        : 'Single-class registration is not allowed.',
    };
  });
  protected readonly pricing = computed<ProgramPricing | null>(() => {
    const training = this.training();
    if (!training) return null;
    const floorCents = training.priceLimits?.floorCents;
    return {
      rules: priceRules(offeredTrainingPrices(training), floorCents),
      prices: everyTrainingPrice(training),
      floorCents,
      locked: training.pricesLocked,
      available: training.pricesAvailable,
      texts: TRAINING_PRICE_TEXTS,
    };
  });
  protected readonly savePrices: SavePrices = ({ prices, expected }) =>
    this.setPrices.run({
      trainingId: this.training()!.trainingId,
      ...everyTrainingPrice(prices),
      expected: everyTrainingPrice(expected),
    });
  protected readonly noClasses = computed(() => {
    const view = this.classes();
    return view.status === 'ready' && !view.classes.some((row) => row.status === 'scheduled');
  });
  protected readonly publishProgram = computed(() => {
    const training = this.training();
    return training && (() => this.publishCall.run({ trainingId: training.trainingId }));
  });
  protected readonly scheduling = computed<'form' | 'loading' | 'offline' | 'no'>(() => {
    const view = this.classes();
    if (view.status === 'error') return 'no';
    if (view.status === 'offline') return 'offline';
    if (view.status === 'loading') return 'loading';
    return view.classes.length === 0 ? 'form' : 'no';
  });
  protected readonly schedulePath = computed(
    () =>
      `${trainingPath(this.context.orgSlug(), this.context.trainingSlug())}#${SCHEDULE_FRAGMENT}`,
  );
  protected readonly retryHref = computed(() =>
    trainingPath(this.context.orgSlug(), this.context.trainingSlug()),
  );
  protected readonly payBillHref = computed(() =>
    this.training()?.role === 'orgAdmin' ? adminPath(this.context.orgSlug(), 'payments') : null,
  );

  private readonly openClasses = openRows<TrainingClassRow>({
    key: computed(() => this.training()?.trainingId ?? null),
    rows: computed(() => {
      const view = this.classes();
      return view.status === 'ready' ? view.classes : null;
    }),
    id: (row) => row.trainingClassId,
    opensOnLoad: (row) =>
      row.status === 'scheduled' &&
      row.date >= dateAtUtcMinus12(Date.now()) &&
      row.registeredCount > 0,
  });

  protected readonly publishOpen = computed(() => this.frame()?.publishOpen() ?? false);
  protected readonly markOfflineOpen = computed(() => this.registrantMarks()?.isOpen() ?? false);
  protected readonly working = signal<string | null>(null);
  protected readonly undoNote = signal<string | null>(null);
  protected readonly outcome = signal<Outcome | null>(null);
  protected readonly failure = signal<{ title: string; description: string } | null>(null);

  private readonly frame = viewChild(ProgramFrame);
  private readonly registrantMarks = viewChild(RegistrantMarks);
  private readonly statusBox = viewChild<ElementRef<HTMLElement>>('statusBox');
  private readonly failureAlert = viewChild<AdminAlert>('failureAlert');
  private readonly scheduleSection = viewChild<ElementRef<HTMLElement>>('scheduleSection');
  private readonly sectionJump = injectSectionJump((section) =>
    section.querySelector<HTMLElement>('#weekday brn-radio input'),
  );

  constructor() {
    effect(() => this.landOnceTheFormRenders());
  }

  protected readonly saveClassPlaces: PlacesSave = async (target, places) => {
    const trainingClassId = target as Id<'trainingClasses'>;
    const { previousPlaces } = await this.placesCall.run({ trainingClassId, places });
    return {
      saved: 'Places saved.',
      restored: 'Places restored.',
      undo: () => this.placesCall.run({ trainingClassId, places: previousPlaces }),
    };
  };

  protected readonly saveAllPlaces: PlacesSave = async (target, places) => {
    const trainingId = target as Id<'trainings'>;
    const { classCount, previous } = await this.allPlacesCall.run({ trainingId, places });
    const classes = `${classCount} ${classCount === 1 ? 'class' : 'classes'}`;
    return {
      saved: `Places saved for ${classes}.`,
      restored: `Places restored for ${classes}.`,
      undo: () => this.restorePlacesCall.run({ trainingId, classes: previous }),
    };
  };

  protected isOpen(row: TrainingClassRow): boolean {
    return this.openClasses.isOpen(row);
  }

  protected registrantsId(row: TrainingClassRow): string {
    return `registrants-${row.trainingClassId}`;
  }

  protected toggleRegistrants(row: TrainingClassRow): void {
    this.openClasses.toggle(row);
  }

  protected dateOf(row: { date: string }): string {
    return trainingClassDate(row.date);
  }

  protected timesOf(row: TrainingClassRow): string {
    return trainingClassTimes(row.startTime, row.endTime);
  }

  protected jumpToForm(event: MouseEvent): void {
    if (!isPlainClick(event)) return;
    const section = this.scheduleSection()?.nativeElement;
    if (!section) return;
    event.preventDefault();
    this.sectionJump.jump(section);
  }

  protected scheduled(count: number): void {
    this.failure.set(null);
    this.undoNote.set(null);
    this.outcome.set({ kind: 'scheduled', count });
    // The Schedule classes button that had focus goes with the form.
    this.focusAfterRender(() => this.statusBox()?.nativeElement.focus());
  }

  private landOnceTheFormRenders(): void {
    if (!this.landing.pending()) return;
    const state = this.state();
    if (state === 'loading') return;
    // The form is a skeleton until the classes answer, and gone if there are some.
    if (state === 'ready' && (this.scheduling() === 'loading' || this.scheduling() === 'offline')) {
      return;
    }
    this.landing.settle();
    if (state !== 'ready') return;
    afterNextRender(
      () => {
        const section = this.scheduleSection()?.nativeElement;
        if (section) this.sectionJump.jump(section);
      },
      { injector: this.injector },
    );
  }

  protected async cancel(row: TrainingClassRow): Promise<void> {
    if (this.working() !== null) return;
    this.failure.set(null);
    this.outcome.set(null);
    this.undoNote.set(null);
    this.working.set(row.trainingClassId);
    try {
      await this.cancelCall.run({ trainingClassId: row.trainingClassId });
      this.outcome.set({ kind: 'cancelled', row });
      // The Cancel button that had focus is now a Restore button in the same row; the status is what to read next.
      this.focusAfterRender(() => this.statusBox()?.nativeElement.focus());
    } catch (failure) {
      this.failure.set(
        this.failureOf(`${this.dateOf(row)} could not be cancelled.`, failure, 'removed'),
      );
      this.focusAfterRender(() => this.failureAlert()?.focus());
    } finally {
      this.working.set(null);
    }
  }

  protected async restore(row: TrainingClassRow): Promise<void> {
    if (this.working() !== null) return;
    this.failure.set(null);
    this.outcome.set(null);
    this.undoNote.set(null);
    this.working.set(row.trainingClassId);
    try {
      await this.restoreCall.run({ trainingClassId: row.trainingClassId });
      this.outcome.set({ kind: 'restored', date: this.dateOf(row) });
      this.focusAfterRender(() => this.statusBox()?.nativeElement.focus());
    } catch (failure) {
      this.failure.set(this.failureOf(`${this.dateOf(row)} ${RESTORE_FAILED}`, failure, 'undone'));
      this.focusAfterRender(() => this.failureAlert()?.focus());
    } finally {
      this.working.set(null);
    }
  }

  protected async undo(row: TrainingClassRow): Promise<void> {
    if (this.working() !== null) return;
    this.undoNote.set(null);
    if (!this.online()) {
      this.undoNote.set(this.offlineNote());
      return;
    }
    this.working.set(row.trainingClassId);
    try {
      await this.restoreCall.run({ trainingClassId: row.trainingClassId });
      this.outcome.set({ kind: 'restored', date: this.dateOf(row) });
      // The Undo button that had focus is gone.
      this.focusAfterRender(() => this.statusBox()?.nativeElement.focus());
    } catch (failure) {
      this.undoNote.set(
        failure instanceof ConvexOfflineError
          ? this.offlineNote()
          : `${this.dateOf(row)} ${RESTORE_FAILED}`,
      );
    } finally {
      this.working.set(null);
    }
  }

  private failureOf(title: string, failure: unknown, notDone: 'removed' | 'undone') {
    if (failure instanceof ConvexOfflineError) {
      return {
        title: offlineTitle(this.cause(), notDone),
        description: "Try again when you're connected.",
      };
    }
    const refusal = failure instanceof ConvexError ? (failure.data as { message?: unknown }) : null;
    const message = typeof refusal?.message === 'string' ? refusal.message : CANCEL_FAILED;
    return { title, description: message };
  }

  private offlineNote(): string {
    return `${offlineTitle(this.cause(), 'undone')} Try again when you're connected.`;
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
