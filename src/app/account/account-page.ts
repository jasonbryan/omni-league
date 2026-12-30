import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  untracked,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { seasonPhase } from '../../../convex/lib/registration';
import { AuthService } from '../core/auth/auth.service';
import { api, injectQuery, skipToken } from '../core/data/convex';
import { injectNow } from '../core/now';
import { PageTitle } from '../core/page-title';
import { NotSavedView } from '../offline/not-saved-view';
import { injectOfflineWithoutAnswer } from '../offline/offline-without-answer';
import { AdminAlert } from '../organizations/admin/admin-alert';
import { injectCheckoutReturn } from '../payments/checkout-return';
import { Shell } from '../shell';
import { greeting } from './greeting';
import { coachedPrograms, HomeCoaching } from './home-coaching';
import { HomeShape, type HomeShapeKind } from './home-shape';
import { owesRefund } from './home-free-agent-payment';
import { HomeFreeAgents } from './home-free-agents';
import { HomeNewUser } from './home-new-user';
import { homeProgramCards } from './home-program-cards';
import { HomeNextStep } from './home-next-step';
import { HomeNotifications } from './home-notifications';
import { HomePrograms } from './home-programs';
import { HomeRunALeague } from './home-run-a-league';
import { HomeSkeleton } from './home-skeleton';
import { HomeTeamCards } from './home-team-cards';
import { nextStep } from './next-step';

const HOME_PATH = '/app';

