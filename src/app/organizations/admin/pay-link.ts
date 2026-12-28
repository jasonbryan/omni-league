import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  inject,
  input,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideExternalLink } from '@ng-icons/lucide';
import { keepFocusWhenDestroyed } from '../../core/replaced-focus';
import { OUTLINE_BUTTON } from './button-classes';

/** A link to a platform bill on Stripe. It goes when the bill is paid, which can happen while the payer is still on it. */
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
  /** The id of the text that says which bill it is. */
  readonly describedBy = input.required<string>();
  /** Takes focus from a link that goes. Without one, the section around the link does. */
  readonly focusAfter = input<HTMLElement>();

  protected readonly outlineButton = OUTLINE_BUTTON;

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    let section: HTMLElement | null = null;
    afterNextRender(() => {
      section = host.closest('section');
    });
    keepFocusWhenDestroyed(() => {
      const next = this.focusAfter();
      if (next) next.focus();
      else section?.focus({ preventScroll: true });
    });
  }
}
