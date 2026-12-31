import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArchive } from '@ng-icons/lucide';
import { ConvexError } from 'convex/values';
import type { Id } from '../../../../convex/_generated/dataModel';
import type { ProgramFinishDays } from '../../../../convex/lib/autoArchive';
import type { LeagueStatus } from '../../../../convex/lib/leagueStatus';
import { mayInOrganization } from '../../../../convex/lib/permissions';
import type { ProgramType } from '../../../../convex/lib/programs';
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import type { ArchivedNotice } from './archived-notice';
import { OUTLINE_BUTTON } from './button-classes';
import { ConfirmDialog, type ConfirmAlertView } from './confirm-dialog';
import { PROGRAM_NOUNS } from './program-nouns';

const TRY_AGAIN = 'Check your connection and try again.';

export interface ArchivableProgram {
  programId: Id<'programs'>;
  name: string;
  status: LeagueStatus;
  role: string;
  autoArchive?: ProgramFinishDays;
  archivedAutomatically?: true;
}

/** The Archive button of a program's page and its dialog. Only an owner or admin gets them. */
@Component({
  selector: 'app-archive-program',
  imports: [ConfirmDialog, NgIcon],
  providers: [provideIcons({ lucideArchive })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    @if (mayArchive()) {
      @if (program().status !== 'archived') {
        <button
          #archiveButton
          type="button"
          data-slot="button"
          aria-haspopup="dialog"
          [class]="outlineButton"
          (click)="open()"
        >
          <ng-icon name="lucideArchive" data-icon="inline-start" aria-hidden="true" />Archive
        </button>
      }
      <app-confirm-dialog
        icon="lucideArchive"
        cancelId="archive-cancel"
        [confirmLabel]="'Archive ' + noun()"
        pendingLabel="Archiving…"
        [heading]="'Archive ' + program().name + '?'"
        [pending]="archiving()"
        [alert]="alert()"
        (confirmed)="archive()"
        (closed)="onClosed()"
      >
        <p>{{ effect() }}</p>
        <p class="mt-2">Nothing is deleted, and you can restore it at any time.</p>
      </app-confirm-dialog>
    }
  `,
})
export class ArchiveProgram {
  readonly programType = input.required<ProgramType>();
  readonly program = input.required<ArchivableProgram>();
  /** Takes focus once the program is archived, because the button that had it is gone. */
  readonly notice = input.required<ArchivedNotice>();

  /** So the page drops what it says about an earlier change. */
  readonly opened = output();

  private readonly injector = inject(Injector);
  private readonly archiveCall = injectMutation(api.programs.archive);
  private readonly online = injectOnline();

  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly archiving = signal(false);
  protected readonly alert = signal<ConfirmAlertView | null>(null);
  protected readonly noun = computed(() => PROGRAM_NOUNS[this.programType()].one);
  protected readonly mayArchive = computed(() =>
    mayInOrganization(this.program().role, 'manageOrganization'),
  );
  protected readonly effect = computed(() =>
    this.program().status === 'draft'
      ? 'It leaves your list of current programs, and nobody can change it until you restore it.'
      : 'It leaves your public page and your list of current programs. Nobody can register for it or change it until you restore it.',
  );

  private readonly archiveButton = viewChild<ElementRef<HTMLButtonElement>>('archiveButton');
  private readonly dialog = viewChild(ConfirmDialog);
  private archived = false;

  readonly isOpen = computed(() => this.dialog()?.isOpen() ?? false);

  protected open(): void {
    this.alert.set(null);
    this.archived = false;
    this.notice().clear();
    this.opened.emit();
    this.dialog()?.open();
  }

  protected async archive(): Promise<void> {
    if (this.archiving()) return;
    this.alert.set(null);
    if (!this.online()) return this.fail(this.offlineView());
    this.archiving.set(true);
    try {
      await this.archiveCall.run({ programId: this.program().programId });
    } catch (failure) {
      this.archiving.set(false);
      return this.fail(this.failureView(failure));
    }
    this.archiving.set(false);
    this.archived = true;
    this.dialog()?.close();
  }

  protected onClosed(): void {
    if (this.archived) return this.notice().focusOnceArchived();
    afterNextRender(() => this.archiveButton()?.nativeElement.focus(), {
      injector: this.injector,
    });
  }

  private fail(view: ConfirmAlertView): void {
    this.alert.set(view);
    this.dialog()?.focusAlert();
  }

  private offlineView(): ConfirmAlertView {
    return {
      kind: 'offline',
      description: `The ${this.noun()} is not archived. Try again when you're connected.`,
    };
  }

  private failureView(failure: unknown): ConfirmAlertView {
    if (failure instanceof ConvexOfflineError) return this.offlineView();
    const refusal = failure instanceof ConvexError ? (failure.data as { message?: unknown }) : null;
    return {
      kind: 'failed',
      title: `The ${this.noun()} can’t be archived${refusal ? ' yet' : ''}.`,
      description: typeof refusal?.message === 'string' ? refusal.message : TRY_AGAIN,
    };
  }
}
