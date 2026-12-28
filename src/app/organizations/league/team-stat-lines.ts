import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucidePencil, lucideUndo2 } from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import type { StatField } from '../../../../convex/lib/sports';
import { STAT_LINE_MESSAGES } from '../../../../convex/lib/statLineInput';
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import { injectNowAtDeadlines } from '../../core/now-at-deadlines';
import { HlmSpinner } from '../../ui/spinner';
import { HlmTableImports } from '../../ui/table';
import { AdminAlert } from '../admin/admin-alert';
import { AdminOfflineAlert } from '../admin/admin-offline-alert';
import type { AlertText } from '../admin/alert-text';
import { OUTLINE_BUTTON } from '../admin/button-classes';
import { refusalOf } from './league-game-refusal';
import type { SavedStatLines, StatLineArgs, TeamStatLines } from './stat-lines-draft';
import { StatLinesForm } from './stat-lines-form';
import { STAT_LINES_TEXTS } from './stat-lines-text';

const NUMBER_CELL = 'text-center tabular-nums whitespace-nowrap';

/** One team's stat lines of a game, with what its captain or an organizer can do about them now. */
@Component({
  selector: 'app-team-stat-lines',
  imports: [AdminAlert, AdminOfflineAlert, HlmSpinner, HlmTableImports, NgIcon, StatLinesForm],
  providers: [provideIcons({ lucidePencil, lucideUndo2 })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block', role: 'group', '[attr.aria-labelledby]': "idPrefix() + '-team'" },
  template: `
    <p class="font-medium wrap-anywhere" [id]="idPrefix() + '-team'">{{ team().name }}</p>
    @if (status(); as status) {
      <app-admin-alert
        #statusAlert
        class="mt-2"
        kind="success"
        [title]="status.title"
        [description]="status.description"
      >
        @if (undoable(); as undoable) {
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded-md font-medium underline underline-offset-4 pointer-coarse:min-h-11"
            [class.opacity-50]="!online() && !undoing()"
            [attr.aria-disabled]="undoing() || !online() ? 'true' : null"
            (click)="undo(undoable)"
          >
            @if (undoing()) {
              <hlm-spinner data-icon="inline-start" />Undoing…
            } @else {
              <ng-icon name="lucideUndo2" class="text-base" aria-hidden="true" />Undo
            }
          </button>
        }
      </app-admin-alert>
    }
    @if (failure(); as failure) {
      @if (failure === 'offline') {
        <app-admin-offline-alert #failureAlert class="mt-2" [description]="texts.undo.offline" />
      } @else {
        <app-admin-alert
          #failureAlert
          class="mt-2"
          kind="error"
          [title]="texts.undo.failed"
          [description]="failure.reason"
        />
      }
    }
    @if (editing() && team().editor) {
      <app-stat-lines-form
        [team]="team()"
        [fields]="fields()"
        [idPrefix]="idPrefix()"
        [send]="send"
        (saved)="showSaved($event)"
        (cancelled)="cancel()"
      />
    } @else {
      @if (team().lines.length > 0) {
        <div hlmTableContainer [attr.aria-label]="'Stat lines of ' + team().name">
          <table hlmTable data-slot="stat-lines">
            <thead hlmTHead>
              <tr hlmTr>
                <th hlmTh scope="col" class="text-start">Player</th>
                @for (field of fields(); track field.key) {
                  <th hlmTh scope="col" class="${NUMBER_CELL}">{{ field.label }}</th>
                }
              </tr>
            </thead>
            <tbody hlmTBody>
              @for (line of team().lines; track line.rosterEntryId) {
                <tr hlmTr>
                  <th hlmTh scope="row" class="text-start">{{ line.name }}</th>
                  @for (field of fields(); track field.key) {
                    <td hlmTd class="${NUMBER_CELL}">{{ line.values[field.key] ?? 0 }}</td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="mt-1 text-sm text-muted-foreground">No stat lines yet.</p>
      }
      @if (locked()) {
        <p
          #lockedNote
          tabindex="-1"
          data-slot="stat-lines-locked"
          class="mt-2 text-sm text-muted-foreground"
        >
          {{ lockedText }}
        </p>
      } @else if (team().editor) {
        <button
          #editButton
          type="button"
          data-slot="button"
          [class]="outlineButton + ' mt-2'"
          (click)="edit()"
        >
          <ng-icon name="lucidePencil" data-icon="inline-start" aria-hidden="true" />Edit stat
          lines<span class="sr-only"> of {{ team().name }}</span>
        </button>
      }
    }
  `,
})
export class TeamStatLinesView {
  readonly gameId = input.required<Id<'leagueGames'>>();
  readonly team = input.required<TeamStatLines>();
  readonly fields = input.required<readonly StatField[]>();

  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  private readonly saveCall = injectMutation(api.statLines.save);

  protected readonly online = injectOnline();
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly texts = STAT_LINES_TEXTS;
  protected readonly lockedText = STAT_LINE_MESSAGES.statLinesLocked;

  readonly editing = signal(false);
  /** A save or an Undo that the server has not answered. */
  readonly sending = signal(false);
  protected readonly undoing = signal(false);
  protected readonly status = signal<AlertText | null>(null);
  protected readonly failure = signal<'offline' | { reason: string } | null>(null);
  /** The last save, which Undo takes back while the team's lines are still the ones it left. */
  private readonly lastSave = signal<SavedStatLines | null>(null);

  protected readonly idPrefix = computed(() => `stats-${this.gameId()}-${this.team().teamId}`);
  private readonly now = injectNowAtDeadlines(() => {
    const { editor } = this.team();
    return editor ? [editor.lockAt] : [];
  });
  protected readonly locked = computed(() => {
    const { editor } = this.team();
    return editor !== undefined && editor.lockAt <= this.now();
  });
  protected readonly undoable = computed(() => {
    const saved = this.lastSave();
    const { editor, enteredAt } = this.team();
    return saved && editor && !this.locked() && saved.enteredAt === enteredAt ? saved : null;
  });

  private readonly statusAlert = viewChild<AdminAlert>('statusAlert');
  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');
  private readonly editButton = viewChild<ElementRef<HTMLElement>>('editButton');
  private readonly lockedNote = viewChild<ElementRef<HTMLElement>>('lockedNote');

  protected readonly send = async (args: StatLineArgs): Promise<SavedStatLines> => {
    this.sending.set(true);
    try {
      return await this.saveCall.run({
        gameId: this.gameId(),
        teamId: this.team().teamId,
        ...args,
      });
    } finally {
      this.sending.set(false);
    }
  };

  protected edit(): void {
    this.status.set(null);
    this.failure.set(null);
    this.lastSave.set(null);
    this.editing.set(true);
  }

  protected cancel(): void {
    this.editing.set(false);
    this.focusAfterRender(() => (this.editButton() ?? this.lockedNote())?.nativeElement.focus());
  }

  protected showSaved(saved: SavedStatLines): void {
    this.editing.set(false);
    this.lastSave.set(saved);
    this.showStatus(this.texts.save.done);
  }

  protected async undo({ enteredAt, earlier }: SavedStatLines): Promise<void> {
    if (this.undoing()) return;
    this.failure.set(null);
    if (!this.online()) return this.fail('offline');
    this.undoing.set(true);
    try {
      await this.send({ lines: earlier, ...(enteredAt !== null && { expected: enteredAt }) });
      this.lastSave.set(null);
      this.showStatus(this.texts.undo.done);
    } catch (failure) {
      if (failure instanceof ConvexOfflineError) return this.fail('offline');
      const refusal = refusalOf(failure);
      const changed = refusal?.code === 'statLinesChanged';
      if (changed) this.status.set(null);
      this.fail({
        reason: changed
          ? this.texts.undo.changed
          : (refusal?.message ?? this.texts.checkConnection),
      });
    } finally {
      this.undoing.set(false);
    }
  }

  private fail(failure: 'offline' | { reason: string }): void {
    this.failure.set(failure);
    this.focusAfterRender(() => this.failureAlert()?.focus());
  }

  /** The pressed button has gone with the form or the status; a reply that arrives after the user went elsewhere leaves focus there. */
  private showStatus(status: AlertText): void {
    this.status.set(status);
    this.focusAfterRender(() => {
      const active = this.document.activeElement;
      if (active === null || active === this.document.body) this.statusAlert()?.focus();
    });
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
