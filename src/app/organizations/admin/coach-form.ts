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
import { MAX_COACH_NAME_LENGTH } from '../../../../convex/lib/coachInput';
import { injectOnline } from '../../core/data/convex';
import { MousePressKeepsFocus } from '../../core/forms/mouse-press-keeps-focus';
import { HlmFieldImports } from '../../ui/field';
import { HlmInputImports } from '../../ui/input';
import { HlmSpinner } from '../../ui/spinner';
import { AdminAlert } from './admin-alert';
import { AdminOfflineAlert } from './admin-offline-alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from './button-classes';
import {
  CoachFormState,
  type CoachFormMode,
  type CoachGrant,
  type CoachSaved,
  type CoachValues,
} from './coach-form-state';

const TEXTS = {
  add: { action: 'Add coach', pending: 'Adding coach…', status: 'Adding the coach.' },
  rename: { action: 'Save name', pending: 'Saving…', status: 'Saving the name.' },
  access: { action: 'Give access', pending: 'Giving access…', status: 'Giving access.' },
} as const satisfies Record<CoachFormMode, object>;

/** Adds a coach, renames one, or gives one access to the program. */
@Component({
  selector: 'app-coach-form',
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
      @if (form.alert(); as alert) {
        @if (alert.kind === 'offline') {
          <app-admin-offline-alert #failureAlert [description]="alert.description" class="mb-5" />
        } @else {
          <app-admin-alert
            #failureAlert
            kind="error"
            [title]="alert.title"
            [description]="alert.description"
            class="mb-5"
          />
        }
      }
      <div hlmFieldGroup>
        @if (mode() !== 'access') {
          <div
            hlmField
            [attr.data-matches-spartan-invalid]="form.errors.name() ? 'true' : null"
            [attr.data-invalid]="form.errors.name() ? 'true' : null"
          >
            <label hlmFieldLabel for="coach-name">Name</label>
            <input
              hlmInput
              #name
              id="coach-name"
              type="text"
              autocomplete="off"
              [formField]="form.fields.name"
              (blur)="form.left('name')"
              [attr.aria-describedby]="
                form.errors.name()
                  ? 'coach-name-description coach-name-error'
                  : 'coach-name-description'
              "
              [attr.aria-invalid]="form.errors.name() ? 'true' : null"
              [attr.data-invalid]="form.errors.name() ? 'true' : null"
              [attr.data-matches-spartan-invalid]="form.errors.name() ? 'true' : null"
            />
            <p hlmFieldDescription id="coach-name-description">
              Shows on the public page. Up to {{ maximumLength }} characters.
            </p>
            @if (form.errors.name(); as error) {
              <div hlmFieldError id="coach-name-error">
                <ng-icon
                  name="lucideCircleAlert"
                  class="mt-0.5 shrink-0 text-base"
                  aria-hidden="true"
                />
                <span class="min-w-0 wrap-anywhere">{{ error }}</span>
              </div>
            }
          </div>
        }
        @if (mode() !== 'rename') {
          <div
            hlmField
            [attr.data-matches-spartan-invalid]="form.errors.email() ? 'true' : null"
            [attr.data-invalid]="form.errors.email() ? 'true' : null"
          >
            <label hlmFieldLabel for="coach-email">Email</label>
            <input
              hlmInput
              #email
              id="coach-email"
              type="email"
              autocomplete="off"
              spellcheck="false"
              autocapitalize="none"
              [formField]="form.fields.email"
              (blur)="form.left('email')"
              [attr.aria-describedby]="
                form.errors.email()
                  ? 'coach-email-description coach-email-error'
                  : 'coach-email-description'
              "
              [attr.aria-invalid]="form.errors.email() ? 'true' : null"
              [attr.data-invalid]="form.errors.email() ? 'true' : null"
              [attr.data-matches-spartan-invalid]="form.errors.email() ? 'true' : null"
            />
            <p hlmFieldDescription id="coach-email-description">
              {{ emailHint() }}
            </p>
            @if (form.errors.email(); as error) {
              <div hlmFieldError id="coach-email-error">
                <ng-icon
                  name="lucideCircleAlert"
                  class="mt-0.5 shrink-0 text-base"
                  aria-hidden="true"
                />
                <span class="min-w-0 wrap-anywhere">{{ error }}</span>
              </div>
            }
          </div>
        }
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
          (click)="cancel()"
        >
          Cancel
        </button>
      </div>
      <p role="status" class="sr-only">
        {{ form.submitting() ? texts().status : '' }}
      </p>
    </form>
  `,
})
export class CoachForm implements OnInit {
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  readonly mode = input.required<CoachFormMode>();
  readonly noun = input.required<string>();
  readonly headingId = input.required<string>();
  /** The names of the program's other coaches. */
  readonly others = input<readonly string[]>([]);
  /** The name being changed. */
  readonly current = input('');
  readonly save = input.required<(values: CoachValues) => Promise<CoachGrant | undefined>>();

  readonly saved = output<CoachSaved>();
  readonly cancelled = output();

  protected readonly online = injectOnline();
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly maximumLength = MAX_COACH_NAME_LENGTH;
  protected readonly texts = computed(() => TEXTS[this.mode()]);
  protected readonly emailHint = computed(() => {
    const access = `They can sign in and see this ${this.noun()}’s schedule and who is registered. If they’re not on your staff yet, you get an invite link to send them.`;
    return this.mode() === 'add' ? `Optional. ${access}` : access;
  });
  protected readonly form = new CoachFormState(this.mode, this.others);
  readonly saving = this.form.submitting.asReadonly();

  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('name');
  private readonly emailInput = viewChild<ElementRef<HTMLInputElement>>('email');
  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');

  /** The name when the panel opened, so a change made elsewhere does not overwrite what is typed. */
  ngOnInit(): void {
    this.form.model.set({ name: this.current(), email: '' });
  }

  protected cancel(): void {
    if (!this.form.submitting()) this.cancelled.emit();
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.form.submitting()) return;
    const outcome = await this.form.submit(this.online(), this.save());
    if (this.destroyRef.destroyed) return;
    if (outcome.sent) {
      this.saved.emit(outcome.saved);
      return;
    }
    const { focus } = outcome;
    afterNextRender(
      () => {
        if (focus === 'alert') this.failureAlert()?.focus();
        else (focus === 'name' ? this.nameInput() : this.emailInput())?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }
}
