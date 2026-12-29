import { DOCUMENT } from '@angular/common';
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
  signal,
  viewChild,
} from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideArrowRight,
  lucideCheck,
  lucideCircleAlert,
  lucideCopy,
  lucideLink,
  lucideUserPlus,
} from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import { api, injectAction, injectOnline } from '../../core/data/convex';
import { keepFocusWhenAlertGoes } from '../../core/replaced-focus';
import { AdminAlert } from './admin-alert';
import { AdminOfflineAlert } from './admin-offline-alert';
import { adminPath } from './admin-path';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from './button-classes';
import { INVITE_FORM_ALERTS, InviteForm, type InviteField } from './invite-form';
import {
  assignmentLoadFailure,
  assignmentPhrases,
  StaffAssignmentPicker,
  type InviteCampChoice,
  type InviteLeagueChoice,
  type InviteTournamentChoice,
  type InviteTrainingChoice,
} from './staff-assignment-picker';
import { formatDay } from './format-day';
import { MousePressKeepsFocus } from '../../core/forms/mouse-press-keeps-focus';
import { RevealOnFocus } from '../../core/forms/reveal-on-focus';
import { HlmFieldImports, HlmFieldSetImports } from '../../ui/field';
import { HlmInputImports } from '../../ui/input';
import { HlmRadioGroupImports } from '../../ui/radio-group';
import { HlmSpinner } from '../../ui/spinner';
import { HlmTextareaImports } from '../../ui/textarea';
import { injectSectionJump } from './section-jump';
import { StickyFooter, STICKY_FOOTER_CLEARANCE } from './sticky-footer';
import { StickyFooterFocus } from './sticky-footer-focus';

interface CreatedInvite {
  email: string;
  expiresAt: number;
  link: string;
}

type CopyOutcome = 'copied' | 'blocked' | null;

