import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
  untracked,
  type WritableSignal,
} from '@angular/core';
import { FormField, form, type FieldTree } from '@angular/forms/signals';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCheck, lucideCircleAlert, lucideUndo2 } from '@ng-icons/lucide';
import {
  ConvexOfflineError,
  injectOfflineCause,
  injectOnline,
  offlineTitle,
} from '../../core/data/convex';
import { MousePressKeepsFocus } from '../../core/forms/mouse-press-keeps-focus';
import { ShownUntilValid } from '../../core/forms/shown-errors';
import { HlmFieldImports } from '../../ui/field';
import { HlmInputImports } from '../../ui/input';
import { HlmSpinner } from '../../ui/spinner';
import { AdminAlert } from './admin-alert';
import { AdminOfflineAlert } from './admin-offline-alert';
import { OUTLINE_BUTTON } from './button-classes';
import type { SavedChange } from './saved-notice';

export interface RowSaved {
  saved: string;
  restored: string;
  undo: () => Promise<unknown>;
}

/** What the editor calls the one value it edits. */
export interface RowEditorWords {
  /** In the ids and slots, such as "places". */
  name: string;
  label: string;
  inputMode: 'numeric' | 'decimal';
  save: string;
  saving: string;
  failedTitle: string;
  restoreFailed: string;
}

/** `seen` is the text the row last held before the user typed `text`. */
export type RowSave = (text: string, seen: string) => Promise<RowSaved>;

/** Under the field when the text can put it right, and in the alert when it cannot. `seen` is what the row holds now. */
export type RowRefusal =
  { under: 'field'; message: string } | { under: 'alert'; message: string; seen?: string };

export type RowRefusalOf = (failure: unknown, action: 'save' | 'undo') => RowRefusal | null;

interface RowText {
  text: string;
  /** What the row held when the user started to type `text`. */
  seen: string;
}

type FormAlert = { kind: 'offline' } | { kind: 'failed'; description: string };

const SAVE_FAILED = 'Your change is still here. Check your connection and try again.';
const STATUS_CLASSES =
  'mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground';

