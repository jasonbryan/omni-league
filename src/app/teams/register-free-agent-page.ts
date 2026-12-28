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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideArrowLeft,
  lucideArrowRight,
  lucideCalendarX,
  lucideCircleAlert,
  lucideHourglass,
  lucideListOrdered,
  lucideUser,
  lucideUsers,
} from '@ng-icons/lucide';
import { ConvexError } from 'convex/values';
import { map } from 'rxjs';
import { isPaymentRefusal } from '../../../convex/lib/paymentRefusal';
import { formatUsd } from '../../../convex/lib/price';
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
import { injectNow } from '../core/now';
import { NotFoundView } from '../not-found/not-found-view';
import { injectRegistrationNotSavedBody } from '../offline/not-saved-body';
import { NotSavedView } from '../offline/not-saved-view';
import { injectOfflineWithoutAnswer } from '../offline/offline-without-answer';
import { AdminAlert } from '../organizations/admin/admin-alert';
import { AdminOfflineAlert } from '../organizations/admin/admin-offline-alert';
import { formatDay } from '../organizations/admin/format-day';
import { publicSeasonPath } from '../organizations/public-league/public-league-path';
import { injectCheckoutAfterForm } from '../payments/checkout-after-form';
import { NOT_OPENED } from '../payments/checkout-return';
import { SimulatedPaymentsNotice } from '../payments/simulated-payments-notice';
import { ServerErrorView } from '../server-error/server-error-view';
import { Shell } from '../shell';
import { HlmAlertImports } from '../ui/alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../ui/button/button-classes';
import { HlmSpinner } from '../ui/spinner';
import { RegisterCard, RegisterSkeleton } from './register-card';
import { injectRegisterPayments, registerRefusal } from './register-payments';
import {
  registerTeamState,
  registrationClosedLine,
  type RegisterTeamState,
} from './register-team-state';
import { registerFreeAgentPath, registerTeamPath, teamPath } from './team-paths';
import { type WaitlistPlace, waitlistPlaceOf } from './waitlist-place';
import { PageTitle } from '../core/page-title';

const HOME_PATH = '/app';

export const FREE_AGENT_MESSAGES = {
  failedTitle: 'You could not be registered.',
  failedDescription: 'Check your connection and try again.',
  offlineDescription: "You're not registered yet. Try again when you're connected.",
  waitingTitle: 'You’re registered as a free agent.',
  waitingDescription:
    'An organizer will place you on a team. It will then appear under Your teams.',
  waitingUnpaidDescription: 'Payment due. An organizer can place you on a team once you’ve paid.',
  payLink: 'Pay on Home',
  payNow: (organization: string) =>
    `You pay the player price now. An organizer then places you on a team. If you're never placed, ${organization} refunds you.`,
  paymentsUnavailable: (organization: string) =>
    `${organization} isn't taking payments right now, so you can't register as a free agent.`,
  onTeamTitle: (team: string) => `You’re on ${team} in this season.`,
  onTeamDescription:
    'Each person plays on one team per season, so there’s no need to register as a free agent.',
  waitlistedTitle: (team: string, position: number) =>
    `You’re on the waitlist with ${team}, position ${position}.`,
  waitlistedDescription:
    'While your team waits, you can’t also register as a free agent in this season.',
  waitlistedLink: 'See your waitlist place',
  closedTitle: 'Registration for this season is closed.',
  closedInvite: 'To play on a team that has already registered, ask its captain for an invite.',
} as const;

/** What the page shows after a refused submit, before the query catches up. */
type Refusal = 'closed' | 'onTeam' | 'waiting' | 'waitlisted';

type PageState = RegisterTeamState | 'payments-unavailable' | 'error';

type FormAlert = 'offline' | 'failed';

