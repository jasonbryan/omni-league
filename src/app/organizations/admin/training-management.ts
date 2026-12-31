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
  lucidePencil,
  lucideRepeat,
  lucideUndo2,
  lucideUsers,
} from '@ng-icons/lucide';
import { ConvexError } from 'convex/values';
import type { Id } from '../../../../convex/_generated/dataModel';
import { mayInProgram } from '../../../../convex/lib/permissions';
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
import { OfflineLine } from '../../offline/offline-line';
import { HlmBadge } from '../../ui/badge';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { TRAINING_PRICE_TEXTS } from '../prices/price-text';
import { PricesCard } from '../prices/prices-card';
import type { ProgramPricing, SavePrices } from '../prices/program-pricing';
import { AskFirst } from './ask-first';
import { AddCoachLanding, CoachesLanding } from './add-coach-landing';
import { AdminAlert } from './admin-alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from './button-classes';
import { FormPanel } from '../../core/forms/form-panel';
import { heldRow } from './held-row';
import { injectProgramArchived } from './program-archived';
import { ProgramCoaches } from './program-coaches';
import { ProgramFrame } from './program-frame';
import { TRAINING_PUBLISH_MESSAGES } from '../../../../convex/lib/trainingInput';
import { openRows } from './open-rows';
import { RowSaves } from './row-saves';
import { PlacesEditor, type PlacesRule, type PlacesSave } from './places-editor';
import { RegistrantMarks } from './registrant-marks';
import { SavedNotice, type SavedChange } from './saved-notice';
import { TrainingContext, type TrainingClassRow } from './training-context';
import { trainingPath } from './training-path';
import { TrainingRegistrants } from './training-registrants';
import { TrainingWaitlist } from './training-waitlist';
import { TrainingScheduleLanding } from './training-schedule-landing';
import { TrainingScheduleForm } from './training-schedule-form';
import { paymentsViewer } from './payments-viewer';

const CANCEL_FAILED = 'Check your connection and try again.';
const RESTORE_FAILED = 'could not be restored. Try again.';

type Outcome =
  | { kind: 'scheduled'; count: number }
  | { kind: 'cancelled'; row: TrainingClassRow }
  | { kind: 'restored'; date: string };

