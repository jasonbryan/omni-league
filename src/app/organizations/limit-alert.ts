import { ChangeDetectionStrategy, Component, ElementRef, input, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert } from '@ng-icons/lucide';
import { HlmAlert, HlmAlertDescription, HlmAlertTitle } from '../ui/alert';
import { OUTLINE_BUTTON } from '../ui/button/button-classes';
import type { AlertText } from './admin/alert-text';

/** Why the user cannot open another organization or Stripe account, and what ends it. The caller sets the margin with a class on the element. */
@Component({
  selector: 'app-limit-alert',
  imports: [HlmAlert, HlmAlertDescription, HlmAlertTitle, NgIcon, RouterLink],
  providers: [provideIcons({ lucideCircleAlert })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div #box hlmAlert variant="destructive" role="alert" tabindex="-1">
      <ng-icon name="lucideCircleAlert" aria-hidden="true" />
      <div hlmAlertTitle>
        <span class="wrap-anywhere">{{ text().title }}</span>
      </div>
      <div hlmAlertDescription>{{ text().description }}</div>
      @if (text().payBillHref; as href) {
        <div class="col-start-2 mt-2">
          <a [routerLink]="href" data-slot="button" [class]="outlineButton">View and pay</a>
        </div>
      } @else if (text().paymentsHref; as href) {
        <div class="col-start-2 mt-2">
          <a [routerLink]="href" data-slot="button" [class]="outlineButton">Go to Payments</a>
        </div>
      }
    </div>
  `,
})
export class LimitAlert {
  readonly text = input.required<AlertText>();

  private readonly box = viewChild.required<ElementRef<HTMLElement>>('box');
  protected readonly outlineButton = OUTLINE_BUTTON;

  focus(): void {
    this.box().nativeElement.focus();
  }
}
