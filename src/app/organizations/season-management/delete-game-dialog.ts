import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { provideIcons } from '@ng-icons/core';
import { lucideTrash2 } from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import { ConfirmDialog, confirmAlertView, type ConfirmAlertView } from '../admin/confirm-dialog';
import { refusalMessageOf } from '../league/league-game-refusal';
import { deleteQuestion, type NamedGame, type QuestionText } from './season-schedule-text';

export const DELETE_GAME_TEXTS = {
  offline: { description: "The game is still on the schedule. Try again when you're connected." },
  failed: {
    title: 'The game could not be deleted.',
    description: 'Check your connection and try again.',
  },
  gone: {
    title: 'The game could not be deleted.',
    description: 'It is no longer on the schedule.',
  },
} as const;

export function deleteFailureView(failure: unknown, stillListed: boolean): ConfirmAlertView {
  if (failure instanceof ConvexOfflineError) {
    return confirmAlertView('offline', DELETE_GAME_TEXTS);
  }
  const { gone, failed } = DELETE_GAME_TEXTS;
  const refusal = refusalMessageOf(failure);
  if (refusal !== null) return { kind: 'failed', title: failed.title, description: refusal };
  return confirmAlertView('failed', { ...DELETE_GAME_TEXTS, failed: stillListed ? failed : gone });
}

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
      [withoutConfirm]="finished()"
      (confirmed)="remove()"
      (closed)="onClosed()"
    >
      <p>{{ question().body }}</p>
    </app-confirm-dialog>
  `,
})
export class DeleteGameDialog {
  readonly games = input.required<readonly { gameId: Id<'leagueGames'> }[]>();
  readonly dismissed = output<DeleteGameOutcome>();

  private readonly removeCall = injectMutation(api.leagueGames.remove);
  private readonly online = injectOnline();

  protected readonly question = signal<QuestionText>({ heading: '', body: '' });
  protected readonly deleting = signal(false);
  protected readonly alert = signal<ConfirmAlertView | null>(null);
  /** Asking again would change nothing: the game has gone, or the server says why it stays. */
  protected readonly finished = signal(false);
  private gameId: Id<'leagueGames'> | null = null;
  private deleted = false;

  private readonly dialog = viewChild.required(ConfirmDialog);

  readonly isOpen = computed(() => this.dialog().isOpen());

  open(game: NamedGame & { gameId: Id<'leagueGames'> }): void {
    this.question.set(deleteQuestion(game));
    this.gameId = game.gameId;
    this.deleted = false;
    this.alert.set(null);
    this.finished.set(false);
    this.dialog().open();
  }

  protected async remove(): Promise<void> {
    if (this.deleting() || this.gameId === null) return;
    this.alert.set(null);
    if (!this.online()) return this.fail(confirmAlertView('offline', DELETE_GAME_TEXTS));
    this.deleting.set(true);
    try {
      await this.removeCall.run({ gameId: this.gameId, shownStatus: 'published' });
    } catch (failure) {
      this.deleting.set(false);
      const stillListed = this.games().some(({ gameId }) => gameId === this.gameId);
      const refused = refusalMessageOf(failure) !== null;
      this.finished.set(refused || (!stillListed && !(failure instanceof ConvexOfflineError)));
      return this.fail(deleteFailureView(failure, stillListed));
    }
    this.deleting.set(false);
    this.deleted = true;
    this.dialog().close();
  }

  protected onClosed(): void {
    if (this.gameId === null) return;
    this.dismissed.emit({ gameId: this.gameId, deleted: this.deleted });
  }

  private fail(view: ConfirmAlertView): void {
    this.alert.set(view);
    this.dialog().focusAlert();
  }
}
