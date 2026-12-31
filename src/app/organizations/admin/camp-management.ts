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
  lucideCalendarDays,
  lucideCheck,
  lucideChevronDown,
  lucideChevronUp,
  lucidePencil,
  lucidePlus,
  lucideTrash2,
  lucideUndo2,
} from '@ng-icons/lucide';
import { ConvexError } from 'convex/values';
import { campAgesLabel } from '../../../../convex/lib/campInput';
import type { Id } from '../../../../convex/_generated/dataModel';
import { CAMP_SESSION_PRICE_FIELDS } from '../../../../convex/lib/campSessionPricing';
import { centsOf } from '../../../../convex/lib/priceFields';
import { mayInProgram } from '../../../../convex/lib/permissions';
import { priceLine } from '../../../../convex/lib/priceLine';
import {
  MAX_CAMP_SESSION_PLACES,
  campSessionTimes,
  checkCampSessionPlaces,
} from '../../../../convex/lib/campSessionInput';
import { formatCalendarDate } from '../../../../convex/lib/seasonInput';
import {
  api,
  injectMutation,
  injectOnline,
  injectOfflineCause,
  offlineTitle,
  ConvexOfflineError,
} from '../../core/data/convex';
import { OfflineLine } from '../../offline/offline-line';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { seasonDates } from '../league/season-dates';
import { AskFirst } from './ask-first';
import { AddCoachLanding, CoachesLanding } from './add-coach-landing';
import { AdminAlert } from './admin-alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from './button-classes';
import { CampAddSessionLanding } from './camp-add-session-landing';
import { CampContext, type CampSessionRow } from './camp-context';
import { CampRegistrants } from './camp-registrants';
import { CampWaitlist } from './camp-waitlist';
import { campPath } from './camp-path';
import { openRows } from './open-rows';
import { RowSaves } from './row-saves';
import { CampSessionForm } from './camp-session-form';
import type { CampSessionTextModel } from './camp-session-form-state';
import { FormPanel } from '../../core/forms/form-panel';
import { heldRow } from './held-row';
import { CAMP_SESSION_PRICE_TEXTS, priceRefusalOf } from '../prices/price-text';
import { PlacesEditor, type PlacesSave } from './places-editor';
import { injectProgramArchived } from './program-archived';
import { ProgramCoaches } from './program-coaches';
import { ProgramFrame } from './program-frame';
import { RegistrantMarks } from './registrant-marks';
import { SavedNotice, type SavedChange } from './saved-notice';
import { SessionPriceEditor, type SessionPriceSave } from './session-price-editor';
import { dateAtUtcMinus12 } from '../../../../convex/lib/registration';
import { paymentsViewer } from './payments-viewer';

const DELETE_FAILED = 'Check your connection and try again.';
const RESTORE_FAILED = 'could not be restored. Try again.';

type Outcome = { kind: 'deleted'; session: CampSessionRow } | { kind: 'restored'; name: string };