@Component({
  selector: 'app-training-management',
  imports: [
    AskFirst,
    AdminAlert,
    FormPanel,
    HlmBadge,
    HlmCard,
    HlmSkeleton,
    OfflineLine,
    NgIcon,
    PlacesEditor,
    PricesCard,
    ProgramCoaches,
    ProgramFrame,
    RegistrantMarks,
    SavedNotice,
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
      lucidePencil,
      lucideRepeat,
      lucideUndo2,
      lucideUsers,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block', '[attr.inert]': 'dialogOpen() || markOfflineOpen() ? "" : null' },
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
      [paymentsViewer]="paymentsViewer()"
      [publishProgram]="publishProgram()"
    >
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
            <div
              class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
            >
              <h2
                #classesHeading
                id="classes-heading"
                tabindex="-1"
                class="font-semibold focus:outline-none"
              >
                Classes
              </h2>
              @if (mayChange() && scheduling() === 'form') {
                <button
                  #scheduleButton
                  type="button"
                  data-slot="button"
                  aria-haspopup="dialog"
                  [class]="primaryButton"
                  (click)="startSchedule(scheduleButton)"
                >
                  <ng-icon
                    name="lucideCalendarPlus"
                    data-icon="inline-start"
                    aria-hidden="true"
                  />Schedule classes
                </button>
              } @else if (mayChange() && firstUpcomingPlaces() !== null) {
                <button
                  #allButton
                  type="button"
                  data-slot="button"
                  aria-haspopup="dialog"
                  [class]="outlineButton"
                  (click)="startAllPlaces(allButton)"
                >
                  <ng-icon name="lucidePencil" data-icon="inline-start" aria-hidden="true" />Change
                  places for every class
                </button>
              }
            </div>
            <app-saved-notice #savedNotice [change]="notice()" spacing="px-4 pt-4 md:px-5" />
            <div role="status" data-slot="class-status">
              @if (archived() ? null : outcome(); as outcome) {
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
                          <app-saved-notice
                            [change]="rowSaves.of(row.trainingClassId, 'places')"
                            spacing="mt-2"
                          />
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
                          @if (mayChange()) {
                            @if (row.status === 'scheduled') {
                              <button
                                #editButton
                                type="button"
                                data-slot="button"
                                aria-haspopup="dialog"
                                [class]="outlineButton"
                                (click)="startEdit(row, editButton)"
                              >
                                <ng-icon
                                  name="lucidePencil"
                                  data-icon="inline-start"
                                  aria-hidden="true"
                                />Edit<span class="sr-only"> {{ dateOf(row) }}</span>
                              </button>
                            }
                            @if (row.status === 'cancelled') {
                              <button
                                type="button"
                                data-slot="button"
                                [class]="outlineButton"
                                [class.opacity-50]="!online() && working() !== row.trainingClassId"
                                [attr.aria-disabled]="
                                  working() !== null || !online() ? 'true' : null
                                "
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
                                [attr.aria-disabled]="
                                  working() !== null || !online() ? 'true' : null
                                "
                                aria-haspopup="dialog"
                                (click)="askToCancel(row, $event)"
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
                          }
                        </div>
                        @if (row.status === 'scheduled') {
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
                    @if (mayChange()) {
                      <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
                        Enter a weekly pattern, and every class is created for you.
                      </p>
                      <div class="mt-5">
                        <button
                          #emptyScheduleButton
                          type="button"
                          data-slot="button"
                          aria-haspopup="dialog"
                          [class]="outlineButton"
                          (click)="startSchedule(emptyScheduleButton)"
                        >
                          <ng-icon
                            name="lucideCalendarPlus"
                            data-icon="inline-start"
                            aria-hidden="true"
                          />Schedule classes
                        </button>
                      </div>
                    } @else if (!archived()) {
                      <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
                        An admin or manager can schedule them.
                      </p>
                    }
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
              [paymentsViewer]="paymentsViewer()"
              [waitlistCount]="training.waitlistCount ?? 0"
              [mayPromote]="mayChange()"
            />
          }
          <app-program-coaches
            class="mt-4 md:mt-6"
            programType="training"
            [programId]="training.programId"
            [role]="training.role"
            [aboveSettled]="classes().status !== 'loading'"
          />
        }
      </ng-template>
    </app-program-frame>
    <app-registrant-marks #marks program="training" [organizationSlug]="context.orgSlug()" />
    @if (mayManage() && training(); as training) {
      <app-form-panel
        #schedulePanel
        panelId="schedule"
        heading="Schedule classes"
        [busy]="scheduleForm()?.saving() ?? false"
      >
        <ng-template>
          <app-training-schedule-form
            [trainingId]="training.trainingId"
            (scheduled)="scheduled($event)"
          />
        </ng-template>
      </app-form-panel>
      <app-form-panel
        #allPanel
        panelId="edit-all-classes"
        heading="Change places for every class"
        [busy]="(allEditor()?.saving() || allEditor()?.undoing()) ?? false"
        (closed)="allClosed()"
      >
        <ng-template>
          <div data-slot="all-places" class="px-4 py-4 md:px-5 md:py-5">
            <p class="text-sm text-muted-foreground">
              Every class from today on gets these places.
            </p>
            <app-places-editor
              #allEditor
              class="mt-3"
              [target]="training.trainingId"
              subject="every upcoming class"
              [places]="seriesPlaces()"
              [registered]="0"
              [maximum]="maxPlaces"
              [rule]="seriesRule"
              [save]="saveAllPlaces"
              (saved)="allSaved($event)"
              (undone)="allChange = null"
            />
          </div>
        </ng-template>
      </app-form-panel>
      <app-form-panel
        #editPanel
        panelId="edit-class"
        [heading]="editing() ? 'Edit ' + dateOf(editing()!) : 'Edit class'"
        [busy]="(rowEditor()?.saving() || rowEditor()?.undoing()) ?? false"
        (closed)="editClosed()"
      >
        <ng-template>
          @if (editing(); as row) {
            @for (target of [row.trainingClassId]; track target) {
              <div class="px-4 py-4 md:px-5 md:py-5">
                <app-places-editor
                  #rowEditor
                  [target]="target"
                  [subject]="dateOf(row)"
                  [places]="row.places"
                  [registered]="row.registeredCount"
                  [maximum]="maxPlaces"
                  [rule]="classRule"
                  [save]="saveClassPlaces"
                  (saved)="rowSaved($event)"
                  (undone)="rowSaves.drop('places')"
                />
              </div>
            }
          }
        </ng-template>
      </app-form-panel>
      <app-ask-first />
    }
  `,
})
export class TrainingManagement {
  protected readonly context = inject(TrainingContext);
  private readonly injector = inject(Injector);
  private readonly landing = inject(TrainingScheduleLanding);
  private readonly addCoachLanding = inject(AddCoachLanding);
  private readonly coachesLanding = inject(CoachesLanding);
  private readonly askFirst = viewChild(AskFirst);
  private readonly classesHeading = viewChild<ElementRef<HTMLElement>>('classesHeading');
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
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly noClassesHint = TRAINING_PUBLISH_MESSAGES.noClasses;
  protected readonly statusClass =
    'flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground';
  protected readonly placeholders = [1, 2];
  protected readonly maxPlaces = MAX_TRAINING_CLASS_PLACES;
  protected readonly classRule: PlacesRule = checkTrainingClassPlaces;
  /** The server names the class that is too full, so the field checks the range alone. */
  protected readonly seriesRule: PlacesRule = (places) => checkTrainingClassPlaces(places, 0);

  protected readonly state = this.context.state;
  protected readonly training = this.context.training;
  protected readonly mayManage = computed(() => mayInProgram(this.training()?.role, 'manage'));
  protected readonly archived = injectProgramArchived();
  protected readonly mayChange = computed(() => this.mayManage() && !this.archived());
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
  protected readonly seriesPlaces = linkedSignal<number | null, number>({
    source: () => this.firstUpcomingPlaces(),
    computation: (places, previous) => places ?? previous?.value ?? 0,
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
    if (!training || !this.mayManage()) return null;
    const floorCents = training.priceLimits?.floorCents;
    return {
      rules: priceRules(offeredTrainingPrices(training), floorCents),
      prices: everyTrainingPrice(training),
      floorCents,
      locked: training.pricesLocked ?? false,
      available: training.pricesAvailable ?? false,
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
  protected readonly retryHref = computed(() =>
    trainingPath(this.context.orgSlug(), this.context.trainingSlug()),
  );
  protected readonly paymentsViewer = computed(() =>
    paymentsViewer(this.training()?.role, this.context.orgSlug()),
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

  protected readonly dialogOpen = computed(() => this.frame()?.dialogOpen() ?? false);
  protected readonly markOfflineOpen = computed(() => this.registrantMarks()?.isOpen() ?? false);
  protected readonly working = signal<string | null>(null);
  protected readonly undoNote = signal<string | null>(null);
  protected readonly outcome = signal<Outcome | null>(null);
  protected readonly failure = signal<{ title: string; description: string } | null>(null);

  private readonly frame = viewChild(ProgramFrame);
  private readonly registrantMarks = viewChild(RegistrantMarks);
  private readonly statusBox = viewChild<ElementRef<HTMLElement>>('statusBox');
  private readonly failureAlert = viewChild<AdminAlert>('failureAlert');
  private readonly scheduleButton = viewChild<ElementRef<HTMLButtonElement>>('scheduleButton');
  private readonly schedulePanel = viewChild<FormPanel>('schedulePanel');
  private readonly allPanel = viewChild<FormPanel>('allPanel');
  private readonly editPanel = viewChild<FormPanel>('editPanel');
  private readonly savedNotice = viewChild<SavedNotice>('savedNotice');
  private readonly savedNotices = viewChildren(SavedNotice);
  protected readonly rowSaves = new RowSaves<'places'>();
  /** What the open panel for every class saved, for the page to say once the panel has closed. */
  protected allChange: SavedChange | null = null;
  protected readonly scheduleForm = viewChild(TrainingScheduleForm);
  protected readonly allEditor = viewChild<PlacesEditor>('allEditor');
  protected readonly rowEditor = viewChild<PlacesEditor>('rowEditor');

  private readonly trainingId = computed(() => this.training()?.trainingId);
  protected readonly notice = linkedSignal<string | undefined, SavedChange | null>({
    source: this.trainingId,
    computation: () => null,
  });
  private readonly editingId = signal<string | null>(null);
  protected readonly editing = heldRow(this.rows, (row) => row.trainingClassId, this.editingId);

  constructor() {
    effect(() => this.landOnceAnswered());
    effect(() => this.settleWithoutCoaches());
  }

  /** Waits for a running Undo, whose failure would otherwise be told to no one. */
  private clearNotices(): boolean {
    if (this.savedNotices().some((notice) => notice.undoing())) return false;
    this.notice.set(null);
    this.rowSaves.clear();
    return true;
  }

  protected startSchedule(opener: HTMLElement): void {
    if (!this.clearNotices()) return;
    this.schedulePanel()?.open(opener);
  }

  protected startAllPlaces(opener: HTMLElement): void {
    if (!this.clearNotices()) return;
    this.allPanel()?.open(opener);
  }

  protected startEdit(row: TrainingClassRow, opener: HTMLElement): void {
    if (!this.clearNotices()) return;
    this.editingId.set(row.trainingClassId);
    this.editPanel()?.open(opener);
  }

  protected allSaved(change: SavedChange): void {
    this.allChange = change;
    if (this.allEditor()?.unsaved() || this.allEditor()?.undoing()) return;
    this.allPanel()?.close({ whenOpenerGone: () => this.savedNotice()?.focus() });
  }

  protected allClosed(): void {
    this.notice.set(this.allChange);
    this.allChange = null;
  }

  protected rowSaved(change: SavedChange): void {
    this.rowSaves.add('places', change);
    if (this.rowEditor()?.unsaved() || this.rowEditor()?.undoing()) return;
    this.editPanel()?.close({
      whenOpenerGone: () =>
        this.savedNotices()
          .find((notice) => notice.change() !== null)
          ?.focus(),
    });
  }

  protected editClosed(): void {
    this.rowSaves.show(this.editingId()!);
  }

  protected readonly saveClassPlaces: PlacesSave = async (target, places) => {
    const trainingClassId = target as Id<'trainingClasses'>;
    const date = this.dateOf(this.editing()!);
    const { previousPlaces } = await this.placesCall.run({ trainingClassId, places });
    return {
      saved: `Places saved for ${date}.`,
      restored: `Places restored for ${date}.`,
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

  protected scheduled(count: number): void {
    this.failure.set(null);
    this.undoNote.set(null);
    this.notice.set(null);
    this.schedulePanel()?.close({
      onClosed: () => this.outcome.set({ kind: 'scheduled', count }),
      // The Schedule classes button goes once there are classes.
      whenOpenerGone: () => this.statusBox()?.nativeElement.focus(),
    });
  }

  /** The coaches section settles its own landings, and renders only once the program is ready. */
  private settleWithoutCoaches(): void {
    const state = this.state();
    if (state === 'loading' || state === 'ready') return;
    this.addCoachLanding.settle();
    this.coachesLanding.settle();
  }

  private landOnceAnswered(): void {
    if (!this.landing.pending()) return;
    const state = this.state();
    if (state === 'loading') return;
    const scheduling = this.scheduling();
    if (state === 'ready' && (scheduling === 'loading' || scheduling === 'offline')) return;
    this.landing.settle();
    if (state !== 'ready' || scheduling !== 'form') return;
    afterNextRender(
      () => {
        const opener = this.scheduleButton()?.nativeElement;
        if (opener) this.startSchedule(opener);
      },
      { injector: this.injector },
    );
  }

  protected askToCancel(row: TrainingClassRow, event: Event): void {
    if (this.working() !== null) return;
    this.askFirst()?.ask({
      question: {
        icon: 'lucideBan',
        heading: `Cancel the class on ${this.dateOf(row)}?`,
        body: 'Nobody can register for it while it is cancelled. You can restore it later.',
        action: 'Cancel class',
        keep: 'Keep class',
      },
      opener: event.currentTarget as HTMLElement,
      run: () => this.cancel(row),
      whenOpenerGone: () => this.classesHeading()?.nativeElement.focus(),
    });
  }

  private async cancel(row: TrainingClassRow): Promise<void> {
    if (this.working() !== null) return;
    this.failure.set(null);
    this.outcome.set(null);
    this.clearNotices();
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
