import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormField, form, required } from '@angular/forms/signals';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideArrowLeft,
  lucideArrowRight,
  lucideCalendarX,
  lucideCircleAlert,
  lucideHourglass,
  lucideListOrdered,
  lucideUsers,
} from '@ng-icons/lucide';
import type { FunctionReturnType } from 'convex/server';
import { ConvexError } from 'convex/values';
import { map } from 'rxjs';
import { isPaymentRefusal } from '../../../convex/lib/paymentRefusal';
import { formatUsd } from '../../../convex/lib/price';
import { checkTeamName, MAX_TEAM_NAME_LENGTH, TEAM_MESSAGES } from '../../../convex/lib/teamInput';
import { AuthService } from '../core/auth/auth.service';
import { SIGN_IN_PATH } from '../core/auth/guards';
import {
  api,
  ConvexOfflineError,
  injectMutation,
  injectOnline,
  injectQuery,
  skipToken,
} from '../core/data/convex';
import { ShownUntilValid } from '../core/forms/shown-errors';
import { injectNow } from '../core/now';
import { NotFoundView } from '../not-found/not-found-view';
import { injectRegistrationNotSavedBody } from '../offline/not-saved-body';
import { NotSavedView } from '../offline/not-saved-view';
import { injectOfflineWithoutAnswer } from '../offline/offline-without-answer';
import { AdminAlert } from '../organizations/admin/admin-alert';
import { AdminOfflineAlert } from '../organizations/admin/admin-offline-alert';
import { publicSeasonPath } from '../organizations/public-league/public-league-path';
import { injectCheckoutAfterForm } from '../payments/checkout-after-form';
import { NOT_OPENED, REGISTER_NOT_OPENED } from '../payments/checkout-return';
import { SimulatedPaymentsNotice } from '../payments/simulated-payments-notice';
import { ServerErrorView } from '../server-error/server-error-view';
import { Shell } from '../shell';
import { HlmAlertImports } from '../ui/alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../ui/button/button-classes';
import { HlmFieldImports } from '../ui/field';
import { HlmInputImports } from '../ui/input';
import { HlmSpinner } from '../ui/spinner';
import { RegisterCard, RegisterSkeleton } from './register-card';
import {
  registerTeamState,
  registrationClosedLine,
  type RegisterTeamState,
} from './register-team-state';
import { registerFreeAgentPath, registerTeamPath, teamPath } from './team-paths';
import { type WaitlistPlace, waitlistPlaceOf } from './waitlist-place';
import { PageTitle } from '../core/page-title';

export const REGISTER_MESSAGES = {
  failedTitle: 'The team could not be registered.',
  failedDescription: 'Check your connection and try again.',
  offlineDescription: "Your team name is still here. Try again when you're connected.",
  onTeamTitle: (team: string) => `You’re on ${team} in this season.`,
  onTeamDescription:
    'Each person plays on one team per season, so there’s nothing to register here.',
  closedTitle: 'Registration for this season is closed.',
  waitlistTitle: 'This season is full, so your team joins the waitlist.',
  waitlistDescription:
    'Waiting teams keep their place in line. If a place opens, an organizer moves a team from the waitlist into the season, and you become its captain.',
  waitlistPrice: ({ amountCents, platformFeeCents }: ShownCharge) =>
    platformFeeCents === undefined
      ? `If your team gets a place, the team price of ${formatUsd(amountCents)} is due.`
      : `If your team gets a place, ${formatUsd(amountCents)} is due: the team price and a ${formatUsd(platformFeeCents)} platform fee.`,
  waitlistedTitle: (team: string, position: number) =>
    `${team} is on the waitlist, position ${position}.`,
  waitlistedDescription: (position: number) => {
    const ahead =
      position <= 1
        ? 'Your team is first in line.'
        : position === 2
          ? 'One team is ahead of yours.'
          : `${position - 1} teams are ahead of yours.`;
    return `${ahead} If an organizer gives your team a place, it appears under Your teams, and you can invite your players.`;
  },
  waitingTitle: 'You’re waiting to be placed on a team.',
  waitingDescription: TEAM_MESSAGES.waitingFreeAgent,
  waitingLink: 'View your free-agent registration',
  paymentsUnavailable: (organization: string) =>
    `${organization} isn't taking payments yet, so teams can't register for this season.`,
} as const;

type Season = NonNullable<FunctionReturnType<typeof api.seasons.getForRegistration>>;
type ShownCharge = NonNullable<Season['teamPayment']>;

