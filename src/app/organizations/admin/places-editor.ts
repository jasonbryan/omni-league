import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  viewChild,
} from '@angular/core';
import { ConvexError } from 'convex/values';
import { limitFromText } from '../../../../convex/lib/seasonInput';
import {
  RowEditor,
  type RowEditorWords,
  type RowRefusalOf,
  type RowSave,
  type RowSaved,
} from './row-editor';
import type { SavedChange } from './saved-notice';

export type PlacesRule = (
  places: number | undefined,
  registered: number,
) => { message: string } | null;

export type PlacesSave = (target: string, places: number) => Promise<RowSaved>;

const WORDS: RowEditorWords = {
  name: 'places',
  label: 'Places',
  inputMode: 'numeric',
  save: 'Save places',
  saving: 'Saving the places.',
  failedTitle: 'The places could not be saved.',
  restoreFailed: 'Places could not be restored. Try again.',
};

const placesRefusalOf: RowRefusalOf = (failure) => {
  if (!(failure instanceof ConvexError)) return null;
  const data: unknown = failure.data;
  if (typeof data !== 'object' || data === null) return null;
  const { field, message } = data as Record<string, unknown>;
  return field === 'places' && typeof message === 'string' ? { under: 'field', message } : null;
};

@Component({
  selector: 'app-places-editor',
  imports: [RowEditor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <app-row-editor
      [words]="words"
      [target]="target()"
      [subject]="subject()"
      [value]="value()"
      [description]="description"
      [check]="check"
      [save]="saveText"
      [refusalOf]="refusalOf"
      (saved)="saved.emit($event)"
      (undone)="undone.emit()"
    />
  `,
})
export class PlacesEditor {
  readonly target = input.required<string>();
  readonly subject = input.required<string>();
  readonly places = input.required<number>();
  readonly registered = input.required<number>();
  readonly maximum = input.required<number>();
  readonly rule = input.required<PlacesRule>();
  readonly save = input.required<PlacesSave>();

  readonly saved = output<SavedChange>();
  readonly undone = output();

  private readonly editor = viewChild(RowEditor);
  readonly saving = computed(() => this.editor()?.saving() ?? false);
  readonly undoing = computed(() => this.editor()?.undoing() ?? false);
  readonly unsaved = computed(() => this.editor()?.unsaved() ?? false);

  protected readonly words = WORDS;
  protected readonly refusalOf = placesRefusalOf;
  protected readonly value = computed(() => String(this.places()));
  protected readonly description = () =>
    `From ${Math.max(1, this.registered())} to ${this.maximum()}.`;
  protected readonly check = (text: string) =>
    this.rule()(limitFromText(text), this.registered())?.message ?? null;
  protected readonly saveText: RowSave = (text) => this.save()(this.target(), limitFromText(text)!);
}
