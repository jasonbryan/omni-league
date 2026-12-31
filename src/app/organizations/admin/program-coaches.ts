import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideKeyRound,
  lucidePencil,
  lucidePlus,
  lucideTrash2,
  lucideUserRound,
} from '@ng-icons/lucide';
import type { FunctionReturnType } from 'convex/server';
import type { Id } from '../../../../convex/_generated/dataModel';
import { minimumCoaches, ONLY_AN_OWNER_REVOKES } from '../../../../convex/lib/coachInput';
import { mayInOrganization } from '../../../../convex/lib/permissions';
import {
  ConvexOfflineError,
  api,
  injectAction,
  injectMutation,
  injectOfflineCause,
  injectOnline,
  injectQuery,
  offlineTitle,
} from '../../core/data/convex';
import { FormPanel } from '../../core/forms/form-panel';
import { injectNowAtDeadlines } from '../../core/now-at-deadlines';
import { OfflineLine } from '../../offline/offline-line';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { AddCoachLanding, CoachesLanding } from './add-coach-landing';
import { AdminAlert } from './admin-alert';
import { AskFirst } from './ask-first';
import { OUTLINE_BUTTON } from './button-classes';
import { CoachForm } from './coach-form';
import {
  coachRefusalOf,
  type CoachGrant,
  type CoachInvitation,
  type CoachSaved,
  type CoachValues,
} from './coach-form-state';
import { CoachInvited } from './coach-invited';
import type { CoachRow } from './coach-row';
import { formatDay } from './format-day';
import { heldRow } from './held-row';
import { injectProgramArchived } from './program-archived';
import { PROGRAM_NOUNS, type PlacesProgramType } from './program-nouns';
import {
  RemoveCoachDialog,
  type RemoveCoachMode,
  type RemoveCoachOutcome,
} from './remove-coach-dialog';
import { SavedNotice, type SavedChange } from './saved-notice';

type Removed = FunctionReturnType<typeof api.programCoaches.remove>;

interface ShownInvitation {
  name: string;
  /** `null` for a coach who was just added. */
  programCoachId: string | null;
  invitation: CoachInvitation;
}

const TRY_AGAIN = 'Check your connection and try again.';

type ListedCoach = CoachRow &
  ({ isInvited: true; invite: NonNullable<CoachRow['invite']> } | { isInvited: false });

/** The invite of a listed coach can have expired, which leaves them with no access until it is revoked. */
function withInviteState(row: CoachRow, now: number): ListedCoach {
  const { invite } = row;
  return invite && invite.expiresAt > now
    ? { ...row, invite, isInvited: true }
    : { ...row, isInvited: false };
}

