import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  afterNextRender,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { provideIcons } from '@ng-icons/core';
import { lucideBan, lucideEraser, lucideTrash2 } from '@ng-icons/lucide';
import { injectOnline } from '../../core/data/convex';
import { ConfirmDialog } from './confirm-dialog';

export interface RemovalQuestion {
  icon: 'lucideBan' | 'lucideEraser' | 'lucideTrash2';
  heading: string;
  body: string;
  /** The button that goes ahead. */
  action: string;
  /** The button that changes nothing, where "Cancel" could be read as the action. */
  keep?: string;
}

export interface Removal {
  question: RemovalQuestion;
  /** Passed in, because Safari does not focus a button that is pressed. */
  opener: HTMLElement;
  /** Shows its own progress, result, and failure on the page. */
  run: () => unknown;
  /** Moves focus when the question is dismissed after the opener has gone. */
  whenOpenerGone?: () => void;
}

const NOTHING_ASKED: RemovalQuestion = {
  icon: 'lucideTrash2',
  heading: '',
  body: '',
  action: '',
};

/** Asks before a delete or removal, so one stray press never does it. The dialog closes before the change runs. */
@Component({
  selector: 'app-ask-first',
  imports: [ConfirmDialog],
  providers: [provideIcons({ lucideBan, lucideEraser, lucideTrash2 })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    <app-confirm-dialog
      cancelId="ask-first-cancel"
      variant="destructive"
      pendingLabel=""
      [buttonIcon]="false"
      [icon]="question().icon"
      [heading]="question().heading"
      [confirmLabel]="question().action"
      [cancelLabel]="question().keep ?? 'Cancel'"
      (confirmed)="confirm()"
      (closed)="onClosed()"
    >
      <p class="wrap-anywhere">{{ question().body }}</p>
    </app-confirm-dialog>
  `,
})
export class AskFirst {
  private readonly injector = inject(Injector);
  private readonly online = injectOnline();

  protected readonly question = signal(NOTHING_ASKED);
  private readonly dialog = viewChild.required(ConfirmDialog);
  private asked: Removal | null = null;
  private isConfirmed = false;

  isOpen(): boolean {
    return this.dialog().isOpen();
  }

  ask(removal: Removal): void {
    // Offline the change is refused before it is sent, and says so where the page shows it.
    if (!this.online()) {
      removal.run();
      return;
    }
    this.asked = removal;
    this.isConfirmed = false;
    this.question.set(removal.question);
    this.dialog().open();
  }

  /** For when there is nothing left to ask about. */
  dismiss(): void {
    if (this.isOpen()) this.dialog().close();
  }

  protected confirm(): void {
    // The button stays on the screen while the dialog fades out.
    if (!this.isOpen()) return;
    this.isConfirmed = true;
    this.dialog().close();
  }

  protected onClosed(): void {
    const { asked, isConfirmed } = this;
    this.asked = null;
    if (!asked) return;
    afterNextRender(
      () => {
        if (asked.opener.isConnected) asked.opener.focus();
        else if (!isConfirmed) asked.whenOpenerGone?.();
        if (isConfirmed) asked.run();
      },
      { injector: this.injector },
    );
  }
}