/** What the page shows after a refused submit, before the query catches up. */
type Refusal = 'closed' | 'onTeam' | 'waiting' | 'waitlisted' | 'paymentsUnavailable';

interface RefusalSource {
  slugs: unknown;
  payments: Season['payments'] | undefined;
}

type PageState = RegisterTeamState | 'payments-unavailable' | 'error';

/** The form's two states, one of which a press holds until it ends. */
type FormState = Extract<PageState, 'form' | 'full'>;

type FormAlert = 'offline' | 'failed';

interface NameRefusal {
  field: 'name';
  message: string;
}

type Registered = Extract<FunctionReturnType<typeof api.teams.register>, { status: 'registered' }>;
type Checkout = Parameters<ReturnType<typeof injectCheckoutAfterForm>>;

function teamCheckout({ teamId }: Registered): Checkout {
  return [{ kind: 'team', teamId }, `${teamPath(teamId)}?payment=${NOT_OPENED}`];
}

/** The captain's own player price. */
function captainCheckout({ teamId, rosterEntryId }: Registered): Checkout {
  return [
    { kind: 'player', rosterEntryId },
    `${teamPath(teamId)}?playerPayment=${REGISTER_NOT_OPENED}&entry=${rosterEntryId}`,
  ];
}

function checkedName(name: string): string {
  const checked = checkTeamName(name);
  return checked.ok ? checked.name : name;
}

function refusalData(failure: unknown): Record<string, unknown> | null {
  if (!(failure instanceof ConvexError)) return null;
  const data: unknown = failure.data;
  return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : null;
}

function nameRefusalOf(data: Record<string, unknown>): NameRefusal | null {
  return data['field'] === 'name' && typeof data['message'] === 'string'
    ? { field: 'name', message: data['message'] }
    : null;
}

