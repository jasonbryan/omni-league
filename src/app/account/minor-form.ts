import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  viewChild,
  type OnInit,
} from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert } from '@ng-icons/lucide';
import type { FunctionReturnType } from 'convex/server';
import { MAX_MINOR_NAME_LENGTH } from '../../../convex/lib/minorName';
import { api, injectMutation, injectOnline } from '../core/data/convex';
import { MousePressKeepsFocus } from '../core/forms/mouse-press-keeps-focus';
import { AdminAlert } from '../organizations/admin/admin-alert';
import { AdminOfflineAlert } from '../organizations/admin/admin-offline-alert';
import { MinorNameErrorText } from '../teams/minor-name-error-text';
import { MinorNameForm } from '../teams/minor-name-form';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../ui/button/button-classes';
import { HlmFieldImports } from '../ui/field';
import { HlmInputImports } from '../ui/input';
import { HlmSpinner } from '../ui/spinner';

export type SavedMinor = FunctionReturnType<typeof api.minors.listMine>[number];

const TEXTS = {
  add: {
    action: 'Add minor',
    pending: 'Adding…',
    status: 'Adding the minor.',
    failed: 'The minor could not be added.',
  },
  edit: {
    action: 'Save name',
    pending: 'Saving…',
    status: 'Saving the name.',
    failed: 'The name could not be saved.',
  },
} as const;

/** Saves a minor on the account, or changes the name of one. */
@Component({
  selector: 'app-minor-form',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    FormField,
    HlmFieldImports,
    HlmInputImports,
    HlmSpinner,
    MinorNameErrorText,
    MousePressKeepsFocus,
    NgIcon,
  ],
  providers: [provideIcons({ lucideCircleAlert })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <form
      novalidate
      [attr.aria-labelledby]="headingId()"
      class="px-4 py-4 md:px-5 md:py-5"
      (submit)="submit($event)"
    >
      @if (form.alert(); as kind) {
        @if (kind === 'offline') {
          <app-admin-offline-alert
            #failureAlert
            description="The name is still here. Try again when you're connected."
            class="mb-5"
          />
        } @else {
          <app-admin-alert
            #failureAlert
            kind="error"
            [title]="texts().failed"
            description="Check your connection and try again."
            class="mb-5"
          />
        }
      }
      <div hlmFieldGroup>
        <div
          hlmField
          [attr.data-matches-spartan-invalid]="form.error() ? 'true' : null"
          [attr.data-invalid]="form.error() ? 'true' : null"
        >
          <label hlmFieldLabel for="saved-minor-name">Minor’s name</label>
          <input
            hlmInput
            #nameInput
            id="saved-minor-name"
            type="text"
            autocomplete="off"
            [formField]="form.fields.name"
            (blur)="form.left()"
            [attr.aria-describedby]="
              form.error()
                ? 'saved-minor-name-description saved-minor-name-error'
                : 'saved-minor-name-description'
            "
            [attr.aria-invalid]="form.error() ? 'true' : null"
            [attr.data-invalid]="form.error() ? 'true' : null"
            [attr.data-matches-spartan-invalid]="form.error() ? 'true' : null"
          />
          <p hlmFieldDescription id="saved-minor-name-description">
            Up to {{ maximumLength }} characters.
          </p>
          @if (form.error(); as error) {
            <div hlmFieldError id="saved-minor-name-error">
              <ng-icon
                name="lucideCircleAlert"
                class="mt-0.5 shrink-0 text-base"
                aria-hidden="true"
              />
              <app-minor-name-error-text [error]="error" />
            </div>
          }
        </div>
      </div>
      <div class="mt-6 flex flex-wrap gap-2">
        <button
          type="submit"
          appMousePressKeepsFocus
          data-slot="button"
          [class]="primaryButton"
          [class.opacity-50]="!online() && !form.submitting()"
          [attr.aria-disabled]="form.submitting() || !online() ? 'true' : null"
        >
          @if (form.submitting()) {
            <hlm-spinner data-icon="inline-start" />{{ texts().pending }}
          } @else {
            {{ texts().action }}
          }
        </button>
        <button
          type="button"
          appMousePressKeepsFocus
          data-slot="button"
          [class]="outlineButton"
          [attr.aria-disabled]="form.submitting() ? 'true' : null"
          (click)="cancel()"
        >
          Cancel
        </button>
      </div>
      <p role="status" class="sr-only">{{ form.submitting() ? texts().status : '' }}</p>
    </form>
  `,
})
export class MinorForm implements OnInit {
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly addMinor = injectMutation(api.minors.add);
  private readonly renameMinor = injectMutation(api.minors.rename);

  readonly headingId = input.required<string>();
  /** The minor whose name changes, or `null` to add one. */
  readonly minor = input.required<SavedMinor | null>();

  readonly saved = output<SavedMinor>();
  readonly cancelled = output();

  protected readonly online = injectOnline();
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly maximumLength = MAX_MINOR_NAME_LENGTH;
  protected readonly texts = computed(() => TEXTS[this.minor() ? 'edit' : 'add']);
  protected readonly form = new MinorNameForm();
  readonly saving = this.form.submitting.asReadonly();

  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');
  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');

  ngOnInit(): void {
    this.form.model.set({ name: this.minor()?.name ?? '' });
  }

  protected cancel(): void {
    if (!this.form.submitting()) this.cancelled.emit();
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.form.submitting()) return;
    const minorId = this.minor()?.minorId;
    const outcome = await this.form.submit(this.online(), (name) =>
      minorId === undefined ? this.addMinor.run({ name }) : this.renameMinor.run({ minorId, name }),
    );
    if (this.destroyRef.destroyed) return;
    if (outcome.sent) {
      this.saved.emit(outcome.result);
      return;
    }
    afterNextRender(
      () => {
        if ('focus' in outcome) this.nameInput()?.nativeElement.focus();
        else this.failureAlert()?.focus();
      },
      { injector: this.injector },
    );
  }
}