/** One value of a row, with its own Save and Undo. The server checks again, so `check` only has to agree with it. */
@Component({
  selector: 'app-row-editor',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    FormField,
    HlmFieldImports,
    HlmInputImports,
    HlmSpinner,
    MousePressKeepsFocus,
    NgIcon,
  ],
  providers: [provideIcons({ lucideCheck, lucideCircleAlert, lucideUndo2 })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <form novalidate (submit)="submit($event)" (input)="typedIn()">
      @if (alert(); as alert) {
        @if (alert.kind === 'offline') {
          <app-admin-offline-alert
            #failureAlert
            description="Your change is still here. Try again when you're connected."
            class="mb-3"
          />
        } @else {
          <app-admin-alert
            #failureAlert
            kind="error"
            [title]="words().failedTitle"
            [description]="alert.description"
            class="mb-3"
          />
        }
      }
      <div
        #box
        hlmField
        class="md:flex-row md:flex-wrap md:items-center md:gap-x-3 md:*:w-auto"
        [attr.data-disabled]="closed() ? 'true' : null"
        [attr.data-matches-spartan-invalid]="error() ? 'true' : null"
        [attr.data-invalid]="error() ? 'true' : null"
      >
        <label hlmFieldLabel [for]="ids().input"
          >{{ words().label }}<span class="sr-only"> for {{ subject() }}</span></label
        >
        @if (closed(); as note) {
          <div class="w-28!">
            <input
              hlmInput
              disabled
              [id]="ids().input"
              type="text"
              [value]="value()"
              [attr.aria-describedby]="ids().description"
            />
          </div>
          <p #closedNote hlmFieldDescription tabindex="-1" [id]="ids().description">{{ note }}</p>
        } @else {
          <div class="flex items-start gap-2">
            <div class="w-28 shrink-0">
              <input
                hlmInput
                #field
                [id]="ids().input"
                type="text"
                [attr.inputmode]="words().inputMode"
                autocomplete="off"
                [formField]="fields.text"
                (blur)="shown.left()"
                [attr.aria-describedby]="
                  error() ? ids().description + ' ' + ids().error : ids().description
                "
                [attr.aria-invalid]="error() ? 'true' : null"
                [attr.data-invalid]="error() ? 'true' : null"
                [attr.data-matches-spartan-invalid]="error() ? 'true' : null"
              />
            </div>
            <button
              type="submit"
              data-slot="button"
              appMousePressKeepsFocus
              [class]="outlineButton"
              [class.opacity-50]="!online() && !saving()"
              [attr.aria-disabled]="saving() || !online() ? 'true' : null"
            >
              @if (saving()) {
                <hlm-spinner data-icon="inline-start" />Saving…
              } @else {
                {{ words().save }}<span class="sr-only"> for {{ subject() }}</span>
              }
            </button>
          </div>
          <p hlmFieldDescription [id]="ids().description">{{ description()(model().text) }}</p>
          @if (error(); as error) {
            <div hlmFieldError [id]="ids().error" class="md:w-full!">
              <ng-icon
                name="lucideCircleAlert"
                class="mt-0.5 shrink-0 text-base"
                aria-hidden="true"
              />
              <span>{{ error }}</span>
            </div>
          }
        }
      </div>
      <div role="status" [attr.data-slot]="words().name + '-status'">
        @if (outcome(); as outcome) {
          <div #statusBox tabindex="-1" [class]="statusClasses">
            <ng-icon name="lucideCheck" class="shrink-0 text-base" aria-hidden="true" />
            <span class="font-medium">{{ outcome.text }}</span>
            @if (outcome.undo) {
              <button
                type="button"
                class="inline-flex items-center gap-1 rounded-md font-medium underline underline-offset-4 pointer-coarse:min-h-11"
                [class.opacity-50]="!online() && !undoing()"
                [attr.aria-disabled]="undoing() || !online() ? 'true' : null"
                (click)="undo()"
              >
                <ng-icon name="lucideUndo2" class="text-base" aria-hidden="true" />{{
                  undoing() ? 'Undoing…' : 'Undo'
                }}
              </button>
            }
            @if (undoNote(); as note) {
              <span class="basis-full">{{ note }}</span>
            }
          </div>
        }
      </div>
      <p role="status" class="sr-only">{{ saving() ? words().saving : '' }}</p>
    </form>
  `,
})
export class RowEditor {
  private readonly injector = inject(Injector);
  private readonly cause = injectOfflineCause();
  private destroyed = false;

  readonly target = input.required<string>();
  readonly subject = input.required<string>();
  readonly words = input.required<RowEditorWords>();
  /** What the row holds, as the field's text. */
  readonly value = input.required<string>();
  readonly description = input.required<(text: string) => string>();
  /** Why the value cannot change now, in place of the field's description. */
  readonly closed = input<string | null>(null);
  readonly check = input.required<(text: string) => string | null>();
  readonly save = input.required<RowSave>();
  readonly refusalOf = input.required<RowRefusalOf>();
  readonly saved = output<SavedChange>();
  readonly undone = output();

  protected readonly online = injectOnline();
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly statusClasses = STATUS_CLASSES;
  protected readonly ids = computed(() => {
    const base = `${this.words().name}-${this.target()}`;
    return { input: base, description: `${base}-description`, error: `${base}-error` };
  });

  /** Follows what the row holds until the user types, so a live change never overwrites their text. */
  protected readonly model: WritableSignal<RowText> = linkedSignal<string, RowText>({
    source: () => this.value(),
    computation: (value, previous) =>
      previous && untracked(this.typed) ? previous.value : { text: value, seen: value },
  });
  protected readonly fields: FieldTree<RowText> = form(this.model);
  private readonly clientError = computed(() => this.check()(this.model().text));
  protected readonly shown = new ShownUntilValid(
    () => this.clientError() !== null,
    () => this.fields.text().dirty(),
  );
  private readonly serverError = linkedSignal<string, string | null>({
    source: () => this.model().text,
    computation: () => null,
  });
  protected readonly error = computed(() => {
    if (this.closed() !== null) return null;
    return this.shown.shown() ? this.clientError() : this.serverError();
  });

  private readonly typed = signal(false);
  readonly saving = signal(false);
  /** The field holds typing that no save has taken. */
  readonly unsaved = computed(
    () => this.closed() === null && this.typed() && this.model().text !== this.model().seen,
  );
  readonly undoing = signal(false);
  protected readonly alert = signal<FormAlert | null>(null);
  protected readonly undoNote = signal<string | null>(null);
  protected readonly outcome = signal<{
    text: string;
    undo: (() => Promise<unknown>) | null;
  } | null>(null);
  private restored = { status: '', value: '' };

  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  private readonly box = viewChild.required<ElementRef<HTMLElement>>('box');
  private readonly closedNote = viewChild<ElementRef<HTMLElement>>('closedNote');
  private readonly statusBox = viewChild<ElementRef<HTMLElement>>('statusBox');
  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    effect(() => {
      if (this.closed() !== null) this.moveFocusFromField();
    });
  }

  protected typedIn(): void {
    this.typed.set(true);
    this.clearStatus();
  }

  private clearStatus(): void {
    this.outcome.set(null);
    this.undoNote.set(null);
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.saving()) return;
    this.alert.set(null);
    this.clearStatus();
    this.shown.submitted();
    if (this.clientError() !== null) {
      this.focusField();
      return;
    }
    if (!this.online()) {
      this.showAlert({ kind: 'offline' });
      return;
    }
    this.saving.set(true);
    try {
      const { text, seen } = this.model();
      const saved = await this.save()(text, seen);
      this.settle(text);
      this.restored = { status: saved.restored, value: seen };
      this.outcome.set({ text: saved.saved, undo: saved.undo });
      if (!this.destroyed) this.saved.emit(this.changeOf(saved));
    } catch (failure) {
      this.failed(failure);
    } finally {
      this.saving.set(false);
    }
  }

  private changeOf({ saved, restored, undo }: RowSaved): SavedChange {
    const refusalOf = this.refusalOf();
    const { restoreFailed } = this.words();
    return {
      saved,
      undo: {
        restored,
        run: undo,
        failureOf: (failure) => {
          const refusal = refusalOf(failure, 'undo');
          return { message: refusal?.message ?? restoreFailed, final: refusal?.under === 'alert' };
        },
      },
    };
  }

  /** The live answer can come before the save's, and the user can type during either. */
  private settle(saved: string): void {
    this.model.update((model) => ({ ...model, seen: saved }));
    if (this.model().text !== saved) return;
    this.typed.set(false);
    this.fields.text().reset();
  }

  protected async undo(): Promise<void> {
    const undo = this.outcome()?.undo;
    if (!undo || this.undoing()) return;
    this.undoNote.set(null);
    if (!this.online()) {
      this.undoNote.set(this.offlineNote());
      return;
    }
    this.undoing.set(true);
    const undone = this.model().seen;
    try {
      await undo();
      // Another organizer's value can arrive before this answer, and then the row no longer holds the restored one.
      this.model.update((model) =>
        model.seen === undone ? { ...model, seen: this.restored.value } : model,
      );
      this.outcome.set({ text: this.restored.status, undo: null });
      if (!this.destroyed) this.undone.emit();
      // The Undo button that had focus is gone.
      this.focusAfterRender(() => this.statusBox()?.nativeElement.focus());
    } catch (failure) {
      this.undoFailed(failure);
    } finally {
      this.undoing.set(false);
    }
  }

  private failed(failure: unknown): void {
    if (this.destroyed) return;
    if (failure instanceof ConvexOfflineError) {
      this.showAlert({ kind: 'offline' });
      return;
    }
    const refusal = this.refusalOf()(failure, 'save');
    if (refusal?.under === 'field') {
      this.serverError.set(refusal.message);
      this.focusField();
      return;
    }
    // The alert shows what the row holds now, so a second Save replaces it knowingly.
    const seen = refusal?.seen;
    if (seen !== undefined) this.model.update((model) => ({ ...model, seen }));
    this.showAlert({ kind: 'failed', description: refusal?.message ?? SAVE_FAILED });
  }

  private undoFailed(failure: unknown): void {
    if (failure instanceof ConvexOfflineError) {
      this.undoNote.set(this.offlineNote());
      return;
    }
    const refusal = this.refusalOf()(failure, 'undo');
    this.undoNote.set(refusal?.message ?? this.words().restoreFailed);
    if (refusal?.under !== 'alert') return;
    this.outcome.update((outcome) => outcome && { ...outcome, undo: null });
    // The Undo button that had focus is gone.
    this.focusAfterRender(() => this.statusBox()?.nativeElement.focus());
  }

  /** Runs before the template removes the field and its button, which would drop focus to the page. */
  private moveFocusFromField(): void {
    if (!untracked(this.box).nativeElement.querySelector(':focus')) return;
    this.focusAfterRender(() => this.closedNote()?.nativeElement.focus({ preventScroll: true }));
  }

  private focusField(): void {
    this.focusAfterRender(() => this.field()?.nativeElement.focus());
  }

  private showAlert(alert: FormAlert): void {
    this.alert.set(alert);
    this.focusAfterRender(() => this.failureAlert()?.focus());
  }

  private offlineNote(): string {
    return `${offlineTitle(this.cause(), 'undone')} Try again when you're connected.`;
  }

  private focusAfterRender(focus: () => void): void {
    if (this.destroyed) return;
    afterNextRender(focus, { injector: this.injector });
  }
}
