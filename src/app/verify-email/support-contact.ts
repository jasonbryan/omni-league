import { ChangeDetectionStrategy, Component, InjectionToken, inject } from '@angular/core';
import { SUPPORT_EMAIL } from '../core/auth/support-email';

export const SUPPORT_CONTACT = new InjectionToken<string>('SUPPORT_CONTACT', {
  providedIn: 'root',
  factory: () => SUPPORT_EMAIL,
});

/** Hidden while the build sets no support contact. */
@Component({
  selector: 'app-support-contact',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block empty:hidden' },
  template: `
    @if (address) {
      <p data-testid="support-contact" class="text-sm text-muted-foreground">
        Need help? Write to
        <a
          [href]="'mailto:' + address"
          class="font-medium text-primary underline underline-offset-4"
          >{{ address }}</a>.
      </p>
    }
  `,
})
export class SupportContact {
  protected readonly address = inject(SUPPORT_CONTACT);
}