@Component({
  selector: 'app-camp-management',
  imports: [
    AskFirst,
    AdminAlert,
    CampRegistrants,
    CampWaitlist,
    CampSessionForm,
    FormPanel,
    HlmCard,
    HlmSkeleton,
    OfflineLine,
    NgIcon,
    PlacesEditor,
    ProgramCoaches,
    ProgramFrame,
    RegistrantMarks,
    SavedNotice,
    SessionPriceEditor,
  ],
  providers: [
    provideIcons({
      lucideCalendarDays,
      lucideCheck,
      lucideChevronDown,
      lucideChevronUp,
      lucidePencil,
      lucidePlus,
      lucideTrash2,
      lucideUndo2,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block', '[attr.inert]': 'dialogOpen() || markOfflineOpen() ? "" : null' },
  template: `
    <app-program-frame
      programType="camp"
      agesLabel="Age range"
      [state]="state()"
      [program]="camp()"
      [ages]="ages()"
      [retryHref]="retryHref()"
      [publishClosed]="context.publishClosed()"
      [unready]="noSessions()"
      unreadyHint="Add a session first."
      [paymentsViewer]="paymentsViewer()"
      [publishProgram]="publishProgram()"
    >
      <ng-template #sections>
        @if (camp(); as camp) {
          <section
            id="sessions"
            aria-labelledby="sessions-heading"
            hlmCard
            size="bare"
            class="mt-4 overflow-hidden md:mt-6"
          >
            <div
              class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
            >
              <h2
                #sessionsHeading
                id="sessions-heading"
                tabindex="-1"
                class="font-semibold focus:outline-none"
              >
                Sessions
              </h2>
              @if (mayChange()) {
                <button
                  #addButton
                  type="button"
                  data-slot="button"
                  aria-haspopup="dialog"
                  [class]="primaryButton"
                  (click)="startAdd(addButton)"
                >
                  <ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />Add a
                  session
                </button>
              }
            </div>
            <app-saved-notice #savedNotice [change]="notice()" spacing="px-4 pt-4 md:px-5" />
            <div role="status" data-slot="session-status">
              @if (archived() ? null : outcome(); as outcome) {
                <div #statusBox tabindex="-1" [class]="statusClass">
                  <ng-icon name="lucideCheck" class="shrink-0 text-base" aria-hidden="true" />
                  @if (outcome.kind === 'deleted') {
                    <span class="font-medium">{{ outcome.session.name }} deleted.</span>
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 rounded-md font-medium underline underline-offset-4 pointer-coarse:min-h-11"
                      [class.opacity-50]="!online() && !undoing()"
                      [attr.aria-disabled]="undoing() || !online() ? 'true' : null"
                      (click)="undo(outcome.session)"
                    >
                      <ng-icon name="lucideUndo2" class="text-base" aria-hidden="true" />{{
                        undoing() ? 'Undoing…' : 'Undo'
                      }}
                    </button>
                    @if (undoNote(); as note) {
                      <span class="basis-full">{{ note }}</span>
                    }
                  } @else {
                    <span class="font-medium">{{ outcome.name }} restored.</span>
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
            @switch (sessions().status) {
              @case ('error') {
                <div class="px-4 py-4 md:px-5">
                  <app-admin-alert
                    kind="error"
                    title="The sessions could not be loaded."
                    description="Check your connection and try again."
                  />
                </div>
              }
              @case ('offline') {
                <div class="px-4 py-4 md:px-5">
                  <app-offline-line text="The sessions show when you're connected." />
                </div>
              }
              @case ('ready') {
                @if (rows().length > 0) {
                  <ul id="sessions-list" role="list" class="divide-y divide-border">
                    @for (row of rows(); track row.campSessionId) {
                      <li
                        class="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-4 py-3.5 md:px-5"
                      >
                        <div class="min-w-0">
                          <h3 class="font-medium">{{ row.name }}</h3>
                          <p class="mt-1 text-sm text-muted-foreground">
                            <span data-slot="session-dates">{{ dates(row) }}</span>
                            @if (times(row); as times) {
                              &middot; <span data-slot="session-times">{{ times }}</span>
                            }
                          </p>
                          <p class="mt-0.5 text-sm text-muted-foreground">
                            <span data-slot="session-places">{{ places(row.places) }}</span>
                            @if (mayManage()) {
                              &middot; <span data-slot="session-price">{{ price(row) }}</span>
                            }
                            &middot;
                            <span data-slot="session-deadline"
                              >Registration closes {{ closes(row) }}</span
                            >
                          </p>
                          <app-saved-notice
                            [change]="rowSaves.of(row.campSessionId, 'places')"
                            spacing="mt-2"
                          />
                          <app-saved-notice
                            [change]="rowSaves.of(row.campSessionId, 'price')"
                            spacing="mt-2"
                          />
                        </div>
                        <div class="flex flex-wrap items-center gap-2">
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
                            /><span data-slot="session-registered"
                              >{{ row.registeredCount }} of {{ row.places }} registered</span
                            >
                            @if (row.waitlistCount > 0) {
                              <span data-slot="session-waiting">
                                ({{ row.waitlistCount }} waiting)</span
                              >
                            }
                            <span class="sr-only"> in {{ row.name }}</span>
                          </button>
                          @if (mayChange()) {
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
                              />Edit<span class="sr-only"> {{ row.name }}</span>
                            </button>
                            @if (
                              row.registeredCount === 0 &&
                              row.waitlistCount === 0 &&
                              keepsCampPublished(rows().length)
                            ) {
                              <span
                                data-slot="session-required"
                                class="text-sm text-muted-foreground"
                                >Required while published</span
                              >
                            } @else if (row.registeredCount === 0 && row.waitlistCount === 0) {
                              <button
                                type="button"
                                data-slot="button"
                                [class]="outlineButton"
                                [class.opacity-50]="!online() && deleting() !== row.campSessionId"
                                [attr.aria-disabled]="
                                  deleting() === row.campSessionId || !online() ? 'true' : null
                                "
                                aria-haspopup="dialog"
                                (click)="askToRemove(row, $event)"
                              >
                                @if (deleting() === row.campSessionId) {
                                  Deleting {{ row.name }}…
                                } @else {
                                  <ng-icon
                                    name="lucideTrash2"
                                    data-icon="inline-start"
                                    aria-hidden="true"
                                  />Delete<span class="sr-only"> {{ row.name }}</span>
                                }
                              </button>
                            }
                          }
                        </div>
                        @if (isOpen(row)) {
                          <div [id]="registrantsId(row)" class="basis-full min-w-0">
                            <app-camp-registrants
                              [sessionId]="row.campSessionId"
                              [sessionName]="row.name"
                              [retryHref]="retryHref()"
                              [registeredCount]="row.registeredCount"
                              [priceCents]="row.priceCents"
                              [marked]="marks.markedIn(registrantsId(row))"
                              (markOffline)="marks.open(registrantsId(row), $event)"
                            />
                            <app-camp-waitlist
                              class="mt-5"
                              [sessionId]="row.campSessionId"
                              [sessionName]="row.name"
                              [freePlaces]="row.places - row.registeredCount"
                              [waitlistCount]="row.waitlistCount"
                              [mayPromote]="mayChange()"
                              [retryHref]="retryHref()"
                              [paymentsViewer]="paymentsViewer()"
                            />
                          </div>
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
                    <p class="mt-4 font-medium">No sessions yet</p>
                    @if (mayChange()) {
                      <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
                        Add a session with its dates, places, and registration deadline.
                      </p>
                      <div class="mt-5">
                        <button
                          #emptyAddButton
                          type="button"
                          data-slot="button"
                          aria-haspopup="dialog"
                          [class]="outlineButton"
                          (click)="startAdd(emptyAddButton)"
                        >
                          <ng-icon
                            name="lucidePlus"
                            data-icon="inline-start"
                            aria-hidden="true"
                          />Add a session
                        </button>
                      </div>
                    } @else if (!archived()) {
                      <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
                        An admin or manager can add them.
                      </p>
                    }
                  </div>
                }
              }
              @default {
                <p role="status" class="sr-only">Loading the sessions.</p>
                @if (placeholders().length > 0) {
                  <div aria-hidden="true" class="divide-y divide-border">
                    @for (placeholder of placeholders(); track placeholder) {
                      <div
                        data-slot="session-placeholder"
                        class="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-4 py-3.5 md:px-5"
                      >
                        <div class="w-96 max-w-full">
                          <div class="flex h-lh items-center font-medium">
                            <div hlmSkeleton class="rounded-md h-4 w-24"></div>
                          </div>
                          <div class="mt-1 flex h-lh items-center text-sm">
                            <div hlmSkeleton class="rounded-md h-3.5 w-52 max-w-full"></div>
                          </div>
                          <div class="mt-0.5 flex h-lh items-center text-sm max-md:h-[2lh]">
                            <div hlmSkeleton class="rounded-md h-3.5 w-full"></div>
                          </div>
                        </div>
                        <div class="flex flex-wrap items-center gap-2">
                          <div hlmSkeleton class="rounded-md h-9 w-44 pointer-coarse:h-11"></div>
                          @if (mayChange()) {
                            <div hlmSkeleton class="rounded-md h-9 w-40 pointer-coarse:h-11"></div>
                          }
                        </div>
                      </div>
                    }
                  </div>
                } @else {
                  <div
                    aria-hidden="true"
                    data-slot="sessions-empty-placeholder"
                    class="flex flex-col items-center px-6 py-10"
                  >
                    <div hlmSkeleton class="rounded-lg size-10"></div>
                    <div class="mt-4 flex h-lh items-center font-medium">
                      <div hlmSkeleton class="rounded-md h-4 w-32"></div>
                    </div>
                    <div class="mt-1 flex w-full max-w-xs flex-col items-center text-sm">
                      <div class="flex h-lh w-full items-center">
                        <div hlmSkeleton class="rounded-md h-3.5 w-full"></div>
                      </div>
                      <div class="flex h-lh w-full items-center justify-center">
                        <div hlmSkeleton class="rounded-md h-3.5 w-2/3"></div>
                      </div>
                    </div>
                    @if (mayChange()) {
                      <div hlmSkeleton class="rounded-md mt-5 h-9 w-36 pointer-coarse:h-11"></div>
                    }
                  </div>
                }
              }
            }
          </section>
          <app-program-coaches
            class="mt-4 md:mt-6"
            programType="camp"
            [programId]="camp.programId"
            [role]="camp.role"
            [aboveSettled]="sessions().status !== 'loading'"
          />
        }
      </ng-template>
    </app-program-frame>
    <app-registrant-marks #marks program="camp" [organizationSlug]="context.orgSlug()" />
    @if (mayManage() && camp(); as camp) {
      <app-form-panel
        #addPanel
        panelId="add-session"
        heading="Add a session"
        [busy]="addForm()?.saving() ?? false"
      >
        <ng-template>
          <app-camp-session-form
            [campId]="camp.campId"
            [floorCents]="floorCents()"
            [startingFrom]="carried()"
            (added)="added($event)"
          />
        </ng-template>
      </app-form-panel>
      <app-form-panel
        #editPanel
        panelId="edit-session"
        [heading]="'Edit ' + (editing()?.name ?? 'session')"
        [busy]="editBusy()"
        (closed)="editClosed()"
      >
        <ng-template>
          @if (editing(); as row) {
            @for (target of [row.campSessionId]; track target) {
              <div class="flex flex-col gap-6 px-4 py-4 md:px-5 md:py-5">
                <app-places-editor
                  [target]="target"
                  [subject]="row.name"
                  [places]="row.places"
                  [registered]="row.registeredCount"
                  [maximum]="maxPlaces"
                  [rule]="placesRule"
                  [save]="savePlaces"
                  (saved)="rowSaved('places', $event)"
                  (undone)="rowSaves.drop('places')"
                />
                <app-session-price-editor
                  [target]="target"
                  [subject]="row.name"
                  [priceCents]="row.priceCents"
                  [locked]="row.priceLocked ?? false"
                  [floorCents]="floorCents()"
                  [save]="savePrice"
                  (saved)="rowSaved('price', $event)"
                  (undone)="rowSaves.drop('price')"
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
export class CampManagement {
  protected readonly context = inject(CampContext);
  private readonly injector = inject(Injector);
  private readonly landing = inject(CampAddSessionLanding);
  private readonly addCoachLanding = inject(AddCoachLanding);
  private readonly coachesLanding = inject(CoachesLanding);
  private readonly askFirst = viewChild(AskFirst);
  private readonly sessionsHeading = viewChild<ElementRef<HTMLElement>>('sessionsHeading');
  private readonly removeCall = injectMutation(api.campSessions.remove);
  private readonly addCall = injectMutation(api.campSessions.add);
  private readonly placesCall = injectMutation(api.campSessions.updatePlaces);
  private readonly priceCall = injectMutation(api.campSessions.setPrice);
  private readonly publishCall = injectMutation(api.camps.publish);
  private readonly cause = injectOfflineCause();

  protected readonly online = injectOnline();
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly statusClass =
    'flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground';
  protected readonly maxPlaces = MAX_CAMP_SESSION_PLACES;
  protected readonly placesRule = checkCampSessionPlaces;

  protected readonly state = this.context.state;
  protected readonly camp = this.context.camp;
  protected readonly mayManage = computed(() => mayInProgram(this.camp()?.role, 'manage'));
  protected readonly archived = injectProgramArchived();
  protected readonly mayChange = computed(() => this.mayManage() && !this.archived());
  protected readonly sessions = this.context.sessions;
  protected readonly rows = computed(() => {
    const view = this.sessions();
    return view.status === 'ready' ? view.sessions : [];
  });
  protected readonly ages = computed(() => {
    const camp = this.camp();
    return camp ? campAgesLabel(camp.minimumAge, camp.maximumAge) : '';
  });
  protected readonly noSessions = computed(() => this.camp()?.sessionCount === 0);
  protected readonly floorCents = computed(() => this.camp()?.priceLimits?.floorCents);
  protected readonly placeholders = computed(() =>
    Array.from({ length: this.camp()?.sessionCount ?? 0 }, (_, index) => index),
  );
  protected readonly publishProgram = computed(() => {
    const camp = this.camp();
    return camp && (() => this.publishCall.run({ campId: camp.campId }));
  });
  protected readonly retryHref = computed(() =>
    campPath(this.context.orgSlug(), this.context.campSlug()),
  );
  protected readonly paymentsViewer = computed(() =>
    paymentsViewer(this.camp()?.role, this.context.orgSlug()),
  );

  private readonly openSessions = openRows<CampSessionRow>({
    key: computed(() => this.camp()?.campId ?? null),
    rows: computed(() => {
      const view = this.sessions();
      return view.status === 'ready' ? view.sessions : null;
    }),
    id: (row) => row.campSessionId,
    opensOnLoad: (row) =>
      row.endDate >= dateAtUtcMinus12(Date.now()) && row.registeredCount + row.waitlistCount > 0,
  });

  protected readonly deleting = signal<string | null>(null);
  protected readonly undoing = signal(false);
  protected readonly undoNote = signal<string | null>(null);
  protected readonly outcome = signal<Outcome | null>(null);
  protected readonly failure = signal<{ title: string; description: string } | null>(null);

  private readonly frame = viewChild(ProgramFrame);
  private readonly registrantMarks = viewChild(RegistrantMarks);
  private readonly statusBox = viewChild<ElementRef<HTMLElement>>('statusBox');
  private readonly failureAlert = viewChild<AdminAlert>('failureAlert');
  private readonly addButton = viewChild<ElementRef<HTMLButtonElement>>('addButton');
  private readonly addPanel = viewChild<FormPanel>('addPanel');
  private readonly editPanel = viewChild<FormPanel>('editPanel');
  private readonly savedNotice = viewChild<SavedNotice>('savedNotice');
  private readonly savedNotices = viewChildren(SavedNotice);
  protected readonly rowSaves = new RowSaves<'places' | 'price'>();
  protected readonly addForm = viewChild(CampSessionForm);
  protected readonly placesEditor = viewChild(PlacesEditor);
  protected readonly priceEditor = viewChild(SessionPriceEditor);

  private readonly campId = computed(() => this.camp()?.campId);
  protected readonly notice = linkedSignal<string | undefined, SavedChange | null>({
    source: this.campId,
    computation: () => null,
  });
  protected readonly carried = linkedSignal<string | undefined, CampSessionTextModel | null>({
    source: this.campId,
    computation: () => null,
  });
  private readonly editingId = signal<string | null>(null);
  protected readonly editing = heldRow(this.rows, (row) => row.campSessionId, this.editingId);

  private readonly editors = computed(() => [this.placesEditor(), this.priceEditor()]);
  private readonly editUndoing = computed(() => this.editors().some((editor) => editor?.undoing()));
  protected readonly editBusy = computed(
    () => this.editUndoing() || this.editors().some((editor) => editor?.saving()),
  );

  protected readonly dialogOpen = computed(() => this.frame()?.dialogOpen() ?? false);
  protected readonly markOfflineOpen = computed(() => this.registrantMarks()?.isOpen() ?? false);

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

  protected startAdd(opener: HTMLElement): void {
    if (!this.clearNotices()) return;
    this.addPanel()?.open(opener);
  }

  protected startEdit(row: CampSessionRow, opener: HTMLElement): void {
    if (!this.clearNotices()) return;
    this.editingId.set(row.campSessionId);
    this.editPanel()?.open(opener);
  }

  protected added(next: CampSessionTextModel): void {
    this.carried.set(next);
    this.addPanel()?.close({
      onClosed: () => this.notice.set({ saved: 'Session added.' }),
      whenOpenerGone: () => this.savedNotice()?.focus(),
    });
  }

  /** The panel stays while the other value holds typing or its Undo runs, so a save never discards either. */
  protected rowSaved(value: 'places' | 'price', change: SavedChange): void {
    this.rowSaves.add(value, change);
    if (this.placesEditor()?.unsaved() || this.priceEditor()?.unsaved()) return;
    if (this.editUndoing()) return;
    this.editPanel()?.close();
  }

  protected editClosed(): void {
    this.rowSaves.show(this.editingId()!);
  }

  protected readonly savePlaces: PlacesSave = async (target, places) => {
    const campSessionId = target as Id<'campSessions'>;
    const { name } = this.editing()!;
    const { previousPlaces } = await this.placesCall.run({ campSessionId, places });
    return {
      saved: `Places saved for ${name}.`,
      restored: `Places restored for ${name}.`,
      undo: () => this.placesCall.run({ campSessionId, places: previousPlaces }),
    };
  };

  protected readonly savePrice: SessionPriceSave = (target, { prices, expected }) =>
    this.priceCall.run({
      campSessionId: target as Id<'campSessions'>,
      priceCents: centsOf(prices, 'price'),
      expected: { priceCents: centsOf(expected, 'price') },
    });

  protected isOpen(row: CampSessionRow): boolean {
    return this.openSessions.isOpen(row);
  }

  protected registrantsId(row: CampSessionRow): string {
    return `registrants-${row.campSessionId}`;
  }

  protected toggleRegistrants(row: CampSessionRow): void {
    this.openSessions.toggle(row);
  }

  protected keepsCampPublished(sessionCount: number): boolean {
    return this.camp()?.status === 'published' && sessionCount === 1;
  }

  protected dates(row: CampSessionRow): string {
    return seasonDates(row.startDate, row.endDate);
  }

  protected times(row: CampSessionRow): string | null {
    return campSessionTimes(row.dailyStartTime, row.dailyEndTime);
  }

  protected places(places: number): string {
    return `${places} ${places === 1 ? 'place' : 'places'}`;
  }

  protected price({ priceCents: cents = 0 }: CampSessionRow): string {
    return priceLine([{ cents }]);
  }

  protected closes(row: CampSessionRow): string {
    return formatCalendarDate(row.registrationDeadline);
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
    if (state === 'ready' && this.sessions().status === 'loading') return;
    this.landing.settle();
    if (state !== 'ready') return;
    afterNextRender(
      () => {
        const opener = this.addButton()?.nativeElement;
        if (opener) this.startAdd(opener);
      },
      { injector: this.injector },
    );
  }

  protected askToRemove(row: CampSessionRow, event: Event): void {
    if (this.deleting() !== null) return;
    this.askFirst()?.ask({
      question: {
        icon: 'lucideTrash2',
        heading: `Delete ${row.name}?`,
        body: 'The session goes off the camp. You can undo this right after.',
        action: 'Delete session',
      },
      opener: event.currentTarget as HTMLElement,
      run: () => this.remove(row),
      whenOpenerGone: () => this.sessionsHeading()?.nativeElement.focus(),
    });
  }

  private async remove(row: CampSessionRow): Promise<void> {
    if (this.deleting() !== null) return;
    this.failure.set(null);
    this.outcome.set(null);
    this.clearNotices();
    this.undoNote.set(null);
    this.deleting.set(row.campSessionId);
    try {
      await this.removeCall.run({ campSessionId: row.campSessionId });
      this.outcome.set({ kind: 'deleted', session: row });
      // The Delete button that had focus goes with its row.
      this.focusAfterRender(() => this.statusBox()?.nativeElement.focus());
    } catch (failure) {
      this.failure.set(this.deleteFailure(row, failure));
      this.focusAfterRender(() => this.failureAlert()?.focus());
    } finally {
      this.deleting.set(null);
    }
  }

  protected async undo(session: CampSessionRow): Promise<void> {
    if (this.undoing()) return;
    this.undoNote.set(null);
    if (!this.online()) {
      this.undoNote.set(this.offlineNote());
      return;
    }
    const camp = this.camp();
    if (!camp) return;
    this.undoing.set(true);
    try {
      await this.addCall.run({
        campId: camp.campId,
        name: session.name,
        startDate: session.startDate,
        endDate: session.endDate,
        ...(session.dailyStartTime !== undefined && { dailyStartTime: session.dailyStartTime }),
        ...(session.dailyEndTime !== undefined && { dailyEndTime: session.dailyEndTime }),
        places: session.places,
        registrationDeadline: session.registrationDeadline,
        ...(session.priceCents !== undefined && { priceCents: session.priceCents }),
      });
      this.outcome.set({ kind: 'restored', name: session.name });
      // The Undo button that had focus is gone.
      this.focusAfterRender(() => this.statusBox()?.nativeElement.focus());
    } catch (failure) {
      this.undoNote.set(
        failure instanceof ConvexOfflineError
          ? this.offlineNote()
          : this.restoreFailure(session, failure),
      );
    } finally {
      this.undoing.set(false);
    }
  }

  private restoreFailure({ name }: CampSessionRow, failure: unknown): string {
    const priceRefusal = priceRefusalOf(
      failure,
      CAMP_SESSION_PRICE_FIELDS,
      CAMP_SESSION_PRICE_TEXTS,
    );
    return priceRefusal
      ? `${name} could not be restored. ${priceRefusal.message}`
      : `${name} ${RESTORE_FAILED}`;
  }

  private deleteFailure(row: CampSessionRow, failure: unknown) {
    const title = `${row.name} could not be deleted.`;
    if (failure instanceof ConvexOfflineError) {
      return {
        title: offlineTitle(this.cause(), 'removed'),
        description: "Try again when you're connected.",
      };
    }
    const refusal = failure instanceof ConvexError ? (failure.data as { message?: unknown }) : null;
    const message = typeof refusal?.message === 'string' ? refusal.message : DELETE_FAILED;
    return { title, description: message };
  }

  private offlineNote(): string {
    return `${offlineTitle(this.cause(), 'undone')} Try again when you're connected.`;
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
