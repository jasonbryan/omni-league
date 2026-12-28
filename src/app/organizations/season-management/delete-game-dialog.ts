import {
  ChangeDetectionStrategy,
  Component,
  computed,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { provideIcons } from '@ng-icons/core';
import { lucideTrash2 } from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import { ConfirmDialog, confirmAlertView, type ConfirmAlertView } from '../admin/confirm-dialog';
import { deleteQuestion, type QuestionText } from './season-schedule-text';

export const DELETE_GAME_TEXTS = {
  offline: { description: "The game is still on the schedule. Try again when you're connected." },
  failed: {
    title: 'The game could not be deleted.',
    description: 'Check your connection and try again.',
  },
} as const;

export interface DeleteGameOutcome {
  gameId: Id<'leagueGames'>;
  deleted: boolean;
}

@Component({
  selector: 'app-delete-game-dialog',
  imports: [ConfirmDialog],
  providers: [provideIcons({ lucideTrash2 })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-confirm-dialog
      icon="lucideTrash2"
      cancelId="delete-game-cancel"
      variant="destructive"
      confirmLabel="Delete game"
      pendingLabel="Deleting…"
      [heading]="question().heading"
      [pending]="deleting()"
      [alert]="alert()"
      (confirmed)="remove()"
      (closed)="onClosed()"
    >
      <p>{{ question().body }}</p>
    </app-confirm-dialog>
  `,
})
export class DeleteGameDialog {
  readonly dismissed = output<DeleteGameOutcome>();

  private readonly removeCall = injectMutation(api.leagueGames.remove);
  private readonly online = injectOnline();

  protected readonly question = signal<QuestionText>({ heading: '', body: '' });
  protected readonly deleting = signal(false);
  protected readonly alert = signal<ConfirmAlertView | null>(null);
  private gameId: Id<'leagueGames'> | null = null;
  private deleted = false;

  private readonly dialog = viewChild.required(ConfirmDialog);

  readonly isOpen = computed(() => this.dialog().isOpen());

  open(game: { gameId: Id<'leagueGames'>; date: string }): void {
    this.question.set(deleteQuestion(game));
    this.gameId = game.gameId;
    this.deleted = false;
    this.alert.set(null);
    this.dialog().open();
  }

  protected async remove(): Promise<void> {
    if (this.deleting() || this.gameId === null) return;
    this.alert.set(null);
    if (!this.online()) return this.fail('offline');
    this.deleting.set(true);
    try {
      await this.removeCall.run({ gameId: this.gameId });
    } catch (failure) {
      this.deleting.set(false);
      return this.fail(failure instanceof ConvexOfflineError ? 'offline' : 'failed');
    }
    this.deleting.set(false);
    this.deleted = true;
    this.dialog().close();
  }

  protected onClosed(): void {
    if (this.gameId === null) return;
    this.dismissed.emit({ gameId: this.gameId, deleted: this.deleted });
  }

  private fail(kind: 'offline' | 'failed'): void {
    this.alert.set(confirmAlertView(kind, DELETE_GAME_TEXTS));
    this.dialog().focusAlert();
  }
}