/** The coaches of a camp or training program, by name. Only an owner or admin sees who has access or an invite, and gets the buttons. */
@Component({
  selector: 'app-program-coaches',
  imports: [
    AdminAlert,
    AskFirst,
    CoachForm,
    CoachInvited,
    FormPanel,
    HlmCard,
    HlmSkeleton,
    NgIcon,
    OfflineLine,
    RemoveCoachDialog,
    SavedNotice,
  ],
  providers: [
    provideIcons({ lucideKeyRound, lucidePencil, lucidePlus, lucideTrash2, lucideUserRound }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section
      id="coaches"
      aria-labelledby="coaches-heading"
      hlmCard
      size="bare"
      class="overflow-hidden"
    >
      <div
        class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
      >
        <h2
          #heading
          id="coaches-heading"
          tabindex="-1"
          class="scroll-mt-4 font-semibold focus:outline-none"
        >
          Coaches
        </h2>
        @if (mayChange()) {
          <button
            #addButton
            type="button"
            data-slot="button"
            aria-haspopup="dialog"
            [class]="outlineButton"
            (click)="startAdd(addButton)"
          >
            <ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />Add a coach
          </button>
        }
      </div>
      <app-saved-notice
        #listNotice
        class="wrap-anywhere"
        [change]="notice()"
        spacing="px-4 pt-4 md:px-5"
      />
      @if (failure(); as failure) {
        <div class="px-4 pt-4 md:px-5">
          <app-admin-alert
            #failureAlert
            class="wrap-anywhere"
            kind="error"
            [title]="failure.title"
            [description]="failure.description"
          />
        </div>
      }
      @if (coaches.error()) {
        <div class="px-4 py-4 md:px-5">
          <app-admin-alert
            kind="error"
            title="The coaches could not be loaded."
            [description]="tryAgain"
          />
        </div>
      } @else if (offline()) {
        <div class="px-4 py-4 md:px-5">
          <app-offline-line text="The coaches show when you're connected." />
        </div>
      } @else if (coaches.value() === undefined) {
        <p role="status" class="sr-only">Loading the coaches.</p>
        <div aria-hidden="true" class="divide-y divide-border">
          @for (placeholder of placeholders; track placeholder) {
            <div class="flex min-h-16 items-center pointer-coarse:min-h-18 px-4 py-3.5 md:px-5">
              <div hlmSkeleton class="rounded-md h-4 w-40 max-w-full"></div>
            </div>
          }
        </div>
      } @else if (rows().length > 0) {
        <ul id="coaches-list" role="list" class="divide-y divide-border">
          @for (row of rows(); track row.programCoachId) {
            <li
              class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3.5 md:px-5"
            >
              <div class="min-w-0">
                <p data-slot="coach-name" class="font-medium wrap-anywhere">{{ row.name }}</p>
                @if (mayEdit()) {
                  <p data-slot="coach-access" class="text-sm text-muted-foreground wrap-anywhere">
                    @if (row.access; as access) {
                      Has access as {{ access.email }}
                    } @else if (row.isInvited) {
                      Invited, until {{ day(row.invite.expiresAt) }} · {{ row.invite.email }}
                    } @else {
                      No access
                    }
                  </p>
                  @if (row.invite && !row.isInvited) {
                    <p
                      data-slot="coach-invite-expired"
                      class="text-sm text-muted-foreground wrap-anywhere"
                    >
                      The invite to {{ row.invite.email }} expired {{ day(row.invite.expiresAt) }}.
                      It has to be revoked on the Staff page before you can invite them again.
                      {{ onlyAnOwnerRevokes }}
                    </p>
                  }
                }
                <app-saved-notice [change]="rowNotice(row)" spacing="mt-2" />
              </div>
              @if (mayChange()) {
                <div class="flex flex-wrap items-center gap-2">
                  @if (!hasOrAwaitsAccess(row)) {
                    <button
                      #accessButton
                      type="button"
                      data-slot="button"
                      aria-haspopup="dialog"
                      [class]="outlineButton"
                      (click)="startAccess(row, accessButton)"
                    >
                      <ng-icon
                        name="lucideKeyRound"
                        data-icon="inline-start"
                        aria-hidden="true"
                      />Give access<span class="sr-only"> to {{ row.name }}</span>
                    </button>
                  }
                  <button
                    #renameButton
                    type="button"
                    data-slot="button"
                    aria-haspopup="dialog"
                    [class]="outlineButton"
                    (click)="startRename(row, renameButton)"
                  >
                    <ng-icon
                      name="lucidePencil"
                      data-icon="inline-start"
                      aria-hidden="true"
                    />Rename<span class="sr-only"> {{ row.name }}</span>
                  </button>
                  <button
                    #removeButton
                    type="button"
                    data-slot="button"
                    aria-haspopup="dialog"
                    [class]="outlineButton"
                    [class.opacity-50]="!online() && removingId() !== row.programCoachId"
                    [attr.aria-disabled]="removingId() !== null || !online() ? 'true' : null"
                    (click)="startRemove(row, removeButton)"
                  >
                    @if (removingId() === row.programCoachId) {
                      Removing…
                    } @else {
                      <ng-icon
                        name="lucideTrash2"
                        data-icon="inline-start"
                        aria-hidden="true"
                      />Remove<span class="sr-only"> {{ row.name }}</span>
                    }
                  </button>
                </div>
              } @else if (mayEdit() && hasOrAwaitsAccess(row)) {
                <button
                  #endAccessButton
                  type="button"
                  data-slot="button"
                  aria-haspopup="dialog"
                  [class]="outlineButton"
                  (click)="startEndAccess(row, endAccessButton)"
                >
                  End access<span class="sr-only"> for {{ row.name }}</span>
                </button>
              }
            </li>
          }
        </ul>
      } @else {
        <div class="flex flex-col items-center px-6 py-10 text-center">
          <span
            class="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground"
            ><ng-icon name="lucideUserRound" class="text-xl" aria-hidden="true"
          /></span>
          <p class="mt-4 font-medium">No coaches yet</p>
          @if (mayChange()) {
            <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
              The names you add show on the {{ noun() }}’s public page.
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
                <ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />Add a coach
              </button>
            </div>
          } @else if (!archived()) {
            <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
              An admin can add them.
            </p>
          }
        </div>
      }
    </section>
    @if (mayEdit()) {
      <app-form-panel
        #addPanel
        panelId="add-coach"
        heading="Add a coach"
        [busy]="coachForm()?.saving() ?? false"
        (closed)="invitationClosed()"
      >
        <ng-template>
          @if (shownInvitation(); as shown) {
            <app-coach-invited
              [invitation]="shown.invitation"
              [noun]="noun()"
              (done)="addPanel.close()"
            />
          } @else {
            <app-coach-form
              mode="add"
              [noun]="noun()"
              headingId="add-coach-heading"
              [others]="names()"
              [save]="addCoach"
              (saved)="added($event)"
              (cancelled)="addPanel.close()"
            />
          }
        </ng-template>
      </app-form-panel>
      <app-form-panel
        #renamePanel
        panelId="rename-coach"
        heading="Rename a coach"
        [busy]="coachForm()?.saving() ?? false"
      >
        <ng-template>
          @if (renaming(); as row) {
            <app-coach-form
              mode="rename"
              [noun]="noun()"
              headingId="rename-coach-heading"
              [current]="row.name"
              [others]="otherNames()"
              [save]="renameCoach"
              (saved)="nameSaved(row)"
              (cancelled)="renamePanel.close()"
            />
          }
        </ng-template>
      </app-form-panel>
      <app-form-panel
        #accessPanel
        panelId="coach-access"
        [heading]="'Give access to ' + (givingAccess()?.name ?? '')"
        [busy]="coachForm()?.saving() ?? false"
        (closed)="invitationClosed()"
      >
        <ng-template>
          @if (shownInvitation(); as shown) {
            <app-coach-invited
              [invitation]="shown.invitation"
              [noun]="noun()"
              (done)="accessPanel.close()"
            />
          } @else if (givingAccess(); as row) {
            <app-coach-form
              mode="access"
              [noun]="noun()"
              headingId="coach-access-heading"
              [save]="giveAccess"
              (saved)="accessGiven(row, $event)"
              (cancelled)="accessPanel.close()"
            />
          }
        </ng-template>
      </app-form-panel>
      <app-remove-coach-dialog
        #removeDialog
        [coach]="askedToRemove()"
        [programId]="programId()"
        [noun]="noun()"
        (dismissed)="removalEnded($event)"
      />
      <app-ask-first />
    }
  `,
})
export class ProgramCoaches {
  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  private readonly addLanding = inject(AddCoachLanding);
  private readonly sectionLanding = inject(CoachesLanding);
  private readonly cause = injectOfflineCause();
  private readonly addCall = injectAction(api.programCoaches.add);
  private readonly accessCall = injectAction(api.programCoaches.giveAccess);
  private readonly renameCall = injectMutation(api.programCoaches.rename);
  private readonly removeCall = injectMutation(api.programCoaches.remove);
  private readonly undoCall = injectMutation(api.programCoaches.undoRemove);

  readonly programId = input.required<Id<'programs'>>();
  readonly programType = input.required<PlacesProgramType>();
  readonly role = input.required<string>();
  /** `false` while a section above still has to take its room, so the landing would scroll past. */
  readonly aboveSettled = input.required<boolean>();

  protected readonly archived = injectProgramArchived();
  protected readonly online = injectOnline();
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly placeholders = [1, 2];
  protected readonly tryAgain = TRY_AGAIN;
  protected readonly onlyAnOwnerRevokes = ONLY_AN_OWNER_REVOKES;
  protected readonly day = formatDay;
  protected readonly noun = computed(() => PROGRAM_NOUNS[this.programType()].one);
  protected readonly mayEdit = computed(() => mayInOrganization(this.role(), 'manageStaff'));
  protected readonly mayChange = computed(() => this.mayEdit() && !this.archived());

  protected readonly coaches = injectQuery(api.programCoaches.listForManagement, () => ({
    programId: this.programId(),
  }));
  protected readonly offline = injectOfflineWithoutAnswer(() => [this.coaches]);
  private readonly now = injectNowAtDeadlines(() =>
    (this.coaches.value() ?? []).flatMap(({ invite }) => (invite ? [invite.expiresAt] : [])),
  );
  protected readonly rows = computed(() => {
    const now = this.now();
    return (this.coaches.value() ?? []).map((row) => withInviteState(row, now));
  });
  protected readonly names = computed(() => this.rows().map(({ name }) => name));

  protected readonly notice = linkedSignal<string, SavedChange | null>({
    source: this.programId,
    computation: () => null,
  });
  protected readonly failure = linkedSignal<string, { title: string; description: string } | null>({
    source: this.programId,
    computation: () => null,
  });
  private readonly changedRow = signal<{ id: string; change: SavedChange } | null>(null);
  protected readonly removingId = signal<string | null>(null);

  private readonly renamingId = signal<string | null>(null);
  protected readonly renaming = heldRow(this.rows, (row) => row.programCoachId, this.renamingId);
  protected readonly otherNames = computed(() =>
    this.rows()
      .filter((row) => row.programCoachId !== this.renamingId())
      .map(({ name }) => name),
  );

  private readonly accessId = signal<string | null>(null);
  protected readonly givingAccess = heldRow(this.rows, (row) => row.programCoachId, this.accessId);

  private readonly removeId = signal<string | null>(null);
  protected readonly askedToRemove = heldRow(this.rows, (row) => row.programCoachId, this.removeId);

  /** Holds the only copy of a new invite's token, until the panel that shows it closes. */
  protected readonly shownInvitation = linkedSignal<string, ShownInvitation | null>({
    source: this.programId,
    computation: () => null,
  });

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly addButton = viewChild<ElementRef<HTMLButtonElement>>('addButton');
  private readonly addPanel = viewChild<FormPanel>('addPanel');
  private readonly renamePanel = viewChild<FormPanel>('renamePanel');
  private readonly accessPanel = viewChild<FormPanel>('accessPanel');
  private readonly askFirst = viewChild(AskFirst);
  private readonly removeDialog = viewChild(RemoveCoachDialog);
  private removeOpener: HTMLElement | null = null;
  protected readonly coachForm = viewChild(CoachForm);
  private readonly listNotice = viewChild.required<SavedNotice>('listNotice');
  private readonly notices = viewChildren(SavedNotice);
  private readonly failureAlert = viewChild<AdminAlert>('failureAlert');

  constructor() {
    effect(() => this.landOnceAnswered());
  }

  protected readonly addCoach = async ({
    name,
    email,
  }: CoachValues): Promise<CoachGrant | undefined> => {
    const programId = this.programId();
    const added = await this.addCall.run({ programId, name, ...(email !== '' && { email }) });
    return added.grant;
  };

  protected readonly renameCoach = async ({ name }: CoachValues): Promise<undefined> => {
    await this.renameCall.run({ ...this.refOf(this.renaming()!), name });
  };

  protected readonly giveAccess = ({ email }: CoachValues): Promise<CoachGrant> =>
    this.accessCall.run({ ...this.refOf(this.givingAccess()!), email });

  private refOf({ programCoachId }: CoachRow) {
    return { programId: this.programId(), programCoachId };
  }

  protected rowNotice({ programCoachId }: CoachRow): SavedChange | null {
    const changed = this.changedRow();
    return changed?.id === programCoachId ? changed.change : null;
  }

  /** Waits for a running Undo, whose failure would otherwise be told to no one. */
  private clearMessages(): boolean {
    if (this.notices().some((notice) => notice.undoing())) return false;
    this.notice.set(null);
    this.changedRow.set(null);
    this.failure.set(null);
    return true;
  }

  protected startAdd(opener: HTMLElement): void {
    if (this.clearMessages()) this.addPanel()?.open(opener);
  }

  protected startRename(row: CoachRow, opener: HTMLElement): void {
    if (!this.clearMessages()) return;
    this.renamingId.set(row.programCoachId);
    this.renamePanel()?.open(opener);
  }

  protected startAccess(row: CoachRow, opener: HTMLElement): void {
    if (!this.clearMessages()) return;
    this.accessId.set(row.programCoachId);
    this.accessPanel()?.open(opener);
  }

  protected added({ values: { name }, grant }: CoachSaved): void {
    if (grant && grant.kind !== 'linked') {
      this.shownInvitation.set({ name, programCoachId: null, invitation: grant });
      return;
    }
    this.addPanel()?.close({
      onClosed: () => this.notice.set({ saved: `${name} added.` }),
      whenOpenerGone: () => this.listNotice().focus(),
    });
  }

  protected nameSaved({ programCoachId: id }: CoachRow): void {
    this.renamePanel()?.close({
      onClosed: () => this.changedRow.set({ id, change: { saved: 'Name saved.' } }),
    });
  }

  protected accessGiven({ programCoachId: id, name }: CoachRow, { grant }: CoachSaved): void {
    if (grant && grant.kind !== 'linked') {
      this.shownInvitation.set({ name, programCoachId: id, invitation: grant });
      return;
    }
    const change = { saved: `${name} can see this ${this.noun()} now.` };
    this.accessPanel()?.close({
      onClosed: () => this.changedRow.set({ id, change }),
      // The Give access button goes once the coach has it.
      whenOpenerGone: () => this.focusNoticeOf(change),
    });
  }

  /** After Done, Close, or Escape. The opener takes focus if it is still there: a Give access button goes with the invite. */
  protected invitationClosed(): void {
    const shown = this.shownInvitation();
    if (!shown) return;
    this.shownInvitation.set(null);
    const change = { saved: `${shown.name} is invited.` };
    if (shown.programCoachId === null) this.notice.set(change);
    else this.changedRow.set({ id: shown.programCoachId, change });
    this.focusAfterRender(() => {
      if (this.document.activeElement === this.document.body) this.focusNoticeOf(change);
    });
  }

  private focusNoticeOf(change: SavedChange): void {
    this.notices()
      .find((notice) => notice.change() === change)
      ?.focus();
  }

  protected hasOrAwaitsAccess({ access, isInvited }: ListedCoach): boolean {
    return access !== undefined || isInvited;
  }

  protected startRemove(row: ListedCoach, opener: HTMLElement): void {
    if (!this.hasOrAwaitsAccess(row)) {
      this.askToRemoveName(row, opener);
      return;
    }
    const isNeeded = this.rows().length <= minimumCoaches(this.programType());
    this.askToRemove(row, opener, isNeeded ? 'endAccess' : 'remove');
  }

  protected startEndAccess(row: ListedCoach, opener: HTMLElement): void {
    this.askToRemove(row, opener, 'endArchivedAccess');
  }

  private askToRemoveName(row: ListedCoach, opener: HTMLElement): void {
    if (this.removingId() !== null) return;
    this.askFirst()?.ask({
      question: {
        icon: 'lucideTrash2',
        heading: `Remove ${row.name}?`,
        body: 'The name leaves the public page. You can undo this right after.',
        action: 'Remove coach',
      },
      opener,
      run: () => this.remove(row),
      whenOpenerGone: () => this.heading().nativeElement.focus(),
    });
  }

  private askToRemove(row: ListedCoach, opener: HTMLElement, mode: RemoveCoachMode): void {
    if (this.removingId() !== null || !this.clearMessages()) return;
    this.removeOpener = opener;
    this.removeId.set(row.programCoachId);
    this.removeDialog()?.open(mode);
  }

  protected removalEnded({ saved }: RemoveCoachOutcome): void {
    if (saved) this.notice.set({ saved });
    this.focusAfterRender(() => {
      if (saved) this.listNotice().focus();
      else if (this.removeOpener?.isConnected) this.removeOpener.focus();
      else this.addButton()?.nativeElement.focus();
    });
  }

  private async remove({ programCoachId, name }: CoachRow): Promise<void> {
    if (this.removingId() !== null || !this.clearMessages()) return;
    const programId = this.programId();
    this.removingId.set(programCoachId);
    try {
      const removed = await this.removeCall.run({ programId, programCoachId });
      this.notice.set(this.removal(programId, removed));
      // The Remove button that had focus goes with its row.
      this.focusAfterRender(() => this.listNotice().focus());
    } catch (failure) {
      this.failure.set(this.removeFailure(name, failure));
      this.focusAfterRender(() => this.failureAlert()?.focus());
    } finally {
      this.removingId.set(null);
    }
  }

  private removal(
    programId: Id<'programs'>,
    { name, position, endedAccess }: Removed,
  ): SavedChange {
    // Someone else gave the coach access after the page read the list.
    if (endedAccess) return { saved: `${name} removed.` };
    return {
      saved: `${name} removed.`,
      undo: {
        restored: `${name} restored.`,
        run: () => this.undoCall.run({ programId, name, position }),
        failureOf: (failure) => ({
          message: `${name} could not be restored. ${coachRefusalOf(failure)?.message ?? 'Try again.'}`,
        }),
      },
    };
  }

  private removeFailure(name: string, failure: unknown) {
    if (failure instanceof ConvexOfflineError) {
      return {
        title: offlineTitle(this.cause(), 'removed'),
        description: "Try again when you're connected.",
      };
    }
    return {
      title: `${name} could not be removed.`,
      description: coachRefusalOf(failure)?.message ?? TRY_AGAIN,
    };
  }

  private landOnceAnswered(): void {
    const isLoading =
      this.coaches.value() === undefined && !this.coaches.error() && !this.offline();
    if (isLoading) return;
    if (this.addLanding.pending()) {
      this.addLanding.settle();
      this.focusAfterRender(() => {
        const opener = this.addButton()?.nativeElement;
        if (opener) this.startAdd(opener);
      });
    }
    if (this.sectionLanding.pending() && this.aboveSettled()) {
      this.sectionLanding.settle();
      this.focusAfterRender(() => {
        const heading = this.heading().nativeElement;
        heading.scrollIntoView();
        heading.focus({ preventScroll: true });
      });
    }
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
