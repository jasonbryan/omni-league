import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCheck, lucideCopy } from '@ng-icons/lucide';
import { RevealOnFocus } from '../../core/forms/reveal-on-focus';
import { HlmFieldImports } from '../../ui/field';
import { HlmTextareaImports } from '../../ui/textarea';
import { AdminAlert } from './admin-alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from './button-classes';
import { formatDay } from './format-day';

type CopyOutcome = 'copied' | 'blocked' | null;

/**
 * The link of a new staff invite, in place of the form that made it, so its heading takes focus.
 * The token is only in the panel's signal: it is shown once, never stored, logged, or put in the address.
 */
@Component({
  selector: 'app-invite-link',
  imports: [AdminAlert, HlmFieldImports, HlmTextareaImports, NgIcon, RevealOnFocus],
  providers: [provideIcons({ lucideCheck, lucideCopy })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block px-4 py-4 md:px-5 md:py-5' },
  template: `
    <h3 #heading id="invite-link-heading" tabindex="-1" class="mb-3 rounded-sm font-semibold">
      Invite link ready
    </h3>
    <p class="text-sm">
      Send this link to
      <strong class="font-semibold break-all">{{ email() }}</strong>
      yourself, by email or text. It works until {{ lastDay() }}.
    </p>
    <app-admin-alert
      kind="note"
      title="This is the only time the link is shown."
      [description]="whenLost()"
      class="mt-4"
    />
    <div hlmField class="mt-5">
      <label hlmFieldLabel for="invite-link">Invite link</label>
      <textarea
        hlmTextarea
        id="invite-link"
        appRevealOnFocus
        readonly
        rows="3"
        spellcheck="false"
        aria-describedby="copy-status"
        class="resize-none font-mono break-all"
        [value]="link()"
      ></textarea>
    </div>
    <button
      type="button"
      data-slot="button"
      aria-describedby="copy-status"
      [class]="primaryButton + ' mt-3 w-full'"
      (click)="copy()"
    >
      @if (copied() === 'copied') {
        <ng-icon name="lucideCheck" data-icon="inline-start" aria-hidden="true" />Copied
      } @else {
        <ng-icon name="lucideCopy" data-icon="inline-start" aria-hidden="true" />Copy link
      }
    </button>
    <p
      id="copy-status"
      role="status"
      class="mt-2 flex min-h-5 items-center gap-1.5 text-sm text-muted-foreground"
    >
      @if (copied() === 'copied') {
        <ng-icon name="lucideCheck" class="shrink-0 text-base" aria-hidden="true" />Link copied.
      } @else if (copied() === 'blocked') {
        Couldn’t copy. Select the link and copy it.
      }
    </p>
    <ng-content />
    <button
      type="button"
      data-slot="button"
      [class]="outlineButton + ' mt-3 w-full'"
      (click)="done.emit()"
    >
      Done
    </button>
  `,
})
export class InviteLink {
  private readonly document = inject(DOCUMENT);

  readonly email = input.required<string>();
  readonly expiresAt = input.required<number>();
  readonly token = input.required<string>();
  /** What to do about a link that is lost. */
  readonly whenLost = input.required<string>();
  readonly done = output();

  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly lastDay = computed(() => formatDay(this.expiresAt()));
  /** `<origin>/invites/accept#<token>`: the token stays in the fragment. */
  protected readonly link = computed(
    () => `${this.document.location.origin}/invites/accept#${this.token()}`,
  );
  protected readonly copied = signal<CopyOutcome>(null);

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  constructor() {
    afterNextRender(() => this.heading().nativeElement.focus());
  }

  protected async copy(): Promise<void> {
    try {
      const clipboard = this.document.defaultView?.navigator.clipboard;
      if (!clipboard) throw new Error('No clipboard');
      await clipboard.writeText(this.link());
      this.copied.set('copied');
    } catch {
      this.copied.set('blocked');
    }
  }
}
