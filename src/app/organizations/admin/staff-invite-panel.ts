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
import { lucideArrowRight, lucideCircleAlert, lucideLink, lucideUserPlus } from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import { api, injectAction, injectOnline } from '../../core/data/convex';
import { keepFocusWhenAlertGoes } from '../../core/replaced-focus';
import type { StaffRole } from '../staff-roles';
import { AdminAlert } from './admin-alert';
import { AdminOfflineAlert } from './admin-offline-alert';
import { adminPath } from './admin-path';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from './button-classes';
import { INVITE_FORM_ALERTS, InviteForm, type InviteField } from './invite-form';
import {
  assignmentPhrases,
  NO_LISTS,
  StaffAssignmentPicker,
  type StaffPrograms,
} from './staff-assignment-picker';
import { storedRole } from './staff-access';
import { COACHES_ARE_ADDED } from './staff-coaching';
import { StaffRoleChoice } from './staff-role-choice';
import { InviteLink } from './invite-link';
import { MousePressKeepsFocus } from '../../core/forms/mouse-press-keeps-focus';
import { HlmFieldImports } from '../../ui/field';
import { HlmInputImports } from '../../ui/input';
import { HlmSpinner } from '../../ui/spinner';
import { injectSectionJump } from './section-jump';
import { StickyFooter, STICKY_FOOTER_CLEARANCE } from './sticky-footer';
import { StickyFooterFocus } from './sticky-footer-focus';

interface CreatedInvite {
  email: string;
  expiresAt: number;
  token: string;
}

@Component({
  selector: 'app-staff-invite-panel',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    FormField,
    HlmFieldImports,
    HlmInputImports,
    HlmSpinner,
    InviteLink,
    MousePressKeepsFocus,
    NgIcon,
    RouterLink,
    StaffAssignmentPicker,
    StaffRoleChoice,
    StickyFooter,
    StickyFooterFocus,
  ],
  providers: [
    provideIcons({
      lucideArrowRight,
      lucideCircleAlert,
      lucideLink,
      lucideUserPlus,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (created(); as invite) {
      <app-invite-link
        [email]="invite.email"
        [expiresAt]="invite.expiresAt"
        [token]="invite.token"
        whenLost="If it’s lost, revoke the invite and create a new one."
        (done)="done.emit()"
      >
        <button
          type="button"
          data-slot="button"
          [class]="outlineButton + ' mt-3 w-full'"
          (click)="another()"
        >
          <ng-icon name="lucideUserPlus" data-icon="inline-start" aria-hidden="true" />Invite
          someone else
        </button>
      </app-invite-link>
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
              <app-staff-role-choice
                [roles]="roles()"
                [role]="form.role()"
                (roleChange)="chooseRole($event)"
                [managed]="phrases().chosenFrom"
                [whyNoManager]="
                  form.canChooseOrganizer()
                    ? null
                    : 'Create a league or program first to invite a manager.'
                "
                [notes]="notes()"
              />
              @if (form.role() === 'assigned') {
                <app-staff-assignment-picker
                  [choice]="form.assignments"
                  [leagues]="lists().leagues"
                  [tournaments]="lists().tournaments"
                  [camps]="lists().camps"
                  [training]="lists().training"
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
        } @else if (programs().failure; as failure) {
          <div class="px-4 py-4 md:px-5">
            <app-admin-alert
              #leaguesAlert
              kind="error"
              [title]="failure"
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
  private readonly createInvite = injectAction(api.invites.create);

  readonly organizationId = input.required<Id<'organizations'>>();
  readonly organizationSlug = input.required<string>();
  /** Whether the viewer may invite an owner or an admin. */
  readonly mayManageAdmins = input.required<boolean>();
  readonly programs = input.required<StaffPrograms>();
  readonly done = output();

  protected readonly online = injectOnline();
  protected readonly lists = computed(() => this.programs().lists ?? NO_LISTS);
  protected readonly form = new InviteForm(
    () => this.lists().leagues.map(({ leagueId }) => leagueId),
    () => this.lists().tournaments.map(({ programId }) => programId),
    () => this.lists().camps.map(({ programId }) => programId),
    () => this.lists().training.map(({ programId }) => programId),
    () => this.mayManageAdmins(),
  );
  readonly saving = this.form.submitting.asReadonly();
  protected readonly alerts = INVITE_FORM_ALERTS;
  protected readonly clearanceClass = STICKY_FOOTER_CLEARANCE;

  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;

  protected readonly ready = computed(() => this.programs().lists !== undefined);

  protected readonly nobodyToInvite = computed(
    () => !this.mayManageAdmins() && !this.form.canChooseOrganizer(),
  );
  protected readonly leaguesPath = computed(() => adminPath(this.organizationSlug(), 'leagues'));

  protected readonly phrases = computed(() => assignmentPhrases(this.lists()));
  protected readonly roles = computed<StaffRole[]>(() =>
    this.mayManageAdmins() ? ['owner', 'admin', 'assigned'] : ['assigned'],
  );
  protected readonly notes = computed(() =>
    this.mayManageAdmins()
      ? [COACHES_ARE_ADDED]
      : ['Ask an owner to invite an owner or an admin.', COACHES_ARE_ADDED],
  );

  protected readonly created = signal<CreatedInvite | null>(null);

  private readonly sectionJump = injectSectionJump(
    (section) =>
      section.querySelector<HTMLElement>('#email') ??
      section.querySelector<HTMLElement>('[data-slot="alert"], a[href]'),
  );
  private readonly section = viewChild<ElementRef<HTMLElement>>('section');
  private readonly emailInput = viewChild<ElementRef<HTMLInputElement>>('email');
  private readonly picker = viewChild(StaffAssignmentPicker);
  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');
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

  protected chooseRole(role: StaffRole): void {
    this.form.chosenRole.set(storedRole(role));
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
      this.created.set({ email, expiresAt, token });
    } else if ('focus' in outcome) {
      this.focusAfterRender(() => this.focusField(outcome.focus));
    } else {
      this.focusAfterRender(() => this.failureAlert()?.focus());
    }
  }

  protected another(): void {
    this.created.set(null);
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