@Component({
  selector: 'app-account-page',
  imports: [
    AdminAlert,
    HomeCoaching,
    HomeFreeAgents,
    HomeNewUser,
    HomeNextStep,
    HomeNotifications,
    HomePrograms,
    HomeRunALeague,
    HomeSkeleton,
    HomeTeamCards,
    NotSavedView,
    Shell,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-shell>
      @if (offlineWithoutAnswer()) {
        <app-not-saved-view body="signedIn" [retryHref]="homePath" />
      } @else {
        <div class="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8">
          <h1 class="text-2xl font-semibold tracking-tight wrap-anywhere md:text-3xl">
            {{ heading() }}
          </h1>
          <p class="mt-1 text-muted-foreground">{{ subtitle() }}</p>
          @switch (state()) {
            @case ('loading') {
              <app-home-skeleton [shape]="skeletonShape" />
            }
            @case ('failed') {
              <app-admin-alert
                class="mt-6 md:mt-8"
                kind="error"
                title="Your teams and registrations could not be loaded."
                description="Check your connection."
                ><a [href]="homePath">Try again</a></app-admin-alert
              >
              <app-home-notifications />
            }
            @case ('new') {
              @if (coached().length > 0) {
                <app-home-coaching [programs]="coached()" />
              }
              <app-home-new-user [canRunLeague]="canRunLeague()" />
              <app-home-notifications />
            }
            @default {
              @if (step(); as step) {
                <app-home-next-step [step]="step" />
              }
              @if (coached().length > 0) {
                <app-home-coaching [programs]="coached()" />
              }
              @if (teams().length > 0) {
                <app-home-team-cards [teams]="teams()" />
              }
              @if (freeAgents().length > 0) {
                <app-home-free-agents
                  [registrations]="freeAgents()"
                  [now]="now()"
                  [simulated]="simulated() && freeAgentsShowPayment()"
                  [returned]="returned"
                />
              }
              @if (programs().length > 0) {
                <app-home-programs
                  [cards]="programs()"
                  [simulated]="simulated() && !freeAgentsShowPayment()"
                  [returned]="returned"
                />
              }
              <app-home-notifications />
              @if (canRunLeague()) {
                <app-home-run-a-league />
              }
            }
          }
        </div>
      }
    </app-shell>
  `,
})
export class AccountPage {
  private readonly auth = inject(AuthService);
  private readonly homeShape = inject(HomeShape);
  protected readonly now = injectNow();

  private readonly me = injectQuery(api.users.me, () =>
    this.auth.convexAuthenticated() ? {} : skipToken,
  );
  private readonly mine = injectQuery(api.teams.listMine, () =>
    this.auth.convexAuthenticated() ? {} : skipToken,
  );
  private readonly waiting = injectQuery(api.freeAgents.listMine, () =>
    this.auth.convexAuthenticated() ? {} : skipToken,
  );
  private readonly camps = injectQuery(api.campRegistrations.listMine, () =>
    this.auth.convexAuthenticated() ? {} : skipToken,
  );
  private readonly trainings = injectQuery(api.trainingRegistrations.listMine, () =>
    this.auth.convexAuthenticated() ? {} : skipToken,
  );
  private readonly organizations = injectQuery(api.organizations.listMine, () =>
    this.auth.convexAuthenticated() ? {} : skipToken,
  );
  private readonly payments = injectQuery(api.payments.configured, () =>
    this.auth.convexAuthenticated() ? {} : skipToken,
  );

  protected readonly homePath = HOME_PATH;
  // `users.me` drives only the greeting, so Home does not wait on it.
  protected readonly offlineWithoutAnswer = injectOfflineWithoutAnswer(() => [
    this.mine,
    this.waiting,
    this.camps,
    this.trainings,
    this.organizations,
    ...(this.showsPayment() ? [this.payments] : []),
  ]);
  protected readonly heading = computed(() => greeting(this.me.value()?.name));
  protected readonly teams = computed(() => this.mine.value() ?? []);
  protected readonly freeAgents = computed(() =>
    (this.waiting.value() ?? []).filter(
      (registration) =>
        owesRefund(registration.payment) ||
        seasonPhase(
          {
            startDate: registration.seasonStartDate,
            endDate: registration.seasonEndDate,
            registrationDeadline: registration.registrationDeadline,
          },
          this.now(),
        ) !== 'ended',
    ),
  );
  protected readonly programs = computed(() =>
    homeProgramCards(this.camps.value() ?? [], this.trainings.value() ?? [], this.now()),
  );
  protected readonly coached = computed(() => coachedPrograms(this.organizations.value() ?? []));
  protected readonly freeAgentsShowPayment = computed(() =>
    this.freeAgents().some(({ payment }) => payment !== undefined),
  );
  private readonly showsPayment = computed(
    () => this.freeAgentsShowPayment() || this.programs().some(({ payment }) => payment !== null),
  );
  protected readonly simulated = computed(
    () => this.showsPayment() && this.payments.value()?.simulated === true,
  );
  protected readonly step = computed(() => nextStep(this.teams(), this.now()));
  /** Unknown while the list loads or fails, so "Run a league?" is never offered to someone who may already run one. */
  protected readonly canRunLeague = computed(() => this.organizations.value()?.length === 0);

  protected readonly state = computed<'loading' | 'failed' | 'new' | 'ready'>(() => {
    if (
      this.mine.error() !== undefined ||
      this.waiting.error() !== undefined ||
      this.camps.error() !== undefined ||
      this.trainings.error() !== undefined
    ) {
      return 'failed';
    }
    const organizationsPending =
      this.organizations.value() === undefined && this.organizations.error() === undefined;
    // The cards wait for the notice above them, so they never move down for it.
    const noticePending =
      this.showsPayment() &&
      this.payments.value() === undefined &&
      this.payments.error() === undefined;
    if (
      this.mine.value() === undefined ||
      this.waiting.value() === undefined ||
      this.camps.value() === undefined ||
      this.trainings.value() === undefined ||
      organizationsPending ||
      noticePending
    ) {
      return 'loading';
    }
    const empty =
      this.teams().length === 0 && this.freeAgents().length === 0 && this.programs().length === 0;
    return empty ? 'new' : 'ready';
  });
  protected readonly returned = injectCheckoutReturn(
    ['registrationPayment', 'registration', 'freeAgentPayment', 'freeAgent'],
    () => this.state() === 'ready' || this.state() === 'new',
  );
  // Read once: a change that settles while the skeleton shows would otherwise redraw it and move the page.
  protected readonly skeletonShape = untracked(this.homeShape.current) ?? 'list';
  private readonly loadedShape = computed<HomeShapeKind | null>(() => {
    const state = this.state();
    if (state === 'new') return 'new';
    if (state === 'ready') return this.step() ? 'nextStep' : 'list';
    return null;
  });
  // The new-user subtitle wraps to two lines at 360px, so the loading card stands where the loaded one will.
  private readonly newUserHome = computed(
    () => this.state() === 'new' || (this.state() === 'loading' && this.skeletonShape === 'new'),
  );
  protected readonly subtitle = computed(() =>
    this.newUserHome()
      ? 'Your teams and registrations will show here.'
      : 'Your teams and registrations.',
  );

  constructor() {
    const pageTitle = inject(PageTitle);
    const [routeTitle] = (inject(ActivatedRoute).snapshot.title ?? '').split(' | ');
    let viewShown = false;
    // The view sets its own title, and the route's title is applied only on navigation.
    effect(() => {
      const shown = this.offlineWithoutAnswer();
      if (viewShown && !shown && routeTitle) pageTitle.set([routeTitle]);
      viewShown = shown;
    });
    inject(DestroyRef).onDestroy(() => {
      const shape = untracked(this.loadedShape);
      if (shape) this.homeShape.record(shape);
    });
  }
}
