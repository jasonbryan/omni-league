import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArrowRight } from '@ng-icons/lucide';
import { ConvexError } from 'convex/values';
import type { Id } from '../../../../convex/_generated/dataModel';
import {
  ASSIGNMENT_CHANGE_MESSAGES,
  chosenAssignmentGone,
  ROLE_CHANGE_MESSAGES,
  type RoleChangeRefusal,
} from '../../../../convex/lib/roleChange';
import type { Role } from '../../../../convex/lib/roles';
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import { MousePressKeepsFocus } from '../../core/forms/mouse-press-keeps-focus';
import { MainFocusRecord } from '../../core/replaced-focus';
import { HlmFieldImports } from '../../ui/field';
import { HlmSkeleton } from '../../ui/skeleton';
import { HlmSpinner } from '../../ui/spinner';
import { AdminAlert } from './admin-alert';
import { AdminOfflineAlert } from './admin-offline-alert';
import { adminPath } from './admin-path';
import { AssignmentChoice, type ChosenIds, type ChosenSeason } from './assignment-choice';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from './button-classes';
import {
  assignmentLoadFailure,
  StaffAssignmentPicker,
  type InviteCampChoice,
  type InviteLeagueChoice,
  type InviteTournamentChoice,
  type InviteTrainingChoice,
} from './staff-assignment-picker';
import { STICKY_FOOTER_CLEARANCE, StickyFooter } from './sticky-footer';
import { StickyFooterFocus } from './sticky-footer-focus';
import { seasonLabel } from '../season-label';
import { ROLE_WITH_ARTICLE } from '../staff-roles';

export interface OrganizerMember {
  membershipId: Id<'memberships'>;
  name: string;
  role: Role;
  leagueIds?: Id<'leagues'>[] | undefined;
  seasons?: ChosenSeason[] | undefined;
  programIds?: Id<'programs'>[] | undefined;
  leagueNames?: string[] | undefined;
  tournamentNames?: string[] | undefined;
  campNames?: string[] | undefined;
  trainingNames?: string[] | undefined;
  coaches?: unknown[] | undefined;
}

export type OrganizerFormMode = 'make' | 'change';

export interface OrganizerSaved {
  member: OrganizerMember;
  assignedNames: string[];
}

export interface Assignments extends ChosenIds {
  names: string[];
}

export interface AssignmentsSaved {
  member: OrganizerMember;
  previous: Assignments;
  saved: Assignments;
}

type FormAlert =
  { kind: 'offline' } | { kind: 'refused'; reason: RoleChangeRefusal } | { kind: 'failed' };

const REFUSALS: readonly string[] = [
  'ownRole',
  'roleChanged',
  'assignmentsChanged',
  'assignmentGone',
] satisfies RoleChangeRefusal[];

export interface AssignedNames {
  leagueNames?: string[] | undefined;
  seasons?: { name: string; leagueName: string }[] | undefined;
  tournamentNames?: string[] | undefined;
  campNames?: string[] | undefined;
  trainingNames?: string[] | undefined;
}

export function assignedNameList(member: AssignedNames): string[] {
  return [
    ...(member.leagueNames ?? []),
    ...(member.seasons ?? []).map(seasonLabel),
    ...(member.tournamentNames ?? []),
    ...(member.campNames ?? []),
    ...(member.trainingNames ?? []),
  ];
}

function assignmentsOf(member: OrganizerMember): Assignments {
  return {
    leagueIds: member.leagueIds ?? [],
    seasonIds: (member.seasons ?? []).map(({ seasonId }) => seasonId),
    programIds: member.programIds ?? [],
    names: assignedNameList(member),
  };
}

function sameIds(a: ChosenIds, b: ChosenIds): boolean {
  const left = new Set<string>([...a.leagueIds, ...a.seasonIds, ...a.programIds]);
  const right = new Set<string>([...b.leagueIds, ...b.seasonIds, ...b.programIds]);
  return left.size === right.size && [...left].every((id) => right.has(id));
}

