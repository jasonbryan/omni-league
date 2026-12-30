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
import { lucideCheck, lucideUndo2 } from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import { SETS_PER_GAME_MESSAGES, type SetsPerGame } from '../../../../convex/lib/sports';
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import { HlmFieldImports } from '../../ui/field';
import { HlmSpinner } from '../../ui/spinner';
import { AdminAlert } from '../admin/admin-alert';
import { AdminOfflineAlert } from '../admin/admin-offline-alert';
import { ChipRadioGroup } from '../admin/chip-radio-group';
import { FOOTER_STATUS } from '../admin/footer-status';
import { injectProgramArchived } from '../admin/program-archived';
import { KeepFocusInSection } from '../admin/section-focus';
import { SETS_OPTIONS, storedSetsText } from '../admin/sets-per-game-options';
import { refusalOf } from '../league/league-game-refusal';

type Status = { kind: 'saved'; saved: SetsPerGame; previous: SetsPerGame } | { kind: 'restored' };

type Failure = { kind: 'offline' } | { kind: 'failed'; message: string };

interface Change {
  setsPerGame: SetsPerGame;
  expected: SetsPerGame;
  undo: boolean;
}

const OFFLINE_TEXT = 'Sets per game is unchanged. Try again when you’re connected.';
const FAILED_TEXT = 'Sets per game could not be changed. Try again.';

/** A beach volleyball season's sets per game: chosen until the first score, then shown with the reason. */
@Component({
  selector: 'app-season-sets-per-game',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    ChipRadioGroup,
    HlmFieldImports,
    HlmSpinner,
    KeepFocusInSection,
    NgIcon,
  ],
  providers: [provideIcons({ lucideCheck, lucideUndo2 })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block border-b border-border px-4 py-3 md:px-5' },
  template: `
    @if (locked() || archived()) {
      <div data-slot="sets-per-game">
        <span class="text-sm font-medium">Sets per game</span>
        <p class="mt-1.5 text-sm">{{ storedText() }}</p>
        @if (!archived()) {
          <p hlmFieldDescription class="mt-1.5">{{ lockedText }}</p>
        }
      </div>
    } @else {
      <app-chip-radio-group
        appKeepFocusInSection
        name="sets-per-game"
        legend="Sets per game"
        [options]="options"
        [value]="shown()"
        description="Each game is one set, or the best of three."
        [pending]="sending() !== null"
        (chosen)="choose($event)"
      />
    }
    <div role="status" data-slot="sets-status">
      @if (saving()) {
        <div [class]="statusClass"><hlm-spinner />Saving…</div>
      } @else if (archived() ? null : status(); as status) {
        <div #statusBox tabindex="-1" [class]="statusClass">
          <ng-icon name="lucideCheck" class="shrink-0 text-base" aria-hidden="true" />
          @if (status.kind === 'saved') {
            <span class="font-medium">Sets per game saved.</span>
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-md font-medium underline underline-offset-4 pointer-coarse:min-h-11"
              [class.opacity-50]="!online() && sending() === null"
              [attr.aria-disabled]="sending() !== null || !online() ? 'true' : null"
              (click)="undo(status)"
            >
              <ng-icon name="lucideUndo2" class="text-base" aria-hidden="true" />{{
                sending() ? 'Undoing…' : 'Undo'
              }}
            </button>
          } @else {
            <span class="font-medium">Sets per game restored.</span>
          }
        </div>
      }
    </div>
    @if (failure(); as failure) {
      <div class="mt-3">
        @if (failure.kind === 'offline') {
          <app-admin-offline-alert #failureAlert [description]="offlineText" />
        } @else {
          <app-admin-alert #failureAlert kind="error" [title]="failure.message" />
        }
      </div>
    }
  `,
})
export class SeasonSetsPerGame {
  readonly seasonId = input.required<Id<'seasons'>>();
  readonly setsPerGame = input.required<SetsPerGame>();
  readonly locked = input.required<boolean>();

  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  private readonly saveCall = injectMutation(api.seasons.setSetsPerGame);

  protected readonly archived = injectProgramArchived();
  protected readonly online = injectOnline();
  protected readonly options = SETS_OPTIONS;
  protected readonly offlineText = OFFLINE_TEXT;
  protected readonly lockedText = SETS_PER_GAME_MESSAGES.setsPerGameLocked;
  protected readonly statusClass = `${FOOTER_STATUS} mt-3 flex flex-wrap items-center gap-x-3 gap-y-1`;

  protected readonly sending = signal<Change | null>(null);
  protected readonly status = signal<Status | null>(null);
  protected readonly failure = signal<Failure | null>(null);

  protected readonly saving = computed(() => this.sending()?.undo === false);
  protected readonly shown = computed(() =>
    String(this.sending()?.setsPerGame ?? this.setsPerGame()),
  );
  protected readonly storedText = computed(() => storedSetsText(this.setsPerGame()));

  private readonly chips = viewChild(ChipRadioGroup);
  private readonly statusBox = viewChild<ElementRef<HTMLElement>>('statusBox');
  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');

  protected choose(key: string): void {
    const setsPerGame = key === '3' ? 3 : 1;
    const expected = this.setsPerGame();
    if (this.sending() || setsPerGame === expected) return;
    this.status.set(null);
    void this.send({ setsPerGame, expected, undo: false });
  }

  protected undo({ saved, previous }: { saved: SetsPerGame; previous: SetsPerGame }): void {
    if (this.sending()) return;
    void this.send({ setsPerGame: previous, expected: saved, undo: true });
  }

  private async send(change: Change): Promise<void> {
    this.failure.set(null);
    if (!this.online()) return this.fail({ kind: 'offline' });
    this.sending.set(change);
    const { setsPerGame, expected, undo } = change;
    try {
      const { previous } = await this.saveCall.run({
        seasonId: this.seasonId(),
        setsPerGame,
        expected,
      });
      if (!undo) return this.status.set({ kind: 'saved', saved: setsPerGame, previous });
      this.status.set({ kind: 'restored' });
      this.focusAfterRender(() => this.focusStatusUnlessMoved());
    } catch (failure) {
      if (failure instanceof ConvexOfflineError) return this.fail({ kind: 'offline' });
      const refusal = refusalOf(failure);
      // A refusal says the season is not as the status left it.
      if (refusal) this.status.set(null);
      this.fail({ kind: 'failed', message: refusal?.message ?? FAILED_TEXT });
    } finally {
      this.sending.set(null);
    }
  }

  private fail(failure: Failure): void {
    this.chips()?.revert(String(this.setsPerGame()));
    this.failure.set(failure);
    this.focusAfterRender(() => this.failureAlert()?.focus());
  }

  /** The Undo button is gone, so a reply that arrives after the user went elsewhere leaves focus there. */
  private focusStatusUnlessMoved(): void {
    const active = this.document.activeElement;
    if (active === null || active === this.document.body) this.statusBox()?.nativeElement.focus();
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
