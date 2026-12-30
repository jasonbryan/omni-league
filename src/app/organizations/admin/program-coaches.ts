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
import { lucidePencil, lucidePlus, lucideTrash2, lucideUserRound } from '@ng-icons/lucide';
import { ConvexError } from 'convex/values';
import type { FunctionReturnType } from 'convex/server';
import type { Id } from '../../../../convex/_generated/dataModel';
import { mayInOrganization } from '../../../../convex/lib/permissions';
import {
  ConvexOfflineError,
  api,
  injectMutation,
  injectOfflineCause,
  injectOnline,
  injectQuery,
  offlineTitle,
} from '../../core/data/convex';
import { FormPanel } from '../../core/forms/form-panel';
import { OfflineLine } from '../../offline/offline-line';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { AddCoachLanding } from './add-coach-landing';
import { AdminAlert } from './admin-alert';
import { OUTLINE_BUTTON } from './button-classes';
import { CoachForm } from './coach-form';
import { heldRow } from './held-row';
import { PROGRAM_NOUNS, type PlacesProgramType } from './program-nouns';
import { SavedNotice, type SavedChange } from './saved-notice';

type CoachRow = FunctionReturnType<typeof api.programCoaches.listForManagement>[number];

const TRY_AGAIN = 'Check your connection and try again.';

function refusalMessageOf(failure: unknown): string | null {
  if (!(failure instanceof ConvexError)) return null;
  const { message } = failure.data as { message?: unknown };
  return typeof message === 'string' ? message : null;
}

/** The coaches of a camp or training program, by name. Only an owner or admin gets the buttons. */
@Component({
  selector: 'app-program-coaches',
  imports: [
    AdminAlert,
    CoachForm,
    FormPanel,
    HlmCard,
    HlmSkeleton,
    NgIcon,
    OfflineLine,
    SavedNotice,
  ],
  providers: [provideIcons({ lucidePencil, lucidePlus, lucideTrash2, lucideUserRound })],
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
        <h2 id="coaches-heading" class="font-semibold">Coaches</h2>
        @if (mayEdit()) {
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
                <app-saved-notice
                  [change]="renamedId() === row.programCoachId ? renamed : null"
                  spacing="mt-2"
                />
              </div>
              @if (mayEdit()) {
                <div class="flex flex-wrap items-center gap-2">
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
                    type="button"
                    data-slot="button"
                    [class]="outlineButton"
                    [class.opacity-50]="!online() && removingId() !== row.programCoachId"
                    [attr.aria-disabled]="removingId() !== null || !online() ? 'true' : null"
                    (click)="remove(row)"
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
          @if (mayEdit()) {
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
          } @else {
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
      >
        <ng-template>
          <app-coach-form
            headingId="add-coach-heading"
            [others]="names()"
            [save]="addCoach"
            (saved)="added($event)"
            (cancelled)="addPanel.close()"
          />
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
    }
  `,
})
export class ProgramCoaches {
  private readonly injector = inject(Injector);
  private readonly landing = inject(AddCoachLanding);
  private readonly cause = injectOfflineCause();
  private readonly addCall = injectMutation(api.programCoaches.add);
  private readonly renameCall = injectMutation(api.programCoaches.rename);
  private readonly removeCall = injectMutation(api.programCoaches.remove);
  private readonly undoCall = injectMutation(api.programCoaches.undoRemove);

  readonly programId = input.required<Id<'programs'>>();
  readonly programType = input.required<PlacesProgramType>();
  readonly role = input.required<string>();

  protected readonly online = injectOnline();
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly placeholders = [1, 2];
  protected readonly tryAgain = TRY_AGAIN;
  protected readonly renamed: SavedChange = { saved: 'Name saved.' };
  protected readonly noun = computed(() => PROGRAM_NOUNS[this.programType()].one);
  protected readonly mayEdit = computed(() => mayInOrganization(this.role(), 'manageStaff'));

  protected readonly coaches = injectQuery(api.programCoaches.listForManagement, () => ({
    programId: this.programId(),
  }));
  protected readonly offline = injectOfflineWithoutAnswer(() => [this.coaches]);
  protected readonly rows = computed<readonly CoachRow[]>(() => this.coaches.value() ?? []);
  protected readonly names = computed(() => this.rows().map(({ name }) => name));

  protected readonly notice = linkedSignal<string, SavedChange | null>({
    source: this.programId,
    computation: () => null,
  });
  protected readonly failure = linkedSignal<string, { title: string; description: string } | null>({
    source: this.programId,
    computation: () => null,
  });
  protected readonly renamedId = signal<string | null>(null);
  protected readonly removingId = signal<string | null>(null);

  private readonly renamingId = signal<string | null>(null);
  protected readonly renaming = heldRow(this.rows, (row) => row.programCoachId, this.renamingId);
  protected readonly otherNames = computed(() =>
    this.rows()
      .filter((row) => row.programCoachId !== this.renamingId())
      .map(({ name }) => name),
  );

  private readonly addButton = viewChild<ElementRef<HTMLButtonElement>>('addButton');
  private readonly addPanel = viewChild<FormPanel>('addPanel');
  private readonly renamePanel = viewChild<FormPanel>('renamePanel');
  protected readonly coachForm = viewChild(CoachForm);
  private readonly listNotice = viewChild.required<SavedNotice>('listNotice');
  private readonly notices = viewChildren(SavedNotice);
  private readonly failureAlert = viewChild<AdminAlert>('failureAlert');

  constructor() {
    effect(() => this.landOnceAnswered());
  }

  protected readonly addCoach = (name: string) =>
    this.addCall.run({ programId: this.programId(), name });

  protected readonly renameCoach = (name: string) =>
    this.renameCall.run({ programCoachId: this.renaming()!.programCoachId, name });

  /** Waits for a running Undo, whose failure would otherwise be told to no one. */
  private clearMessages(): boolean {
    if (this.notices().some((notice) => notice.undoing())) return false;
    this.notice.set(null);
    this.renamedId.set(null);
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

  protected added(name: string): void {
    this.addPanel()?.close({
      onClosed: () => this.notice.set({ saved: `${name} added.` }),
      whenOpenerGone: () => this.listNotice().focus(),
    });
  }

  protected nameSaved({ programCoachId }: CoachRow): void {
    this.renamePanel()?.close({ onClosed: () => this.renamedId.set(programCoachId) });
  }

  protected async remove({ programCoachId, name }: CoachRow): Promise<void> {
    if (this.removingId() !== null || !this.clearMessages()) return;
    const programId = this.programId();
    this.removingId.set(programCoachId);
    try {
      const removed = await this.removeCall.run({ programCoachId });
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
    removed: { name: string; position: number },
  ): SavedChange {
    const { name } = removed;
    return {
      saved: `${name} removed.`,
      undo: {
        restored: `${name} restored.`,
        run: () => this.undoCall.run({ programId, ...removed }),
        failureOf: (failure) => ({
          message: `${name} could not be restored. ${refusalMessageOf(failure) ?? 'Try again.'}`,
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
      description: refusalMessageOf(failure) ?? TRY_AGAIN,
    };
  }

  private landOnceAnswered(): void {
    if (!this.landing.pending()) return;
    const isLoading =
      this.coaches.value() === undefined && !this.coaches.error() && !this.offline();
    if (isLoading) return;
    this.landing.settle();
    this.focusAfterRender(() => {
      const opener = this.addButton()?.nativeElement;
      if (opener) this.startAdd(opener);
    });
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