function codeOf(failure: unknown): string | null {
  if (!(failure instanceof ConvexError)) return null;
  const data: unknown = failure.data;
  const code = typeof data === 'object' && data !== null && 'code' in data ? data.code : null;
  return typeof code === 'string' ? code : null;
}

function messageOf(failure: unknown): string | null {
  const data: unknown = failure instanceof ConvexError ? failure.data : null;
  const message =
    typeof data === 'object' && data !== null && 'message' in data ? data.message : null;
  return typeof message === 'string' ? message : null;
}

@Component({
  selector: 'app-staff-organizer-form',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    HlmFieldImports,
    HlmSkeleton,
    HlmSpinner,
    MousePressKeepsFocus,
    NgIcon,
    RouterLink,
    StaffAssignmentPicker,
    StickyFooter,
    StickyFooterFocus,
  ],
  providers: [provideIcons({ lucideArrowRight })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <form
      appStickyFooterFocus
      novalidate
      aria-labelledby="member-access-heading"
      class="px-4 py-4 md:px-5 md:py-5"
      (submit)="save($event)"
    >
      @if (alert(); as alert) {
        @if (alert.kind === 'offline') {
          <app-admin-offline-alert #failureAlert [description]="offlineText()" class="mb-5" />
        } @else {
          <app-admin-alert
            #failureAlert
            kind="error"
            [title]="alertTitle()"
            [description]="alertText(alert)"
            class="mb-5"
          />
        }
      }
      @if (ready()) {
        @if (hasChoices()) {
          <div hlmFieldGroup [class]="clearanceClass">
            <app-staff-assignment-picker
              idPrefix="organizer-"
              [choice]="choice"
              [leagues]="leagues() ?? []"
              [tournaments]="tournaments() ?? []"
              [camps]="camps() ?? []"
              [training]="training() ?? []"
            />
          </div>
        } @else {
          <p class="text-sm text-muted-foreground">
            Create a league first to make someone a manager.
          </p>
          <a
            [routerLink]="leaguesPath()"
            fragment="create-league"
            class="mt-2 inline-flex items-center gap-1 rounded-md text-sm font-medium text-primary underline underline-offset-4 pointer-coarse:min-h-11"
            >Create a league<ng-icon name="lucideArrowRight" class="text-base" aria-hidden="true"
          /></a>
        }
      } @else if (loadFailed()) {
        <app-admin-alert
          kind="error"
          [title]="loadFailure()"
          description="Check your connection and try again."
        />
      } @else {
        <p role="status" class="sr-only">Loading the leagues.</p>
        <div aria-hidden="true">
          <div class="flex h-5 items-center">
            <div hlmSkeleton class="h-3.5 w-20 rounded-md"></div>
          </div>
          @for (placeholder of placeholders; track placeholder) {
            <div class="mt-3 flex h-5 items-center gap-3 pointer-coarse:h-11">
              <div hlmSkeleton class="size-4 shrink-0 rounded-sm"></div>
              <div hlmSkeleton class="h-3.5 w-48 max-w-full rounded-md"></div>
            </div>
          }
        </div>
      }
      <div appStickyFooter>
        <div class="flex flex-wrap gap-2">
          @if (ready() && hasChoices()) {
            <button
              type="submit"
              appMousePressKeepsFocus
              data-slot="button"
              [class]="primaryButton"
              [class.opacity-50]="!online() && !saving()"
              [attr.aria-disabled]="saving() || !online() ? 'true' : null"
            >
              @if (saving()) {
                <hlm-spinner data-icon="inline-start" />Saving…
              } @else {
                Save
              }
            </button>
          }
          <button
            type="button"
            appMousePressKeepsFocus
            data-slot="button"
            [class]="outlineButton"
            [class.opacity-50]="saving()"
            [attr.aria-disabled]="saving() ? 'true' : null"
            (click)="cancel()"
          >
            Cancel
          </button>
        </div>
      </div>
      <p role="status" class="sr-only">{{ saving() ? savingText() : '' }}</p>
    </form>
  `,
})
export class StaffOrganizerForm {
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly focusRecord = inject(MainFocusRecord);
  private readonly setRole = injectMutation(api.memberships.setRole);
  private destroyed = false;
  private preselected = false;
  private startingAtOpen: Assignments | null = null;
  private seasonsAtOpen: readonly ChosenSeason[] | null = null;
  // After an assignmentsChanged refusal the live row is what the server compares against.
  private startingFollowsRow = false;

  readonly member = input.required<OrganizerMember>();
  readonly mode = input<OrganizerFormMode>('make');
  readonly organizationSlug = input.required<string>();
  readonly leagues = input<readonly InviteLeagueChoice[] | undefined>();
  readonly tournaments = input<readonly InviteTournamentChoice[] | undefined>();
  readonly camps = input<readonly InviteCampChoice[] | undefined>();
  readonly training = input<readonly InviteTrainingChoice[] | undefined>();
  readonly leaguesFailed = input(false);
  readonly tournamentsFailed = input(false);
  readonly campsFailed = input(false);
  readonly trainingFailed = input(false);

  readonly cancelled = output();
  readonly saved = output<OrganizerSaved>();
  readonly assignmentsSaved = output<AssignmentsSaved>();

  protected readonly online = injectOnline();
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly clearanceClass = STICKY_FOOTER_CLEARANCE;
  protected readonly placeholders = [1, 2, 3];

  readonly saving = signal(false);
  protected readonly alert = signal<FormAlert | null>(null);
  protected readonly choice = new AssignmentChoice(
    () => (this.leagues() ?? []).map((league) => league.leagueId),
    () => (this.tournaments() ?? []).map((tournament) => tournament.programId),
    () => (this.camps() ?? []).map((camp) => camp.programId),
    () => (this.training() ?? []).map((training) => training.programId),
    () => true,
    () => this.mode() === 'change' && (this.member().coaches?.length ?? 0) > 0,
  );

  protected readonly ready = computed(
    () =>
      this.leagues() !== undefined &&
      this.tournaments() !== undefined &&
      this.camps() !== undefined &&
      this.training() !== undefined,
  );
  private readonly choiceCount = computed(
    () =>
      (this.leagues()?.length ?? 0) +
      (this.tournaments()?.length ?? 0) +
      (this.camps()?.length ?? 0) +
      (this.training()?.length ?? 0),
  );
  protected readonly hasChoices = computed(() => this.choiceCount() > 0);
  protected readonly loadFailed = computed(
    () =>
      this.leaguesFailed() ||
      this.tournamentsFailed() ||
      this.campsFailed() ||
      this.trainingFailed(),
  );
  protected readonly loadFailure = computed(() =>
    assignmentLoadFailure({
      leagues: this.leaguesFailed(),
      tournaments: this.tournamentsFailed(),
      camps: this.campsFailed(),
      training: this.trainingFailed(),
    }),
  );
  protected readonly leaguesPath = computed(() => adminPath(this.organizationSlug(), 'leagues'));
  private readonly currentRole = computed(() => ROLE_WITH_ARTICLE[this.member().role]);
  protected readonly offlineText = computed(() =>
    this.mode() === 'change'
      ? ASSIGNMENT_CHANGE_MESSAGES.offline(this.member().name)
      : `${this.member().name} is still ${this.currentRole()}. Try again when you're connected.`,
  );
  protected readonly alertTitle = computed(() =>
    this.mode() === 'change'
      ? 'The leagues, seasons, and programs could not be saved.'
      : 'The role could not be changed.',
  );
  protected readonly savingText = computed(() =>
    this.mode() === 'change' ? 'Saving the leagues, seasons, and programs.' : 'Saving the role.',
  );

  private readonly picker = viewChild(StaffAssignmentPicker);
  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    // Once, when the lists first answer, so a later answer never undoes the user's own choice.
    effect(() => {
      this.startingAtOpen ??= untracked(() => assignmentsOf(this.member()));
      this.seasonsAtOpen ??= untracked(() => this.member().seasons ?? []);
      if (!this.ready() || this.preselected) return;
      this.preselected = true;
      if (untracked(this.mode) === 'change') untracked(() => this.checkStarting());
      else if (this.choiceCount() === 1) untracked(() => this.checkTheOnlyChoice());
    });
  }

  protected alertText(alert: Exclude<FormAlert, { kind: 'offline' }>): string {
    const name = this.member().name;
    if (this.mode() === 'change') {
      if (alert.kind === 'failed') return ASSIGNMENT_CHANGE_MESSAGES.failed(name);
      return alert.reason === 'assignmentGone'
        ? ASSIGNMENT_CHANGE_MESSAGES.chosenGone(name)
        : ROLE_CHANGE_MESSAGES[alert.reason](name);
    }
    if (alert.kind === 'failed')
      return `${name}'s role is unchanged. Reload the page and try again.`;
    return alert.reason === 'assignmentGone'
      ? chosenAssignmentGone(name, this.currentRole())
      : ROLE_CHANGE_MESSAGES[alert.reason](name);
  }

  protected cancel(): void {
    if (this.saving()) return;
    this.cancelled.emit();
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.saving() || !this.ready() || !this.hasChoices()) return;
    this.alert.set(null);
    if (this.choice.submitted()) {
      this.focusAfterRender(() => this.picker()?.focusFirst());
      return;
    }
    if (this.mode() === 'change') {
      await this.saveChange();
      return;
    }
    if (!this.online()) {
      this.showOffline();
      return;
    }
    const member = this.member();
    const assignedNames = this.chosenNames();
    this.saving.set(true);
    try {
      await this.setRole.run({
        membershipId: member.membershipId,
        fromRole: member.role,
        role: 'assigned',
        ...this.choice.ids(),
      });
      if (!this.destroyed) this.saved.emit({ member, assignedNames });
    } catch (failure) {
      if (!this.destroyed) this.failed(failure);
    } finally {
      this.saving.set(false);
    }
  }

  private async saveChange(): Promise<void> {
    const previous = this.starting();
    const chosen = this.idsToSend(previous);
    if (sameIds(chosen, previous)) {
      this.cancelled.emit();
      return;
    }
    if (!this.online()) {
      this.showOffline();
      return;
    }
    this.startingAtOpen = previous;
    this.startingFollowsRow = false;
    const member = this.member();
    const saved = { ...chosen, names: this.chosenNames() };
    this.saving.set(true);
    try {
      await this.setRole.run({
        membershipId: member.membershipId,
        fromRole: 'assigned',
        role: 'assigned',
        ...chosen,
        fromAssignments: {
          leagueIds: previous.leagueIds,
          seasonIds: previous.seasonIds,
          programIds: previous.programIds,
        },
      });
      if (!this.destroyed) this.assignmentsSaved.emit({ member, previous, saved });
    } catch (failure) {
      if (!this.destroyed) this.failed(failure);
    } finally {
      this.saving.set(false);
    }
  }

  private starting(): Assignments {
    return this.startingFollowsRow || this.startingAtOpen === null
      ? assignmentsOf(this.member())
      : this.startingAtOpen;
  }

  /** The lists stop at 200 each, so an assignment past that has no check box; it is kept while the row still holds it. */
  private idsToSend(previous: Assignments): ChosenIds {
    const chosen = this.choice.ids();
    const listedLeagues = new Set((this.leagues() ?? []).map(({ leagueId }) => leagueId));
    const listedPrograms = new Set(
      [...(this.tournaments() ?? []), ...(this.camps() ?? []), ...(this.training() ?? [])].map(
        ({ programId }) => programId,
      ),
    );
    const live = assignmentsOf(this.member());
    const keptSeasons = (this.member().seasons ?? []).filter(
      ({ seasonId, leagueId }) =>
        !listedLeagues.has(leagueId) && previous.seasonIds.includes(seasonId),
    );
    return {
      leagueIds: [
        ...chosen.leagueIds,
        ...previous.leagueIds.filter((id) => !listedLeagues.has(id) && live.leagueIds.includes(id)),
      ],
      seasonIds: [...chosen.seasonIds, ...keptSeasons.map(({ seasonId }) => seasonId)],
      programIds: [
        ...chosen.programIds,
        ...previous.programIds.filter(
          (id) => !listedPrograms.has(id) && live.programIds.includes(id),
        ),
      ],
    };
  }

  private showOffline(): void {
    this.alert.set({ kind: 'offline' });
    this.focusAfterRender(() => this.failureAlert()?.focus());
  }

  private failed(failure: unknown): void {
    const ownsFocus = this.replyOwnsFocus();
    const code = codeOf(failure);
    const message = messageOf(failure);
    if (code === 'leaguesEmpty' && message !== null) {
      this.choice.setServerError(message);
      if (ownsFocus) this.focusAfterRender(() => this.picker()?.focusFirst());
      return;
    }
    if (code === 'assignmentsChanged') this.startingFollowsRow = true;
    if (failure instanceof ConvexOfflineError) this.alert.set({ kind: 'offline' });
    else if (code !== null && REFUSALS.includes(code)) {
      this.alert.set({ kind: 'refused', reason: code as RoleChangeRefusal });
    } else this.alert.set({ kind: 'failed' });
    if (ownsFocus) this.focusAfterRender(() => this.failureAlert()?.focus());
  }

  // WebKit does not focus a clicked button, so `document.activeElement` cannot say what the user pressed last.
  private replyOwnsFocus(): boolean {
    return this.focusRecord.lastIsInside(this.host);
  }

  private chosenNames(): string[] {
    const { leagueIds, programIds } = this.choice.ids();
    const programs = [
      ...(this.tournaments() ?? []),
      ...(this.camps() ?? []),
      ...(this.training() ?? []),
    ];
    return [
      ...(this.leagues() ?? [])
        .filter((league) => leagueIds.includes(league.leagueId))
        .map(({ name }) => name),
      ...this.choice.chosenSeasons().map(seasonLabel),
      ...programs
        .filter((program) => programIds.includes(program.programId))
        .map(({ name }) => name),
    ];
  }

  private checkStarting(): void {
    const { leagueIds, programIds } = this.starting();
    const ofList = (list: readonly { programId: Id<'programs'> }[] | undefined) =>
      new Set((list ?? []).map(({ programId }) => programId));
    const tournaments = ofList(this.tournaments());
    const camps = ofList(this.camps());
    const training = ofList(this.training());
    for (const id of leagueIds) this.choice.toggleLeague(id, true);
    for (const season of this.seasonsAtOpen ?? []) this.choice.toggleSeason(season, true);
    for (const id of programIds) {
      if (tournaments.has(id)) this.choice.toggleTournament(id, true);
      else if (camps.has(id)) this.choice.toggleCamp(id, true);
      else if (training.has(id)) this.choice.toggleTraining(id, true);
    }
  }

  private checkTheOnlyChoice(): void {
    const [league] = this.leagues() ?? [];
    const [tournament] = this.tournaments() ?? [];
    const [camp] = this.camps() ?? [];
    const [training] = this.training() ?? [];
    if (league) this.choice.toggleLeague(league.leagueId, true);
    else if (tournament) this.choice.toggleTournament(tournament.programId, true);
    else if (camp) this.choice.toggleCamp(camp.programId, true);
    else if (training) this.choice.toggleTraining(training.programId, true);
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
