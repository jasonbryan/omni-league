import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
  input,
  output,
  viewChild,
  type OnInit,
} from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert } from '@ng-icons/lucide';
import {
  MAX_COACH_NAME_LENGTH,
  checkCoachName,
  checkNewCoach,
} from '../../../../convex/lib/coachInput';
import { injectOnline } from '../../core/data/convex';
import { MousePressKeepsFocus } from '../../core/forms/mouse-press-keeps-focus';
import { HlmFieldImports } from '../../ui/field';
import { HlmInputImports } from '../../ui/input';
import { HlmSpinner } from '../../ui/spinner';
import { AdminAlert } from './admin-alert';
import { AdminOfflineAlert } from './admin-offline-alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from './button-classes';
import { COACH_FORM_ALERTS, CoachFormState } from './coach-form-state';

/** Adds a coach, or renames the one whose name it starts from. */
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
      @if (form.alert(); as kind) {
        @if (kind === 'offline') {
          <app-admin-offline-alert
            #failureAlert
            [description]="alerts.offline.description"
            class="mb-5"
          />
        } @else {
          <app-admin-alert
            #failureAlert
            kind="error"
            [title]="alerts[kind].title"
            [description]="alerts[kind].description"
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
          <label hlmFieldLabel for="coach-name">Name</label>
          <input
            hlmInput
            #name
            id="coach-name"
            type="text"
            autocomplete="off"
            [formField]="form.fields.name"
            (blur)="form.left()"
            [attr.aria-describedby]="
              form.error() ? 'coach-name-description coach-name-error' : 'coach-name-description'
            "
            [attr.aria-invalid]="form.error() ? 'true' : null"
            [attr.data-invalid]="form.error() ? 'true' : null"
            [attr.data-matches-spartan-invalid]="form.error() ? 'true' : null"
          />
          <p hlmFieldDescription id="coach-name-description">
            Shows on the public page. Up to {{ maximumLength }} characters.
          </p>
          @if (form.error(); as error) {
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
            <hlm-spinner data-icon="inline-start" />{{ renames() ? 'Saving…' : 'Adding coach…' }}
          } @else {
            {{ renames() ? 'Save name' : 'Add coach' }}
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
        {{ form.submitting() ? (renames() ? 'Saving the name.' : 'Adding the coach.') : '' }}
      </p>
    </form>
  `,
})
export class CoachForm implements OnInit {
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  readonly headingId = input.required<string>();
  /** The names of the program's other coaches. */
  readonly others = input.required<readonly string[]>();
  /** The name being changed. Without one, the form adds a coach. */
  readonly current = input<string>();
  readonly save = input.required<(name: string) => Promise<unknown>>();

  readonly saved = output<string>();
  readonly cancelled = output();

  protected readonly online = injectOnline();
  protected readonly alerts = COACH_FORM_ALERTS;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly maximumLength = MAX_COACH_NAME_LENGTH;
  protected readonly form = new CoachFormState((name) =>
    this.renames() ? checkCoachName(name, this.others()) : checkNewCoach(name, this.others()),
  );
  readonly saving = this.form.submitting.asReadonly();

  private readonly nameInput = viewChild.required<ElementRef<HTMLInputElement>>('name');
  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');

  protected renames(): boolean {
    return this.current() !== undefined;
  }

  /** The name when the panel opened, so a change made elsewhere does not overwrite what is typed. */
  ngOnInit(): void {
    this.form.model.set({ name: this.current() ?? '' });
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
      this.saved.emit(outcome.name);
      return;
    }
    afterNextRender(
      () => {
        if (outcome.focus === 'name') this.nameInput().nativeElement.focus();
        else this.failureAlert()?.focus();
      },
      { injector: this.injector },
    );
  }
}
