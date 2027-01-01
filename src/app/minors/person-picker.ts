import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  output,
  viewChild,
} from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert } from '@ng-icons/lucide';
import { AdminAlert } from '../organizations/admin/admin-alert';
import { AdminOfflineAlert } from '../organizations/admin/admin-offline-alert';
import { MinorNameErrorText } from '../teams/minor-name-error-text';
import { HlmFieldImports, HlmFieldSetImports } from '../ui/field';
import { HlmInputImports } from '../ui/input';
import { HlmRadioGroupImports } from '../ui/radio-group';
import { HlmSkeleton } from '../ui/skeleton';
import type { PersonChoice } from './person-choice';

/** Asks who a form is for, and for the name of a minor who is being added. */
@Component({
  selector: 'app-person-picker',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    FormField,
    HlmFieldImports,
    HlmFieldSetImports,
    HlmInputImports,
    HlmRadioGroupImports,
    HlmSkeleton,
    MinorNameErrorText,
    NgIcon,
  ],
  providers: [provideIcons({ lucideCircleAlert })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex flex-col gap-5' },
  template: `
    @let people = choice();
    <fieldset hlmFieldSet id="participant">
      <legend hlmFieldLegend id="participant-legend" variant="label">{{ legend() }}</legend>
      @switch (people.status()) {
        @case ('loading') {
          <p role="status" class="sr-only">Loading your minors.</p>
          <div aria-hidden="true" data-testid="person-skeleton" class="grid gap-3">
            @for (width of placeholders; track width) {
              <div class="flex h-5 items-center gap-2 pointer-coarse:h-11">
                <div hlmSkeleton class="size-4 shrink-0 rounded-full"></div>
                <div hlmSkeleton [class]="'h-4 rounded-md ' + width"></div>
              </div>
            }
          </div>
        }
        @case ('failed') {
          <app-admin-alert
            #unavailable
            kind="error"
            title="Your minors could not be loaded."
            description="Check your connection and try again."
          >
            <a [href]="retryHref()" [class]="retryClass">Try again</a>
          </app-admin-alert>
        }
        @case ('offline') {
          <app-admin-offline-alert
            #unavailable
            description="Your minors show when you're connected."
          >
            <a [href]="retryHref()" [class]="retryClass">Try again</a>
          </app-admin-offline-alert>
        }
        @case ('ready') {
          <hlm-radio-group
            #group
            name="participant"
            aria-labelledby="participant-legend"
            [value]="people.chosenKey()"
            [invalid]="people.error() !== null"
            (valueChange)="choose($event)"
          >
            @for (option of people.options(); track option.key) {
              <div hlmField orientation="horizontal">
                <hlm-radio
                  [inputId]="'participant-' + option.key"
                  [value]="option.key"
                  [aria-describedby]="people.error() ? 'participant-error' : undefined"
                >
                  <hlm-radio-indicator />
                </hlm-radio>
                <div hlmFieldContent class="min-w-0">
                  <label hlmFieldLabel class="wrap-anywhere" [for]="'participant-' + option.key">{{
                    option.label
                  }}</label>
                </div>
              </div>
            }
          </hlm-radio-group>
          @if (people.error(); as error) {
            <div hlmFieldError id="participant-error">
              <ng-icon
                name="lucideCircleAlert"
                class="mt-0.5 shrink-0 text-base"
                aria-hidden="true"
              />
              <span class="min-w-0 wrap-anywhere">{{ error }}</span>
            </div>
          }
        }
      }
    </fieldset>
    @if (people.addsMinor()) {
      @let nameError = people.newMinor.error();
      <div
        hlmField
        [attr.data-matches-spartan-invalid]="nameError ? 'true' : null"
        [attr.data-invalid]="nameError ? 'true' : null"
      >
        <label hlmFieldLabel for="minor-name">Minor’s name</label>
        <input
          hlmInput
          #nameInput
          id="minor-name"
          type="text"
          autocomplete="off"
          [formField]="people.newMinor.fields.name"
          (blur)="people.newMinor.left()"
          [attr.aria-describedby]="
            nameError ? 'minor-name-description minor-name-error' : 'minor-name-description'
          "
          [attr.aria-invalid]="nameError ? 'true' : null"
          [attr.data-invalid]="nameError ? 'true' : null"
          [attr.data-matches-spartan-invalid]="nameError ? 'true' : null"
        />
        <p hlmFieldDescription id="minor-name-description">
          Saved to your account for next time. Only the name is stored, and it is never shown on
          public pages.
        </p>
        @if (nameError) {
          <div hlmFieldError id="minor-name-error">
            <ng-icon
              name="lucideCircleAlert"
              class="mt-0.5 shrink-0 text-base"
              aria-hidden="true"
            />
            <app-minor-name-error-text [error]="nameError" />
          </div>
        }
      </div>
    }
  `,
})
export class PersonPicker {
  readonly choice = input.required<PersonChoice>();
  readonly legend = input.required<string>();
  readonly retryHref = input.required<string>();

  /** Another person was chosen by the user. */
  readonly changed = output();

  protected readonly placeholders = ['w-10', 'w-36', 'w-28'];
  protected readonly retryClass =
    'mt-1 inline-flex w-fit items-center rounded-md font-medium text-foreground underline underline-offset-4 pointer-coarse:min-h-11';

  private readonly group = viewChild<string, ElementRef<HTMLElement>>('group', {
    read: ElementRef,
  });
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');
  private readonly unavailable = viewChild<AdminAlert | AdminOfflineAlert>('unavailable');

  protected choose(key: string | null): void {
    if (this.choice().choose(key)) this.changed.emit();
  }

  /** Where the user puts right what the picker says. */
  focus(): void {
    const unavailable = this.unavailable();
    const name = this.nameInput()?.nativeElement;
    const group = this.group()?.nativeElement;
    if (unavailable) unavailable.focus();
    else if (name) name.focus();
    else {
      (
        group?.querySelector<HTMLElement>('input:checked') ??
        group?.querySelector<HTMLElement>('input')
      )?.focus();
    }
  }
}