function refusalOf(failure: unknown): Refusal | null {
  if (!(failure instanceof ConvexError)) return null;
  const data: unknown = failure.data;
  const code = typeof data === 'object' && data !== null ? (data as { code?: unknown }).code : null;
  switch (code) {
    case 'registrationClosed':
      return 'closed';
    case 'alreadyOnTeam':
    case 'alreadyOnAnotherTeam':
      return 'onTeam';
    case 'alreadyFreeAgent':
      return 'waiting';
    case 'onWaitlist':
      return 'waitlisted';
    default:
      return null;
  }
}

@Component({
  selector: 'app-register-free-agent-page',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    HlmAlertImports,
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
      lucideUser,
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
            <app-register-skeleton />
          }
          @default {
            @if (season(); as season) {
              <app-register-card
                [season]="season"
                kicker="Register as a free agent"
                [seasonHref]="seasonHref()"
              >
                @switch (state()) {
                  @case ('on-team') {
                    @if (season.team; as team) {
                      <div
                        #cardAlert
                        hlmAlert
                        [attr.role]="refusal() ? 'alert' : 'status'"
                        tabindex="-1"
                        class="outline-offset-2 focus:outline-2 focus:outline-ring"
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
                  @case ('waitlisted') {
                    @if (waitlistPlace(); as waitlist) {
                      <div
                        #cardAlert
                        hlmAlert
                        [attr.role]="refusal() ? 'alert' : 'status'"
                        tabindex="-1"
                        class="outline-offset-2 focus:outline-2 focus:outline-ring"
                      >
                        <ng-icon name="lucideListOrdered" aria-hidden="true" />
                        <div hlmAlertTitle>
                          {{ messages.waitlistedTitle(waitlist.teamName, waitlist.position) }}
                        </div>
                        <div hlmAlertDescription>
                          {{ messages.waitlistedDescription }}
                        </div>
                      </div>
                      <a
                        [routerLink]="teamRouteHref()"
                        data-slot="button"
                        [class]="outlineButton + ' mt-4 w-full'"
                        ><ng-icon
                          name="lucideListOrdered"
                          data-icon="inline-start"
                          aria-hidden="true"
                        />{{ messages.waitlistedLink }}</a
                      >
                    }
                  }
                  @case ('waiting') {
                    <div
                      #cardAlert
                      hlmAlert
                      role="status"
                      tabindex="-1"
                      class="outline-offset-2 focus:outline-2 focus:outline-ring"
                    >
                      <ng-icon name="lucideHourglass" aria-hidden="true" />
                      <div hlmAlertTitle>
                        {{ messages.waitingTitle }}
                      </div>
                      <div hlmAlertDescription>
                        {{ waitingLine() }}
                      </div>
                    </div>
                    @if (paymentDue()) {
                      <a
                        [routerLink]="homePath"
                        data-slot="button"
                        [class]="primaryButton + ' mt-4 w-full'"
                        >{{ messages.payLink
                        }}<ng-icon
                          name="lucideArrowRight"
                          data-icon="inline-end"
                          aria-hidden="true"
                      /></a>
                    }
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
                      [attr.role]="refusal() ? 'alert' : 'status'"
                      tabindex="-1"
                      class="outline-offset-2 focus:outline-2 focus:outline-ring"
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
                  @case ('closed') {
                    <div
                      #cardAlert
                      hlmAlert
                      [attr.role]="refusal() ? 'alert' : 'status'"
                      tabindex="-1"
                      class="outline-offset-2 focus:outline-2 focus:outline-ring"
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
                  @default {
                    <form novalidate aria-labelledby="register-heading" (submit)="submit($event)">
                      @if (formAlert(); as alert) {
                        @if (alert === 'offline') {
                          <app-admin-offline-alert
                            #formAlertBox
                            [description]="messages.offlineDescription"
                            class="mb-4"
                          />
                        } @else {
                          <app-admin-alert
                            #formAlertBox
                            kind="error"
                            [title]="messages.failedTitle"
                            [description]="messages.failedDescription"
                            class="mb-4"
                          />
                        }
                      }
                      <p class="text-sm text-muted-foreground">
                        @if (payment()) {
                          {{ messages.payNow(season.organizationName) }}
                        } @else {
                          You register on your own, and an organizer places you on a team that needs
                          players. You&rsquo;re not on a roster, and owe nothing, until then.
                        }
                      </p>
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
                          <hlm-spinner data-icon="inline-start" />{{
                            openingCheckout() ? 'Opening checkout…' : 'Registering…'
                          }}
                        } @else if (payment(); as payment) {
                          Register and pay {{ usd(payment.amountCents) }}
                        } @else {
                          <ng-icon
                            name="lucideUser"
                            data-icon="inline-start"
                            aria-hidden="true"
                          />Register as a free agent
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
export class RegisterFreeAgentPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly pageTitle = inject(PageTitle);
  private readonly register = injectMutation(api.freeAgents.register);
  private readonly openCheckout = injectCheckoutAfterForm();

  protected readonly messages = FREE_AGENT_MESSAGES;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly homePath = HOME_PATH;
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
    return registerFreeAgentPath(orgSlug, leagueSlug, seasonSlug);
  });
  protected readonly seasonHref = computed(() => {
    const { orgSlug, leagueSlug, seasonSlug } = this.slugs();
    return publicSeasonPath(orgSlug, leagueSlug, seasonSlug);
  });

  protected readonly teamRouteHref = computed(() => {
    const { orgSlug, leagueSlug, seasonSlug } = this.slugs();
    return registerTeamPath(orgSlug, leagueSlug, seasonSlug);
  });

  private readonly sessionKnown = signal(false);

  // Asked signed out as well, so an unknown season shows the not-found view before any sign-in. Signed in, it waits until Convex has
  // accepted the token, so its first answer holds the caller's own team and registration.
  private readonly registration = injectQuery(api.seasons.getForRegistration, () => {
    if (!this.sessionKnown()) return skipToken;
    if (this.auth.signedIn() && !this.auth.convexAuthenticated()) return skipToken;
    return this.slugs();
  });

  protected readonly notSavedBody = injectRegistrationNotSavedBody();

  protected readonly season = computed(() => this.registration.value() ?? null);

  /** Only a free agent's own payment matters here, so a season with a team price alone never asks for it. */
  private readonly availability = computed(() => {
    const season = this.season();
    return season?.freeAgentPayment ? season.payments : null;
  });
  private readonly payments = injectRegisterPayments(this.availability);
  protected readonly simulated = this.payments.simulated;
  protected readonly offlineWithoutAnswer = injectOfflineWithoutAnswer(() =>
    this.payments.available() ? [this.registration, this.payments.configured] : [this.registration],
  );
  /** What the press pays; `null` when it pays nothing. */
  protected readonly payment = computed(() =>
    this.payments.available() ? (this.season()?.freeAgentPayment ?? null) : null,
  );

  protected readonly refusal = registerRefusal<Refusal>(this.slugs, this.availability);
  /** The refusal's place, shown until the query holds the caller's waiting entry. */
  private readonly refusedPlace = linkedSignal<unknown, WaitlistPlace | null>({
    source: this.slugs,
    computation: () => null,
  });
  protected readonly waitlistPlace = computed(() => this.season()?.waitlist ?? this.refusedPlace());
  /** The time `register` answered, shown until the query holds the new row. */
  private readonly registeredAt = linkedSignal<unknown, number | null>({
    source: this.slugs,
    computation: () => null,
  });

  private readonly firstState = computed(() =>
    registerTeamState({
      answer: this.sessionKnown() ? this.registration.value() : undefined,
      signedIn: this.auth.signedIn(),
      nowMs: this.now(),
    }),
  );

  /** Signed out, the page stays on its skeleton while it sends the visitor to sign in. */
  protected readonly state = computed<PageState>(() => {
    // The press itself makes the caller wait, which must not take the form away while Checkout opens.
    if (this.submitting()) return 'form';
    if (this.registration.error()) return 'error';
    const first = this.firstState();
    const state = first === 'full' ? 'form' : first;
    if (state === 'signed-out') return 'loading';
    if (state !== 'form') return state;
    if (this.refusal() === 'waitlisted') return 'waitlisted';
    if (this.registeredAt() !== null || this.refusal() === 'waiting') return 'waiting';
    if (this.refusal() === 'closed') return 'closed';
    if (this.refusal() === 'paymentsUnavailable' || this.availability() === 'unavailable') {
      return 'payments-unavailable';
    }
    return this.payments.noticePending() ? 'loading' : state;
  });

  protected readonly paymentDue = computed(() => this.season()?.freeAgent?.paymentDue === true);
  protected readonly waitingLine = computed(() => {
    const registeredAt = this.season()?.freeAgent?.registeredAt ?? this.registeredAt();
    const { waitingDescription, waitingUnpaidDescription } = FREE_AGENT_MESSAGES;
    const description = this.paymentDue() ? waitingUnpaidDescription : waitingDescription;
    return registeredAt === null
      ? description
      : `${description} Registered ${formatDay(registeredAt)}.`;
  });
  protected readonly closedLine = computed(() => {
    const season = this.season();
    return season ? `${registrationClosedLine(season)} ${FREE_AGENT_MESSAGES.closedInvite}` : '';
  });

  protected readonly submitting = signal(false);
  protected readonly openingCheckout = signal(false);
  protected readonly submittingStatus = computed(() => {
    if (!this.submitting()) return '';
    return this.openingCheckout() ? 'Opening checkout.' : 'Registering you as a free agent.';
  });
  protected readonly formAlert = signal<FormAlert | null>(null);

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
      if (season) {
        this.pageTitle.set(['Register as a free agent', season.seasonName]);
      }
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
    if (!this.online()) {
      this.showAlert('offline');
      return;
    }
    // The button's own words at the press decide whether it pays, whatever the season becomes since.
    const pays = this.payment() !== null;
    this.submitting.set(true);
    let registered: Awaited<ReturnType<typeof this.register.run>>;
    try {
      registered = await this.register.run(this.slugs());
    } catch (failure) {
      this.submitting.set(false);
      this.showFailure(failure);
      return;
    }
    if (!pays) {
      this.registeredAt.set(registered.registeredAt);
      this.focusCardAlert.set(true);
      this.submitting.set(false);
      return;
    }
    const { freeAgentId } = registered;
    this.openingCheckout.set(true);
    const leaving = await this.openCheckout(
      { kind: 'free_agent', freeAgentId },
      `${HOME_PATH}?freeAgentPayment=${NOT_OPENED}&freeAgent=${freeAgentId}`,
    );
    if (leaving) return;
    this.openingCheckout.set(false);
    this.submitting.set(false);
  }

  private showFailure(failure: unknown): void {
    if (failure instanceof ConvexOfflineError) {
      this.showAlert('offline');
      return;
    }
    if (isPaymentRefusal(failure, 'payments_unavailable')) {
      this.refusal.set('paymentsUnavailable');
      this.focusCardAlert.set(true);
      return;
    }
    const refusal = refusalOf(failure);
    if (!refusal) {
      this.showAlert('failed');
      return;
    }
    // The query answers with the caller's row, team, or the closed season soon after; the card's alert takes focus once it shows.
    if (refusal === 'waitlisted') this.refusedPlace.set(waitlistPlaceOf(failure));
    this.refusal.set(refusal);
    this.focusCardAlert.set(true);
  }

  private showAlert(alert: FormAlert): void {
    this.formAlert.set(alert);
    afterNextRender(() => this.formAlertBox()?.focus(), { injector: this.injector });
  }
}
