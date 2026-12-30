import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  afterRenderEffect,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArrowRight } from '@ng-icons/lucide';
import { injectOnline } from '../../core/data/convex';
import { MousePressKeepsFocus } from '../../core/forms/mouse-press-keeps-focus';
import { MainFocusRecord } from '../../core/replaced-focus';
import { HlmFieldImports } from '../../ui/field';
import { HlmSkeleton } from '../../ui/skeleton';
import { HlmSpinner } from '../../ui/spinner';
import type { StaffRole } from '../staff-roles';
import { AdminAlert } from './admin-alert';
import { adminPath } from './admin-path';
import { AssignmentChoice, type ChosenIds } from './assignment-choice';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from './button-classes';
import type { ConfirmAlertView } from './confirm-dialog';
import { FailureAlert } from './failure-alert';
import {
  offlineAlert,
  sameIds,
  staffRoleOf,
  staffSummary,
  storedAccess,
  type MemberRow,
  type StaffChange,
  type StoredAccess,
} from './staff-access';
import {
  assignmentPhrase,
  listsFor,
  StaffAssignmentPicker,
  type StaffPrograms,
} from './staff-assignment-picker';
import { StaffAccessText } from './staff-access-text';
import { StaffCoaching } from './staff-coaching';
import { StaffRoleChoice } from './staff-role-choice';
import { STICKY_FOOTER_CLEARANCE, StickyFooter } from './sticky-footer';
import { StickyFooterFocus } from './sticky-footer-focus';

const NOTHING: ChosenIds = { leagueIds: [], programIds: [] };
const ASK_AN_OWNER = 'Ask an owner to make them an owner or admin.';

