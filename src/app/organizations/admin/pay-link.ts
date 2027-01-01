import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideExternalLink } from '@ng-icons/lucide';
import { OUTLINE_BUTTON } from './button-classes';
import { keepFocusInSection } from './section-focus';

@Component({
  selector: 'app-pay-link',
  imports: [NgIcon],
  providers: [provideIcons({ lucideExternalLink })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex' },
  template: `
    <a
      [href]="href()"
      target="_blank"
      rel="noopener noreferrer"
      data-slot="button"
      [attr.aria-describedby]="describedBy()"
      [class]="outlineButton"
      ><ng-icon name="lucideExternalLink" data-icon="inline-start" aria-hidden="true" />View and pay
      (new tab)</a
    >
  `,
})
export class PayLink {
  readonly href = input.required<string>();
  readonly describedBy = input.required<string>();
  readonly focusAfter = input<HTMLElement>();

  protected readonly outlineButton = OUTLINE_BUTTON;

  constructor() {
    keepFocusInSection(() => this.focusAfter());
  }
}
