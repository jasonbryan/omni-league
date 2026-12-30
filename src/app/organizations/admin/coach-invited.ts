import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  computed,
  input,
  output,
  viewChild,
} from '@angular/core';
import { OUTLINE_BUTTON } from './button-classes';
import type { CoachInvitation } from './coach-form-state';
import { formatDay } from './format-day';
import { InviteLink } from './invite-link';

/** What a coach's address got, in place of the form: the link of a new invite, or a place on the one they already have. */
@Component({
  selector: 'app-coach-invited',
  imports: [InviteLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @let given = invitation();
    @if (given.kind === 'invited') {
      <app-invite-link
        [email]="given.email"
        [expiresAt]="given.expiresAt"
        [token]="given.token"
        whenLost="If it’s lost, revoke the invite on the Staff page, then give access again."
        (done)="done.emit()"
      />
    } @else {
      <div class="px-4 py-4 md:px-5 md:py-5">
        <h3 #heading tabindex="-1" class="mb-3 rounded-sm font-semibold">Added to their invite</h3>
        <p class="text-sm">
          <strong class="font-semibold break-all">{{ given.email }}</strong>
          already has an invite, and it now includes this {{ noun() }}. The link they have works
          until {{ lastDay() }}.
        </p>
        <button
          type="button"
          data-slot="button"
          [class]="outlineButton + ' mt-5 w-full'"
          (click)="done.emit()"
        >
          Done
        </button>
      </div>
    }
  `,
})
export class CoachInvited {
  readonly invitation = input.required<CoachInvitation>();
  readonly noun = input.required<string>();
  readonly done = output();

  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly lastDay = computed(() => formatDay(this.invitation().expiresAt));

  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  constructor() {
    afterNextRender(() => this.heading()?.nativeElement.focus());
  }
}
