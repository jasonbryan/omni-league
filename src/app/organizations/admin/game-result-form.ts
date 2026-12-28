import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import type { Sport } from '../../../../convex/lib/sports';
import { injectOnline } from '../../core/data/convex';
import { MousePressKeepsFocus } from '../../core/forms/mouse-press-keeps-focus';
import { Checkbox } from '../../ui/checkbox';
import { HlmFieldImports } from '../../ui/field';
import { HlmSpinner } from '../../ui/spinner';
import { AdminAlert } from './admin-alert';
import { AdminOfflineAlert } from './admin-offline-alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from './button-classes';
import { ChipRadioGroup, type ChipOption } from './chip-radio-group';
import type { FocusTarget, GameResultDraft } from './game-result-state';
import { SAVE_OFFLINE, forfeitNote, saveFailedText } from './game-result-text';
import { GameScoreFields } from './game-score-fields';

/** What an organizer enters or corrects a result with. The component that shows it sends the draft and puts focus where the answer needs it. */
@Component({
  selector: 'app-game-result-form',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    Checkbox,
    ChipRadioGroup,
    GameScoreFields,
    HlmFieldImports,
    HlmSpinner,
    MousePressKeepsFocus,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <form novalidate class="mt-3" [attr.aria-label]="formLabel()" (submit)="submit($event)">
      @if (draft().alert(); as kind) {
        @if (kind === 'offline') {
          <app-admin-offline-alert #formAlert [description]="saveOffline" class="mb-4" />
        } @else {
          <app-admin-alert
            #formAlert
            kind="error"
            [title]="failure().title"
            [description]="failure().description"
            class="mb-4"
          />
        }
      }
      <div hlmFieldGroup>
        @if (draft().forfeit()) {
          <app-chip-radio-group
            [name]="idPrefix() + '-forfeit-team'"
            legend="Which team forfeits?"
            [options]="teamOptions()"
            [value]="forfeitValue()"
            [description]="forfeitDescription()"
            [error]="draft().forfeitError()"
            (chosen)="chooseForfeit($event)"
          />
        } @else {
          <app-game-score-fields
            [draft]="draft()"
            [idPrefix]="idPrefix()"
            [sport]="sport()"
            [setsPerGame]="setsPerGame()"
            [teamNames]="teamNames()"
          />
        }
        <div hlmField orientation="horizontal">
          <app-checkbox
            [controlId]="idPrefix() + '-forfeit'"
            [checked]="draft().forfeit()"
            (checkedChange)="setForfeit($event)"
          />
          <div hlmFieldContent>
            <label hlmFieldLabel [for]="idPrefix() + '-forfeit'">A team forfeits</label>
          </div>
        </div>
      </div>
      <div class="mt-4 flex flex-wrap gap-2">
        <button
          type="submit"
          appMousePressKeepsFocus
          data-slot="button"
          [class]="primaryButton"
          [class.opacity-50]="!online() && !draft().submitting()"
          [attr.aria-disabled]="draft().submitting() || !online() ? 'true' : null"
        >
          @if (draft().submitting()) {
            <hlm-spinner data-icon="inline-start" />Saving…
          } @else {
            {{ correcting() ? 'Save correction' : 'Save result' }}
          }
        </button>
        <button
          type="button"
          data-slot="button"
          [class]="outlineButton"
          [attr.aria-disabled]="draft().submitting() ? 'true' : null"
          (click)="cancelled.emit()"
        >
          Cancel
        </button>
      </div>
      <p role="status" class="sr-only">{{ draft().submitting() ? 'Saving the result.' : '' }}</p>
    </form>
  `,
})
export class GameResultForm {
  readonly draft = input.required<GameResultDraft>();
  /** Starts every control's id, so two games on one page keep theirs apart. */
  readonly idPrefix = input.required<string>();
  readonly sport = input.required<Sport>();
  readonly setsPerGame = input.required<number>();
  /** In the order of the game, `a` first. */
  readonly teamNames = input.required<readonly [string, string]>();
  readonly correcting = input.required<boolean>();
  readonly submitted = output();
  readonly cancelled = output();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly formAlert = viewChild<AdminAlert | AdminOfflineAlert>('formAlert');
  private readonly forfeitChoice = viewChild(ChipRadioGroup);

  protected readonly online = injectOnline();
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly saveOffline = SAVE_OFFLINE;

  protected readonly teamOptions = computed<readonly ChipOption[]>(() =>
    this.teamNames().map((label, side) => ({ key: String(side), label })),
  );
  protected readonly forfeitValue = computed(() => {
    const side = this.draft().forfeitSide();
    return side === null ? null : String(side);
  });
  protected readonly forfeitDescription = computed(() =>
    forfeitNote(this.sport(), this.setsPerGame()),
  );
  protected readonly formLabel = computed(() => {
    const label = this.teamNames().join(' v ');
    return this.correcting() ? `Correct the result of ${label}` : `Result of ${label}`;
  });
  protected readonly failure = computed(() =>
    saveFailedText(this.correcting(), this.draft().refusal()),
  );

  focusAlert(): void {
    this.formAlert()?.focus();
  }

  focusTarget(target: FocusTarget): void {
    if (target === 'forfeit') this.forfeitChoice()?.focus();
    else
      this.host.nativeElement.querySelector<HTMLElement>(`#${this.idPrefix()}-${target}`)?.focus();
  }

  protected setForfeit(forfeit: boolean): void {
    this.draft().forfeit.set(forfeit);
  }

  protected chooseForfeit(key: string): void {
    this.draft().chooseForfeit(key === '1' ? 1 : 0);
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.submitted.emit();
  }
}