/** The token lives only in this component's signal: it is shown once, never stored, logged, or put in the address. */
@Component({
  selector: 'app-staff-invite-panel',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    FormField,
    HlmFieldImports,
    HlmFieldSetImports,
    HlmInputImports,
    HlmRadioGroupImports,
    HlmSpinner,
    HlmTextareaImports,
    MousePressKeepsFocus,
    NgIcon,
    RevealOnFocus,
    RouterLink,
    StaffAssignmentPicker,
    StickyFooter,
    StickyFooterFocus,
  ],
  providers: [
    provideIcons({
      lucideArrowRight,
      lucideCheck,
      lucideCircleAlert,
      lucideCopy,
      lucideLink,
      lucideUserPlus,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (created(); as invite) {
      <div class="px-4 py-4 md:px-5 md:py-5">
        <h3
          #linkHeading
          id="invite-link-heading"
          tabindex="-1"
          class="mb-3 rounded-sm font-semibold"
        >
          Invite link ready
        </h3>
        <p class="text-sm">
          Send this link to
          <strong class="font-semibold break-all">{{ invite.email }}</strong>
          yourself, by email or text. It works until {{ day(invite.expiresAt) }}.
        </p>
        <app-admin-alert
          kind="note"
          title="This is the only time the link is shown."
          description="If it’s lost, revoke the invite and create a new one."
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
            [value]="invite.link"
          ></textarea>
        </div>
        <button
          type="button"
          data-slot="button"
          aria-describedby="copy-status"
          [class]="primaryButton + ' mt-3 w-full'"
          (click)="copy(invite.link)"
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
        <button
          type="button"
          data-slot="button"
          [class]="outlineButton + ' mt-3 w-full'"
          (click)="another()"
        >
          <ng-icon name="lucideUserPlus" data-icon="inline-start" aria-hidden="true" />Invite
          someone else
        </button>
        <button
          type="button"
          data-slot="button"
          [class]="outlineButton + ' mt-3 w-full'"
          (click)="done.emit()"
        >
          Done
        </button>
      </div>
    } @else {
      <div
        #section
        tabindex="-1"
        class="focus:outline-none"
        [attr.data-autofocus]="ready() ? null : ''"
      >
        @if (ready() && nobodyToInvite()) {
          <div class="px-4 py-4 text-sm md:px-5 md:py-5">
            <p>Create a league or program first to invite a manager.</p>
            <p class="mt-1 text-muted-foreground">Ask an owner to invite an owner or an admin.</p>
            <a
              [routerLink]="leaguesPath()"
              fragment="create-league"
              class="mt-2 inline-flex items-center gap-1 rounded-md font-medium text-primary underline underline-offset-4 pointer-coarse:min-h-11"
              >Create a league<ng-icon name="lucideArrowRight" class="text-base" aria-hidden="true"
            /></a>
          </div>
        } @else if (ready()) {
          <form
            appStickyFooterFocus
            novalidate
            aria-labelledby="invite-heading"
            aria-describedby="invite-note"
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
            <p id="invite-note" class="mb-5 text-sm text-muted-foreground">
              Omni League doesn’t email invites yet. You’ll get a link to send them yourself.
            </p>
            <div hlmFieldGroup [class]="clearanceClass">
              <div
                hlmField
                [attr.data-matches-spartan-invalid]="form.errors.email() ? 'true' : null"
                [attr.data-invalid]="form.errors.email() ? 'true' : null"
              >
                <label hlmFieldLabel for="email">Email</label>
                <input
                  hlmInput
                  #email
                  id="email"
                  type="email"
                  autocomplete="off"
                  spellcheck="false"
                  autocapitalize="none"
                  [formField]="form.fields.email"
                  (blur)="form.leftEmail()"
                  [attr.aria-describedby]="
                    form.errors.email() ? 'email-description email-error' : 'email-description'
                  "
                  [attr.aria-invalid]="form.errors.email() ? 'true' : null"
                  [attr.data-invalid]="form.errors.email() ? 'true' : null"
                  [attr.data-matches-spartan-invalid]="form.errors.email() ? 'true' : null"
                />
                <p hlmFieldDescription id="email-description">
                  Only an account with this email address can accept the invite.
                </p>
                @if (form.errors.email(); as error) {
                  <div hlmFieldError id="email-error">
                    <ng-icon
                      name="lucideCircleAlert"
                      class="mt-0.5 shrink-0 text-base"
                      aria-hidden="true"
                    />
                    <span>{{ error }}</span>
                  </div>
                }
              </div>
              @if (mayManageAdmins()) {
                <fieldset hlmFieldSet id="role">
                  <legend hlmFieldLegend id="role-legend" variant="label">Role</legend>
                  <hlm-radio-group
                    name="role"
                    aria-labelledby="role-legend"
                    [value]="form.role()"
                    (valueChange)="form.chosenRole.set($event)"
                  >
                    <div hlmField orientation="horizontal">
                      <hlm-radio
                        inputId="role-organizer"
                        value="assigned"
                        [disabled]="!form.canChooseOrganizer()"
                        [aria-describedby]="
                          form.canChooseOrganizer()
                            ? 'role-organizer-description'
                            : 'role-organizer-description role-unavailable'
                        "
                      >
                        <hlm-radio-indicator />
                      </hlm-radio>
                      <div hlmFieldContent>
                        <label
                          hlmFieldLabel
                          for="role-organizer"
                          [class.opacity-50]="!form.canChooseOrganizer()"
                          >Manager</label
                        >
                        <p hlmFieldDescription id="role-organizer-description">
                          Runs only the
                          {{ phrases().chosenFrom }}
                          you choose.
                        </p>
                      </div>
                    </div>
                    <div hlmField orientation="horizontal">
                      <hlm-radio
                        inputId="role-admin"
                        value="admin"
                        aria-describedby="role-admin-description"
                      >
                        <hlm-radio-indicator />
                      </hlm-radio>
                      <div hlmFieldContent>
                        <label hlmFieldLabel for="role-admin">Admin</label>
                        <p hlmFieldDescription id="role-admin-description">
                          Manages everything in {{ organizationName() }} but Stripe, platform bills,
                          owners, and admins.
                        </p>
                      </div>
                    </div>
                    <div hlmField orientation="horizontal">
                      <hlm-radio
                        inputId="role-owner"
                        value="owner"
                        aria-describedby="role-owner-description"
                      >
                        <hlm-radio-indicator />
                      </hlm-radio>
                      <div hlmFieldContent>
                        <label hlmFieldLabel for="role-owner">Owner</label>
                        <p hlmFieldDescription id="role-owner-description">
                          Manages everything in {{ organizationName() }}, including Stripe, platform
                          bills, owners, and admins.
                        </p>
                      </div>
                    </div>
                  </hlm-radio-group>
                  @if (!form.canChooseOrganizer()) {
                    <p hlmFieldDescription id="role-unavailable">
                      Create a league or program first to invite a manager.
                    </p>
                  }
                </fieldset>
              } @else {
                <p id="role-note" class="text-sm text-muted-foreground">
                  You’re inviting a manager, who runs only the {{ phrases().chosenFrom }} you
                  choose. Ask an owner to invite an owner or an admin.
                </p>
              }
              @if (form.role() === 'assigned') {
                <app-staff-assignment-picker
                  [choice]="form.assignments"
                  [leagues]="leagues() ?? []"
                  [tournaments]="tournaments() ?? []"
                  [camps]="camps() ?? []"
                  [training]="training() ?? []"
                />
              }
            </div>
            <div appStickyFooter>
              <button
                type="submit"
                appMousePressKeepsFocus
                data-slot="button"
                [class]="primaryButton + ' w-full'"
                [class.opacity-50]="!online() && !form.submitting()"
                [attr.aria-disabled]="form.submitting() || !online() ? 'true' : null"
              >
                @if (form.submitting()) {
                  <hlm-spinner data-icon="inline-start" />Creating invite link…
                } @else {
                  <ng-icon name="lucideLink" data-icon="inline-start" aria-hidden="true" />Create
                  invite link
                }
              </button>
            </div>
            <p role="status" class="sr-only">
              {{ form.submitting() ? 'Creating the invite link.' : '' }}
            </p>
          </form>
        } @else if (leaguesFailed() || tournamentsFailed() || campsFailed() || trainingFailed()) {
          <div class="px-4 py-4 md:px-5">
            <app-admin-alert
              #leaguesAlert
              kind="error"
              [title]="loadFailure()"
              description="Check your connection and try again."
            />
          </div>
        } @else {
          <p role="status" class="sr-only">Loading the leagues.</p>
        }
      </div>
    }
  `,
})
export class StaffInvitePanel {
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly createInvite = injectAction(api.invites.create);

  readonly organizationId = input.required<Id<'organizations'>>();
  readonly organizationName = input.required<string>();
  readonly organizationSlug = input.required<string>();
  /** Whether the viewer may invite an owner or an admin. */
  readonly mayManageAdmins = input.required<boolean>();
  readonly leagues = input<readonly InviteLeagueChoice[] | undefined>();
  readonly tournaments = input<readonly InviteTournamentChoice[] | undefined>();
  readonly leaguesFailed = input(false);
  readonly tournamentsFailed = input(false);
  readonly camps = input<readonly InviteCampChoice[] | undefined>();
  readonly campsFailed = input(false);
  readonly training = input<readonly InviteTrainingChoice[] | undefined>();
  readonly trainingFailed = input(false);
  readonly done = output();

  protected readonly online = injectOnline();
  protected readonly form = new InviteForm(
    () => (this.leagues() ?? []).map((l) => l.leagueId),
    () => (this.tournaments() ?? []).map((t) => t.programId),
    () => (this.camps() ?? []).map((c) => c.programId),
    () => (this.training() ?? []).map((t) => t.programId),
    () => this.mayManageAdmins(),
  );
  readonly saving = this.form.submitting.asReadonly();
  protected readonly alerts = INVITE_FORM_ALERTS;
  protected readonly clearanceClass = STICKY_FOOTER_CLEARANCE;

  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly day = formatDay;

  protected readonly ready = computed(
    () =>
      this.leagues() !== undefined &&
      this.tournaments() !== undefined &&
      this.camps() !== undefined &&
      this.training() !== undefined,
  );

  protected readonly nobodyToInvite = computed(
    () => !this.mayManageAdmins() && !this.form.canChooseOrganizer(),
  );
  protected readonly leaguesPath = computed(() => adminPath(this.organizationSlug(), 'leagues'));

  protected readonly phrases = computed(() =>
    assignmentPhrases({
      leagues: this.leagues() ?? [],
      tournaments: this.tournaments() ?? [],
      camps: this.camps() ?? [],
      training: this.training() ?? [],
    }),
  );

  protected readonly loadFailure = computed(() =>
    assignmentLoadFailure({
      leagues: this.leaguesFailed(),
      tournaments: this.tournamentsFailed(),
      camps: this.campsFailed(),
      training: this.trainingFailed(),
    }),
  );

  protected readonly created = signal<CreatedInvite | null>(null);
  protected readonly copied = signal<CopyOutcome>(null);

  private readonly sectionJump = injectSectionJump(
    (section) =>
      section.querySelector<HTMLElement>('#email') ??
      section.querySelector<HTMLElement>('[data-slot="alert"], a[href]'),
  );
  private readonly section = viewChild<ElementRef<HTMLElement>>('section');
  private readonly emailInput = viewChild<ElementRef<HTMLInputElement>>('email');
  private readonly picker = viewChild(StaffAssignmentPicker);
  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');
  private readonly linkHeading = viewChild<ElementRef<HTMLElement>>('linkHeading');
  private readonly leaguesAlertHost = viewChild<unknown, ElementRef<HTMLElement>>('leaguesAlert', {
    read: ElementRef,
  });

  constructor() {
    keepFocusWhenAlertGoes(
      () => this.leaguesAlertHost()?.nativeElement,
      () => this.section()?.nativeElement,
    );
    // The panel can open before the lists answer, with no field to focus yet.
    afterNextRender(() => {
      const section = this.section()?.nativeElement;
      if (section && !this.ready()) this.sectionJump.jump(section);
    });
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.form.submitting()) return;
    const organizationId = this.organizationId();
    const outcome = await this.form.submit(this.online(), (values) =>
      this.createInvite.run({ organizationId, ...values }),
    );
    if (this.destroyRef.destroyed) return;
    if (outcome.sent) {
      const { email } = outcome.values;
      const { token, expiresAt } = outcome.result;
      this.copied.set(null);
      this.created.set({ email, expiresAt, link: this.linkFor(token) });
      this.focusAfterRender(() => this.linkHeading()?.nativeElement.focus());
    } else if ('focus' in outcome) {
      this.focusAfterRender(() => this.focusField(outcome.focus));
    } else {
      this.focusAfterRender(() => this.failureAlert()?.focus());
    }
  }

  /** `<origin>/invites/accept#<token>`: the token stays in the fragment. */
  private linkFor(token: string): string {
    return `${this.document.location.origin}/invites/accept#${token}`;
  }

  protected async copy(link: string): Promise<void> {
    try {
      const clipboard = this.document.defaultView?.navigator.clipboard;
      if (!clipboard) throw new Error('No clipboard');
      await clipboard.writeText(link);
      this.copied.set('copied');
    } catch {
      this.copied.set('blocked');
    }
  }

  protected another(): void {
    this.created.set(null);
    this.copied.set(null);
    this.form.clear();
    this.focusAfterRender(() => this.emailInput()?.nativeElement.focus());
  }

  private focusField(field: InviteField): void {
    if (field === 'email') this.emailInput()?.nativeElement.focus();
    else this.picker()?.focusFirst();
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