/** What one person on the staff may do, and the one place that changes it. */
@Component({
  selector: 'app-staff-member-form',
  imports: [
    AdminAlert,
    FailureAlert,
    HlmFieldImports,
    HlmSkeleton,
    HlmSpinner,
    MousePressKeepsFocus,
    NgIcon,
    RouterLink,
    StaffAccessText,
    StaffAssignmentPicker,
    StaffCoaching,
    StaffRoleChoice,
    StickyFooter,
    StickyFooterFocus,
  ],
  providers: [provideIcons({ lucideArrowRight })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div
      role="status"
      data-slot="changed-elsewhere"
      class="px-4 not-empty:pt-4 md:px-5 md:not-empty:pt-5"
    >
      @if (changedElsewhere() && (isReadOnly() || !alert())) {
        <app-admin-alert
          #news
          kind="info"
          title="Someone else just changed this."
          [description]="changedText()"
        />
      }
    </div>
    @if (isReadOnly()) {
      <div class="flex flex-col gap-5 px-4 py-4 text-sm md:px-5 md:py-5">
        <app-staff-access-text [access]="member()" />
        @if (!changedElsewhere()) {
          <p>{{ whyReadOnly() }}</p>
        }
        <app-staff-coaching
          [programs]="member().coaches ?? []"
          [organizationSlug]="organizationSlug()"
        />
      </div>
    } @else {
      <form
        appStickyFooterFocus
        novalidate
        aria-labelledby="member-access-heading"
        class="px-4 py-4 md:px-5 md:py-5"
        (submit)="save($event)"
      >
        @if (alert(); as alert) {
          <app-failure-alert [alert]="alert" class="mb-5" />
        }
        <div hlmFieldGroup [class]="clearanceClass">
          <app-staff-role-choice
            idPrefix="member-"
            [roles]="roles()"
            [(role)]="role"
            [managed]="managed()"
            [notes]="notes()"
          />
          @if (role() === 'assigned') {
            @if (lists(); as lists) {
              @if (hasPrograms()) {
                <app-staff-assignment-picker
                  idPrefix="member-"
                  [choice]="choice"
                  [leagues]="lists.leagues"
                  [tournaments]="lists.tournaments"
                  [camps]="lists.camps"
                  [training]="lists.training"
                />
              } @else {
                <div class="text-sm">
                  <p class="text-muted-foreground">
                    Create a league first to make someone a manager.
                  </p>
                  <a
                    [routerLink]="leaguesPath()"
                    fragment="create-league"
                    class="mt-2 inline-flex items-center gap-1 rounded-md font-medium text-primary underline underline-offset-4 pointer-coarse:min-h-11"
                    >Create a league<ng-icon
                      name="lucideArrowRight"
                      class="text-base"
                      aria-hidden="true"
                  /></a>
                </div>
              }
            } @else if (programs().failure) {
              <app-admin-alert
                #listAlert
                kind="error"
                [title]="programs().failure!"
                description="Check your connection and try again."
              />
            } @else {
              <div>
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
              </div>
            }
          }
          <app-staff-coaching
            [programs]="member().coaches ?? []"
            [organizationSlug]="organizationSlug()"
          />
        </div>
        <div appStickyFooter>
          <div class="flex flex-wrap gap-2">
            <button
              type="submit"
              appMousePressKeepsFocus
              data-slot="button"
              [class]="primaryButton"
              [class.opacity-50]="saveDimmed() && !saving()"
              [attr.aria-disabled]="saveDimmed() ? 'true' : null"
            >
              @if (saving()) {
                <hlm-spinner data-icon="inline-start" />Saving…
              } @else {
                Save
              }
            </button>
            <button
              type="button"
              appMousePressKeepsFocus
              data-slot="button"
              [class]="outlineButton"
              [class.opacity-50]="busy()"
              [attr.aria-disabled]="busy() ? 'true' : null"
              (click)="cancel()"
            >
              Cancel
            </button>
          </div>
        </div>
        <p role="status" class="sr-only">{{ saving() ? 'Saving.' : '' }}</p>
      </form>
      <div class="border-t border-border px-4 py-3 md:px-5">
        <button
          #removeButton
          type="button"
          data-slot="button"
          aria-haspopup="dialog"
          class="-ms-1.5 inline-flex h-9 items-center rounded-lg px-1.5 text-sm font-medium text-destructive transition-colors hover:bg-muted"
          [class.opacity-50]="busy()"
          [attr.aria-disabled]="busy() ? 'true' : null"
          (click)="askToRemove()"
        >
          Remove from staff
        </button>
      </div>
    }
  `,
})
export class StaffMemberForm {
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly focusRecord = inject(MainFocusRecord);

  /** As the list has it now, which is what a save starts from. */
  readonly member = input.required<MemberRow>();
  /** Why the viewer can only read this, or `null` when they may change it. */
  readonly whyReadOnly = input.required<string | null>();
  readonly mayManageAdmins = input.required<boolean>();
  readonly programs = input.required<StaffPrograms>();
  readonly organizationSlug = input.required<string>();
  /** The viewer's own change to the staff is on its way. */
  readonly busy = input.required<boolean>();

  readonly changed = output<StaffChange>();
  readonly cancelled = output();
  readonly removalAsked = output();

  protected readonly online = injectOnline();
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly clearanceClass = STICKY_FOOTER_CLEARANCE;
  protected readonly placeholders = [1, 2, 3];

  protected readonly role = linkedSignal<MemberRow, StaffRole>({
    source: this.member,
    computation: (member, previous) => previous?.value ?? staffRoleOf(member),
  });
  protected readonly saving = signal(false);
  protected readonly alert = signal<ConfirmAlertView | null>(null);

  private readonly stored = computed(() => storedAccess(this.member()), { equal: sameAccess });
  protected readonly lists = computed(() => {
    const { lists } = this.programs();
    return lists && listsFor(lists, this.stored());
  });
  protected readonly choice = new AssignmentChoice(
    () => (this.lists()?.leagues ?? []).map(({ leagueId }) => leagueId),
    () => (this.lists()?.tournaments ?? []).map(({ programId }) => programId),
    () => (this.lists()?.camps ?? []).map(({ programId }) => programId),
    () => (this.lists()?.training ?? []).map(({ programId }) => programId),
    () => this.role() === 'assigned',
  );
  protected readonly managed = computed(() => assignmentPhrase(this.lists()));
  protected readonly leaguesPath = computed(() => adminPath(this.organizationSlug(), 'leagues'));
  private readonly offered = computed(() => {
    const { leagues = [], tournaments = [], camps = [], training = [] } = this.lists() ?? {};
    return {
      leagueIds: leagues.map(({ leagueId }) => leagueId),
      programIds: [...tournaments, ...camps, ...training].map(({ programId }) => programId),
    };
  });
  protected readonly hasPrograms = computed(
    () => this.offered().leagueIds.length + this.offered().programIds.length > 0,
  );

  protected readonly roles = computed<StaffRole[]>(() => [
    ...(this.mayManageAdmins() ? (['owner', 'admin'] as const) : []),
    'assigned',
    // Kept while it is chosen, so that someone else's change never takes a choice away.
    ...(this.member().coaches || this.role() === 'coach' ? (['coach'] as const) : []),
  ]);
  protected readonly notes = computed(() => (this.mayManageAdmins() ? [] : [ASK_AN_OWNER]));

  protected readonly isReadOnly = computed(() => this.whyReadOnly() !== null);
  protected readonly changedElsewhere = linkedSignal<
    { stored: StoredAccess; isReadOnly: boolean },
    boolean
  >({
    source: () => ({ stored: this.stored(), isReadOnly: this.isReadOnly() }),
    computation: ({ isReadOnly }, previous) =>
      previous !== undefined &&
      (previous.value || isReadOnly !== previous.source.isReadOnly || !untracked(this.busy)),
  });
  protected readonly changedText = computed(() => {
    const next = this.whyReadOnly() ?? 'What you chose is still here, and Save applies it.';
    return `Now: ${staffSummary(this.member())}. ${next}`;
  });

  private readonly needsPrograms = computed(
    () => this.role() === 'assigned' && !this.hasPrograms() && !this.isUnchanged(),
  );
  protected readonly saveDimmed = computed(
    () => this.busy() || !this.online() || this.needsPrograms(),
  );

  private readonly picker = viewChild(StaffAssignmentPicker);
  private readonly alertBox = viewChild(FailureAlert);
  private readonly listAlert = viewChild<AdminAlert>('listAlert');
  private readonly news = viewChild<AdminAlert>('news');
  private readonly removeButton = viewChild<ElementRef<HTMLButtonElement>>('removeButton');

  constructor() {
    let isFilled = false;
    // Once, when the lists first answer, so a later answer never undoes the user's own choice.
    effect(() => {
      if (!this.lists() || isFilled) return;
      isFilled = true;
      untracked(() => this.checkStoredPrograms());
    });
    afterRenderEffect(() => {
      this.isReadOnly();
      if (this.focusRecord.focusFellWithRemovedElement()) untracked(this.news)?.focus();
    });
  }

  /** The change this form asked for did not happen. */
  failed(alert: ConfirmAlertView): void {
    this.saving.set(false);
    // WebKit does not focus a clicked button, so `document.activeElement` cannot say what the user pressed last.
    this.showAlert(alert, this.focusRecord.lastIsInside(this.host));
  }

  /** For the end of a removal that did not happen. */
  focusRemove(): void {
    const button = this.removeButton()?.nativeElement;
    if (button) button.focus();
    else this.news()?.focus();
  }

  protected cancel(): void {
    if (!this.busy()) this.cancelled.emit();
  }

  protected askToRemove(): void {
    if (!this.busy()) this.removalAsked.emit();
  }

  protected save(event: Event): void {
    event.preventDefault();
    if (this.busy()) return;
    this.alert.set(null);
    if (this.isUnchanged()) {
      this.cancelled.emit();
      return;
    }
    if (this.needsPrograms()) {
      this.listAlert()?.focus();
      return;
    }
    if (this.choice.submitted()) {
      this.afterRender(() => this.picker()?.focusFirst());
      return;
    }
    if (!this.online()) {
      this.showAlert(offlineAlert(this.member().name), true);
      return;
    }
    this.changedElsewhere.set(false);
    this.saving.set(true);
    this.changed.emit({ member: this.member(), role: this.role(), chosen: this.chosen() });
  }

  private isUnchanged(): boolean {
    const isSameRole = this.role() === staffRoleOf(this.member());
    if (!isSameRole || this.role() !== 'assigned') return isSameRole;
    if (!this.lists()) return true;
    const { leagueIds, programIds } = this.chosen();
    return leagueIds.length + programIds.length > 0 && sameIds(this.chosen(), this.stored());
  }

  /** The lists stop at 200 each, so what someone runs past that has no check box, and is kept. */
  private chosen(): ChosenIds {
    if (this.role() !== 'assigned') return NOTHING;
    const { leagueIds, programIds } = this.choice.ids();
    const offered = this.offered();
    const stored = this.stored();
    return {
      leagueIds: [
        ...leagueIds,
        ...stored.leagueIds.filter((id) => !offered.leagueIds.includes(id)),
      ],
      programIds: [
        ...programIds,
        ...stored.programIds.filter((id) => !offered.programIds.includes(id)),
      ],
    };
  }

  private checkStoredPrograms(): void {
    const { leagueIds, programIds } = this.offered();
    const isOnlyOne = leagueIds.length + programIds.length === 1;
    const opensAsManager = staffRoleOf(this.member()) === 'assigned';
    // The only thing to run is checked for whoever is made a manager here.
    const checked = isOnlyOne && !opensAsManager ? this.offered() : this.stored();
    this.choice.check(checked, this.lists()!);
  }

  private showAlert(alert: ConfirmAlertView, takesFocus: boolean): void {
    this.alert.set(alert);
    if (takesFocus) this.afterRender(() => this.alertBox()?.focus());
  }

  private afterRender(run: () => void): void {
    afterNextRender(run, { injector: this.injector });
  }
}

function sameAccess(a: StoredAccess, b: StoredAccess): boolean {
  return a.role === b.role && sameIds(a, b);
}