@Component({
  selector: 'app-register-team-page',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    FormField,
    HlmAlertImports,
    HlmFieldImports,
    HlmInputImports,
    HlmSpinner,
    NgIcon,
    NotFoundView,
    NotSavedView,
    RegisterCard,
    RegisterSkeleton,
    RouterLink,
    ServerErrorView,
    Shell,
    SimulatedPaymentsNotice,
  ],
  providers: [
    provideIcons({
      lucideArrowLeft,
      lucideArrowRight,
      lucideCalendarX,
      lucideCircleAlert,
      lucideHourglass,
      lucideListOrdered,
      lucideUsers,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-shell>
      @if (offlineWithoutAnswer()) {
        <app-not-saved-view [body]="notSavedBody()" [retryHref]="path()" />
      } @else {
        @switch (state()) {
          @case ('not-found') {
            <app-not-found-view />
          }
          @case ('error') {
            <app-server-error-view [retryHref]="path()" />
          }
          @case ('loading') {
            <app-register-skeleton [withNameField]="true" />
          }
          @default {
            @if (season(); as season) {
              <app-register-card
                [season]="season"
                kicker="Register a team"
                [seasonHref]="seasonHref()"
              >
                @switch (state()) {
                  @case ('on-team') {
                    @if (season.team; as team) {
                      <div
                        #cardAlert
                        hlmAlert
                        [attr.role]="refused() ? 'alert' : 'status'"
                        tabindex="-1"
                      >
                        <ng-icon name="lucideUsers" aria-hidden="true" />
                        <div hlmAlertTitle>
                          {{ messages.onTeamTitle(team.name) }}
                        </div>
                        <div hlmAlertDescription>
                          {{ messages.onTeamDescription }}
                        </div>
                      </div>
                      <a
                        [routerLink]="teamHref(team.teamId)"
                        data-slot="button"
                        [class]="primaryButton + ' mt-4 w-full'"
                        >Go to {{ team.name
                        }}<ng-icon
                          name="lucideArrowRight"
                          data-icon="inline-end"
                          aria-hidden="true"
                      /></a>
                    }
                  }
                  @case ('waiting') {
                    <div
                      #cardAlert
                      hlmAlert
                      [attr.role]="refused() ? 'alert' : 'status'"
                      tabindex="-1"
                    >
                      <ng-icon name="lucideHourglass" aria-hidden="true" />
                      <div hlmAlertTitle>
                        {{ messages.waitingTitle }}
                      </div>
                      <div hlmAlertDescription>
                        {{ messages.waitingDescription }}
                      </div>
                    </div>
                    <a
                      [routerLink]="freeAgentHref()"
                      data-slot="button"
                      [class]="primaryButton + ' mt-4 w-full'"
                      >{{ messages.waitingLink
                      }}<ng-icon name="lucideArrowRight" data-icon="inline-end" aria-hidden="true"
                    /></a>
                  }
                  @case ('closed') {
                    <div
                      #cardAlert
                      hlmAlert
                      [attr.role]="refused() ? 'alert' : 'status'"
                      tabindex="-1"
                    >
                      <ng-icon name="lucideCalendarX" aria-hidden="true" />
                      <div hlmAlertTitle>
                        {{ messages.closedTitle }}
                      </div>
                      <div hlmAlertDescription>
                        {{ closedLine() }}
                      </div>
                    </div>
                    <a
                      [routerLink]="seasonHref()"
                      data-slot="button"
                      [class]="outlineButton + ' mt-4 w-full'"
                      ><ng-icon
                        name="lucideArrowLeft"
                        data-icon="inline-start"
                        aria-hidden="true"
                      />Back to the season page</a
                    >
                  }
                  @case ('payments-unavailable') {
                    <div
                      #cardAlert
                      hlmAlert
                      [attr.role]="refused() ? 'alert' : 'status'"
                      tabindex="-1"
                    >
                      <ng-icon name="lucideCircleAlert" aria-hidden="true" />
                      <div hlmAlertTitle>
                        {{ messages.paymentsUnavailable(season.organizationName) }}
                      </div>
                    </div>
                    <a
                      [routerLink]="seasonHref()"
                      data-slot="button"
                      [class]="outlineButton + ' mt-4 w-full'"
                      ><ng-icon
                        name="lucideArrowLeft"
                        data-icon="inline-start"
                        aria-hidden="true"
                      />Back to the season page</a
                    >
                  }
                  @case ('waitlisted') {
                    @if (waitlistPlace(); as place) {
                      <div
                        #cardAlert
                        hlmAlert
                        [attr.role]="refused() ? 'alert' : 'status'"
                        tabindex="-1"
                        class="outline-offset-2 focus:outline-2 focus:outline-ring"
                      >
                        <ng-icon name="lucideListOrdered" aria-hidden="true" />
                        <div hlmAlertTitle>
                          {{ messages.waitlistedTitle(place.teamName, place.position) }}
                        </div>
                        <div hlmAlertDescription>
                          {{ messages.waitlistedDescription(place.position) }}
                        </div>
                      </div>
                      <a
                        [routerLink]="seasonHref()"
                        data-slot="button"
                        [class]="outlineButton + ' mt-4 w-full'"
                        ><ng-icon
                          name="lucideArrowLeft"
                          data-icon="inline-start"
                          aria-hidden="true"
                        />Back to the season page</a
                      >
                    }
                  }
                  @default {
                    <form novalidate aria-labelledby="register-heading" (submit)="submit($event)">
                      @if (formAlert(); as alert) {
                        @if (alert === 'offline') {
                          <app-admin-offline-alert
                            #formAlertBox
                            [description]="messages.offlineDescription"
                            class="mb-5"
                          />
                        } @else {
                          <app-admin-alert
                            #formAlertBox
                            kind="error"
                            [title]="messages.failedTitle"
                            [description]="messages.failedDescription"
                            class="mb-5"
                          />
                        }
                      }
                      @if (joinsWaitlist()) {
                        <div hlmAlert role="note">
                          <ng-icon name="lucideListOrdered" aria-hidden="true" />
                          <div hlmAlertTitle>
                            {{ messages.waitlistTitle }}
                          </div>
                          <div hlmAlertDescription>
                            <p>{{ messages.waitlistDescription }}</p>
                            @if (waitlistPrice(); as line) {
                              <p>{{ line }}</p>
                            }
                          </div>
                        </div>
                      } @else {
                        <p class="text-sm text-muted-foreground">
                          You&rsquo;ll be the captain and the team&rsquo;s first player.
                        </p>
                      }
                      <div hlmFieldGroup class="mt-5">
                        <div
                          hlmField
                          [attr.data-matches-spartan-invalid]="error() ? 'true' : null"
                          [attr.data-invalid]="error() ? 'true' : null"
                        >
                          <label hlmFieldLabel for="team-name">Team name</label>
                          <input
                            #nameInput
                            hlmInput
                            id="team-name"
                            type="text"
                            autocomplete="off"
                            [formField]="fields.name"
                            (blur)="shown.left()"
                            [attr.aria-describedby]="
                              error()
                                ? 'team-name-description team-name-error'
                                : 'team-name-description'
                            "
                            [attr.aria-invalid]="error() ? 'true' : null"
                            [attr.data-invalid]="error() ? 'true' : null"
                            [attr.data-matches-spartan-invalid]="error() ? 'true' : null"
                          />
                          <p hlmFieldDescription id="team-name-description">
                            @if (joinsWaitlist()) {
                              Up to {{ maxLength }} characters. Organizers see it while your team
                              waits; it is not public until the team has a place.
                            } @else {
                              Up to {{ maxLength }} characters. Other teams in the season see it.
                            }
                          </p>
                          @if (error(); as error) {
                            <div hlmFieldError id="team-name-error">
                              <ng-icon
                                name="lucideCircleAlert"
                                class="mt-0.5 shrink-0 text-base"
                                aria-hidden="true"
                              />
                              <span>{{ error }}</span>
                            </div>
                          }
                        </div>
                      </div>
                      @if (payment() && simulated()) {
                        <app-simulated-payments-notice class="mt-6" />
                      }
                      <button
                        type="submit"
                        data-slot="button"
                        [class]="primaryButton + ' mt-6 w-full'"
                        [class.opacity-50]="!online() && !submitting()"
                        [attr.aria-disabled]="submitting() || !online() ? 'true' : null"
                        [attr.aria-describedby]="
                          payment()?.platformFeeCents === undefined ? null : 'platform-fee'
                        "
                      >
                        @if (submitting()) {
                          <hlm-spinner data-icon="inline-start" />{{ pendingLabel() }}
                        } @else {
                          {{ submitLabel() }}
                        }
                      </button>
                      @if (payment()?.platformFeeCents; as platformFeeCents) {
                        <p id="platform-fee" class="mt-2 text-sm text-muted-foreground">
                          Includes a {{ usd(platformFeeCents) }} platform fee.
                        </p>
                      }
                      <p role="status" class="sr-only">
                        {{ submittingStatus() }}
                      </p>
                    </form>
                  }
                }
              </app-register-card>
            }
          }
        }
      }
    </app-shell>
  `,
})
export class RegisterTeamPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly pageTitle = inject(PageTitle);
  private readonly registerTeam = injectMutation(api.teams.register);
  private readonly openCheckout = injectCheckoutAfterForm();

  protected readonly messages = REGISTER_MESSAGES;
  protected readonly maxLength = MAX_TEAM_NAME_LENGTH;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly usd = formatUsd;
  protected readonly online = injectOnline();
  private readonly now = injectNow();

  private readonly slugs = toSignal(
    inject(ActivatedRoute).paramMap.pipe(
      map((params) => ({
        orgSlug: params.get('orgSlug') ?? '',
        leagueSlug: params.get('leagueSlug') ?? '',
        seasonSlug: params.get('seasonSlug') ?? '',
      })),
    ),
    { requireSync: true },
  );

  protected readonly path = computed(() => {
    const { orgSlug, leagueSlug, seasonSlug } = this.slugs();
    return registerTeamPath(orgSlug, leagueSlug, seasonSlug);
  });
  protected readonly seasonHref = computed(() => {
    const { orgSlug, leagueSlug, seasonSlug } = this.slugs();
    return publicSeasonPath(orgSlug, leagueSlug, seasonSlug);
  });

  protected readonly freeAgentHref = computed(() => {
    const { orgSlug, leagueSlug, seasonSlug } = this.slugs();
    return registerFreeAgentPath(orgSlug, leagueSlug, seasonSlug);
  });

  private readonly sessionKnown = signal(false);

  // Asked signed out as well, so an unknown season shows the not-found view before any sign-in. Signed in, it waits until Convex has
  // accepted the token, so its first answer holds the caller's own team.
  private readonly registration = injectQuery(api.seasons.getForRegistration, () => {
    if (!this.sessionKnown()) return skipToken;
    if (this.auth.signedIn() && !this.auth.convexAuthenticated()) return skipToken;
    return this.slugs();
  });

  protected readonly notSavedBody = injectRegistrationNotSavedBody();

  protected readonly season = computed(() => this.registration.value() ?? null);

  private readonly takesPayments = computed(() => this.season()?.payments === 'available');
  private readonly configured = injectQuery(api.payments.configured, () =>
    this.takesPayments() ? {} : skipToken,
  );
  protected readonly simulated = computed(() => this.configured.value()?.simulated === true);
  protected readonly offlineWithoutAnswer = injectOfflineWithoutAnswer(() =>
    this.takesPayments() ? [this.registration, this.configured] : [this.registration],
  );

  private readonly refusal = linkedSignal<RefusalSource, Refusal | null>({
    source: () => ({ slugs: this.slugs(), payments: this.season()?.payments }),
    computation: (now, before) => {
      if (!before || before.source.slugs !== now.slugs) return null;
      const paymentsResumed =
        before.source.payments === 'unavailable' && now.payments !== 'unavailable';
      return before.value === 'paymentsUnavailable' && paymentsResumed ? null : before.value;
    },
  });
  protected readonly refused = computed(() => this.refusal() !== null);

  private readonly firstState = computed(() =>
    registerTeamState({
      answer: this.sessionKnown() ? this.registration.value() : undefined,
      signedIn: this.auth.signedIn(),
      nowMs: this.now(),
    }),
  );

  /** Signed out, the page stays on its skeleton while it sends the visitor to sign in. */
  protected readonly state = computed<PageState>(() => {
    // The press itself gives the season the caller's team, which must not take the form away while Checkout opens.
    const pressed = this.pressed();
    if (pressed) return pressed;
    if (this.registration.error()) return 'error';
    const state = this.firstState();
    if (state === 'signed-out') return 'loading';
    if (state !== 'form' && state !== 'full') return state;
    if (this.joinedWaitlist()) return 'waitlisted';
    const refusal = this.refusal();
    if (refusal === 'waiting' || refusal === 'closed' || refusal === 'waitlisted') return refusal;
    if (state === 'full') return state;
    if (refusal === 'paymentsUnavailable' || this.season()?.payments === 'unavailable') {
      return 'payments-unavailable';
    }
    // The form waits for the notice above its button, so the button never moves down for it.
    const noticeKnown =
      this.configured.value() !== undefined || this.configured.error() !== undefined;
    return this.takesPayments() && !noticeKnown ? 'loading' : state;
  });

  protected readonly joinsWaitlist = computed(() => this.state() === 'full');

  /** What the press pays; `null` when it pays nothing. */
  protected readonly payment = computed(() => {
    const season = this.season();
    if (!season || !this.takesPayments() || this.joinsWaitlist()) return null;
    return season.teamPayment ?? season.playerPayment ?? null;
  });

  protected readonly waitlistPrice = computed(() => {
    const season = this.season();
    if (!season?.teamPayment || season.payments === 'not_configured') return null;
    return REGISTER_MESSAGES.waitlistPrice(season.teamPayment);
  });

  /** The mutation's answer, shown until the query holds the new entry. */
  private readonly joinedWaitlist = linkedSignal<unknown, WaitlistPlace | null>({
    source: this.slugs,
    computation: () => null,
  });

  protected readonly waitlistPlace = computed<WaitlistPlace | null>(
    () => this.season()?.waitlist ?? this.joinedWaitlist(),
  );

  protected readonly submitLabel = computed(() => {
    if (this.joinsWaitlist()) return 'Join the waitlist';
    const payment = this.payment();
    return payment ? `Register and pay ${formatUsd(payment.amountCents)}` : 'Register team';
  });

  protected readonly pendingLabel = computed(() => {
    if (this.openingCheckout()) return 'Opening checkout…';
    return this.joinsWaitlist() ? 'Joining the waitlist…' : 'Registering team…';
  });

  protected readonly submittingStatus = computed(() => {
    if (!this.submitting()) return '';
    if (this.openingCheckout()) return 'Opening checkout.';
    return this.joinsWaitlist() ? 'Joining the waitlist.' : 'Registering the team.';
  });

  protected readonly closedLine = computed(() => {
    const season = this.season();
    return season ? registrationClosedLine(season) : '';
  });

  private readonly model = signal({ name: '' });
  protected readonly fields = form(this.model, (path) => {
    required(path.name);
  });
  private readonly clientError = computed(() => {
    const checked = checkTeamName(this.model().name);
    return checked.ok ? null : checked.error.message;
  });
  protected readonly shown = new ShownUntilValid(
    () => this.clientError() !== null,
    () => this.fields.name().dirty(),
  );
  private readonly serverError = linkedSignal<string, string | null>({
    source: () => this.model().name,
    computation: () => null,
  });
  protected readonly error = computed(() =>
    this.shown.shown() ? this.clientError() : this.serverError(),
  );

  private readonly pressed = signal<FormState | null>(null);
  protected readonly submitting = computed(() => this.pressed() !== null);
  private readonly openingCheckout = signal(false);
  protected readonly formAlert = signal<FormAlert | null>(null);

  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');
  private readonly formAlertBox = viewChild<AdminAlert | AdminOfflineAlert>('formAlertBox');
  private readonly cardAlert = viewChild<ElementRef<HTMLElement>>('cardAlert');
  private readonly focusCardAlert = signal(false);

  constructor() {
    void this.auth.isSignedIn().then(() => this.sessionKnown.set(true));
    effect(() => {
      if (this.firstState() !== 'signed-out') return;
      void this.router.navigate([SIGN_IN_PATH], {
        queryParams: { returnTo: this.path() },
        replaceUrl: true,
      });
    });
    // The not-found and server-error views set their own title.
    effect(() => {
      const season = this.season();
      if (season) this.pageTitle.set(['Register a team', season.seasonName]);
    });
    effect(() => {
      const alert = this.cardAlert();
      if (!this.focusCardAlert() || !alert) return;
      alert.nativeElement.focus();
      this.focusCardAlert.set(false);
    });
  }

  protected teamHref(teamId: string): string {
    return teamPath(teamId);
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.submitting()) return;
    this.formAlert.set(null);
    const invalid = this.clientError() !== null;
    this.shown.submitted();
    if (invalid) {
      this.focusNameAfterRender();
      return;
    }
    if (!this.online()) {
      this.showAlert('offline');
      return;
    }
    // The button's own words at the press decide whether it pays, whatever the season becomes since.
    const pays = this.payment() !== null;
    const paysTeamPrice = this.season()?.teamPayment != null;
    this.pressed.set(this.joinsWaitlist() ? 'full' : 'form');
    let result: Awaited<ReturnType<typeof this.registerTeam.run>>;
    try {
      result = await this.registerTeam.run({ ...this.slugs(), name: this.model().name });
    } catch (failure) {
      this.pressed.set(null);
      this.showFailure(failure);
      return;
    }
    if (result.status === 'waitlisted') {
      this.pressed.set(null);
      this.joinedWaitlist.set({
        teamName: checkedName(this.model().name),
        position: result.position,
      });
      this.focusCardAlert.set(true);
      return;
    }
    if (pays) {
      this.openingCheckout.set(true);
      const leaving = await this.openCheckout(
        ...(paysTeamPrice ? teamCheckout(result) : captainCheckout(result)),
      );
      if (leaving) return;
      this.openingCheckout.set(false);
      this.pressed.set(null);
      return;
    }
    // A finished one-time form is replaced in history, so Back returns to the season page.
    await this.router.navigateByUrl(teamPath(result.teamId), {
      replaceUrl: true,
      state: { registered: true },
    });
    this.pressed.set(null);
  }

  private showFailure(failure: unknown): void {
    if (failure instanceof ConvexOfflineError) {
      this.showAlert('offline');
      return;
    }
    if (isPaymentRefusal(failure, 'payments_unavailable')) {
      this.refuse('paymentsUnavailable');
      return;
    }
    const data = refusalData(failure);
    const nameRefusal = data && nameRefusalOf(data);
    // The name is taken by the caller's own team when the same press was sent before.
    if (nameRefusal && this.season()?.team) {
      this.refuse('onTeam');
      return;
    }
    if (nameRefusal) {
      this.serverError.set(nameRefusal.message);
      this.focusNameAfterRender();
      return;
    }
    const code = data?.['code'];
    if (code === 'registrationClosed') {
      this.refuse('closed');
      return;
    }
    if (code === 'onWaitlist') {
      this.joinedWaitlist.set(waitlistPlaceOf(failure));
      this.refuse('waitlisted');
      return;
    }
    if (code === 'waitingFreeAgent') {
      this.refuse('waiting');
      return;
    }
    if (code === 'alreadyOnTeam' || code === 'alreadyOnAnotherTeam') {
      this.refuse('onTeam');
      return;
    }
    this.showAlert('failed');
  }

  /** The query answers with the caller's team or the closed season soon after; the card's alert takes focus once it shows. */
  private refuse(refusal: Refusal): void {
    this.refusal.set(refusal);
    this.focusCardAlert.set(true);
  }

  private showAlert(alert: FormAlert): void {
    this.formAlert.set(alert);
    afterNextRender(() => this.formAlertBox()?.focus(), { injector: this.injector });
  }

  private focusNameAfterRender(): void {
    afterNextRender(() => this.nameInput()?.nativeElement.focus(), { injector: this.injector });
  }
}
