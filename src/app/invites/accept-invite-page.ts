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
import { Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCheck,
  lucideCircleCheck,
  lucideHouse,
  lucideLink2Off,
  lucideLogOut,
  lucideMailOpen,
} from '@ng-icons/lucide';
import { ConvexError } from 'convex/values';
import type { AcceptRefusal } from '../../../convex/invites';
import { isOrganizationWide } from '../../../convex/lib/permissions';
import type { Role } from '../../../convex/lib/roles';
import { AuthService } from '../core/auth/auth.service';
import {
  api,
  ConvexOfflineError,
  injectMutation,
  injectOnline,
  injectQuery,
  skipToken,
} from '../core/data/convex';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../organizations/admin/button-classes';
import { formatDay } from '../organizations/admin/format-day';
import { ServerErrorView } from '../server-error/server-error-view';
import { PageLoadStatus } from '../public-layout/page-load-status';
import { injectPageLoadWait } from '../public-layout/page-load-wait';
import { PublicLayout } from '../public-layout/public-layout';
import { ACCEPT_INVITE_PATH } from './capture-invite-token';
import { InviteAlert } from './invite-alert';
import { InviteOfflineAlert } from './invite-offline-alert';
import type { AlertTexts } from '../organizations/admin/alert-text';
import type { PlacesProgramType } from '../organizations/admin/program-nouns';
import { seasonLabel } from '../organizations/season-label';
import { ROLE_LABEL, ROLE_WITH_ARTICLE } from '../organizations/staff-roles';
import { HlmCard } from '../ui/card';
import { HlmSpinner } from '../ui/spinner';
import { InviteTokenStore } from './invite-token-store';
import { HlmSkeleton } from '../ui/skeleton';
import { PageTitle } from '../core/page-title';

interface InviteSummary {
  organizationName: string;
  role: Role;
  leagueNames: string[];
  seasons?: { name: string; leagueName: string }[] | undefined;
  tournamentNames?: string[] | undefined;
  campNames?: string[] | undefined;
  trainingNames?: string[] | undefined;
  coaches?: { type: PlacesProgramType; name: string }[] | undefined;
  expiresAt?: number;
}

/** The slugs are optional so an answer from a backend one release behind still shows the page (the link then goes to `/app`). */
interface AcceptedInvite extends InviteSummary {
  organizationSlug?: string;
  leagues?: { name: string; slug: string }[];
  seasons?: { name: string; leagueName: string; slug: string; leagueSlug: string }[] | undefined;
  tournaments?: { name: string; slug: string }[] | undefined;
  camps?: { name: string; slug: string }[] | undefined;
  trainings?: { name: string; slug: string }[] | undefined;
  coaches?: { type: PlacesProgramType; name: string; slug: string }[] | undefined;
}

type View = 'checking' | 'loadFailed' | 'invalid' | 'signedOut' | 'ready' | 'accepted';

type Refusal = 'emailMismatch' | 'alreadyMember' | 'failed' | 'offline';

const REFUSALS = {
  emailMismatch: {
    title: 'This invite was sent to a different email address.',
    description: 'Sign in with that address to accept it.',
  },
  failed: {
    title: 'The invite could not be accepted.',
    description: 'Check your connection and try again.',
  },
  offline: {
    description: "The invite is still waiting. Try again when you're connected.",
  },
} as const satisfies AlertTexts<Exclude<Refusal, 'alreadyMember'>>;

const LIST = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' });

const namesOf = (programs: readonly { name: string }[] = []) =>
  LIST.format(programs.map(({ name }) => name));

interface RunCounts {
  leagues: number;
  seasons: number;
  tournaments: number;
  camps: number;
  trainings: number;
}

function runsWhat({ leagues, seasons, tournaments, camps, trainings }: RunCounts): string {
  const kinds = [
    { count: leagues, one: 'a league', many: 'leagues' },
    { count: seasons, one: 'a season', many: 'seasons' },
    { count: tournaments, one: 'a tournament', many: 'tournaments' },
    { count: camps, one: 'a camp', many: 'camps' },
    { count: trainings, one: 'a training program', many: 'training programs' },
  ].filter(({ count }) => count > 0);
  const [only] = kinds;
  if (kinds.length === 1 && only) return only.count > 1 ? only.many : only.one;
  return LIST.format(kinds.map(({ many }) => many)) || 'a league';
}

interface Place {
  name: string;
  link: string[];
}

/** Every page the invite opened, once each: a person can both manage and coach a camp. */
function placesOf(invite: AcceptedInvite, organization: string[]): Place[] {
  const { leagues, seasons, tournaments, camps, trainings, coaches } = invite;
  const place = (section: string) => (one: { name: string; slug: string }) => ({
    name: one.name,
    link: [...organization, section, one.slug],
  });
  const places = [
    ...(leagues ?? []).map(place('leagues')),
    ...(seasons ?? []).map(({ name, slug, leagueSlug }) => ({
      name,
      link: [...organization, 'leagues', leagueSlug, 'seasons', slug],
    })),
    ...(tournaments ?? []).map(place('tournaments')),
    ...(camps ?? []).map(place('camps')),
    ...(trainings ?? []).map(place('training')),
    ...(coaches ?? []).map((one) => place(one.type === 'camp' ? 'camps' : 'training')(one)),
  ];
  return [...new Map(places.map((one) => [one.link.join('/'), one])).values()];
}

function refusalCode(failure: unknown): AcceptRefusal | null {
  if (!(failure instanceof ConvexError)) return null;
  const data: unknown = failure.data;
  const code = typeof data === 'object' && data !== null ? (data as { code?: unknown }).code : null;
  return code === 'invalid' || code === 'emailMismatch' || code === 'alreadyMember' ? code : null;
}

/**
 * `captureInviteToken` has already moved the token into `sessionStorage` and taken it out of the URL, so it is in no `returnTo`, address bar, or request URL.
 * The page sends it only as the argument of `invites.getByToken` and `invites.accept`.
 */
@Component({
  selector: 'app-accept-invite-page',
  imports: [
    HlmCard,
    HlmSkeleton,
    HlmSpinner,
    InviteAlert,
    InviteOfflineAlert,
    NgIcon,
    PageLoadStatus,
    RouterLink,
    ServerErrorView,
    PublicLayout,
  ],
  providers: [
    provideIcons({
      lucideCheck,
      lucideCircleCheck,
      lucideHouse,
      lucideLink2Off,
      lucideLogOut,
      lucideMailOpen,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-public-layout>
      @if (view() === 'loadFailed') {
        <app-server-error-view [retryHref]="path" />
      } @else {
        <div class="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-16">
          @switch (view()) {
            @case ('checking') {
              <div
                data-testid="invite-skeleton"
                data-page-loading
                hlmCard
                size="bare"
                class="mx-auto w-full max-w-md overflow-hidden"
              >
                <p role="status" class="sr-only">Checking your invite…</p>
                <div class="px-5 pt-6 md:px-8 md:pt-8">
                  <div
                    hlmSkeleton
                    data-skeleton="icon"
                    aria-hidden="true"
                    class="size-10 rounded-lg"
                  ></div>
                  <div hlmSkeleton aria-hidden="true" class="mt-4 h-5 w-20 rounded-md"></div>
                  <div
                    hlmSkeleton
                    data-skeleton="heading"
                    aria-hidden="true"
                    class="mt-1 h-8 w-64 max-w-full rounded-md"
                  ></div>
                  <div hlmSkeleton aria-hidden="true" class="mt-2 h-5 w-full rounded-md"></div>
                </div>
                <div
                  aria-hidden="true"
                  class="mx-5 mt-5 divide-y divide-border rounded-lg border border-border md:mx-8"
                >
                  @for (row of skeletonRows; track row) {
                    <div class="flex justify-between gap-x-4 px-3 py-2.5">
                      <div hlmSkeleton data-skeleton="row" class="h-5 w-24 rounded-md"></div>
                      <div hlmSkeleton class="h-5 w-32 rounded-md"></div>
                    </div>
                  }
                </div>
                <div aria-hidden="true" class="px-5 pt-5 pb-6 md:px-8 md:pb-8">
                  <div hlmSkeleton class="h-5 w-40 rounded-md"></div>
                  <div
                    hlmSkeleton
                    data-skeleton="button"
                    aria-hidden="true"
                    class="mt-4 h-9 w-full rounded-lg"
                  ></div>
                </div>
              </div>
            }
            @case ('invalid') {
              <div
                hlmCard
                size="bare"
                class="mx-auto flex max-w-lg flex-col items-center px-6 py-10 text-center md:py-12"
              >
                <span
                  class="flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground"
                >
                  <ng-icon name="lucideLink2Off" class="text-2xl" aria-hidden="true" />
                </span>
                <h1 class="mt-6 text-2xl font-semibold tracking-tight text-balance md:text-3xl">
                  This invite link can’t be used
                </h1>
                <p class="mt-3 text-balance text-muted-foreground">
                  It may have expired, been revoked, or already been accepted. Ask the person who
                  invited you for a new link.
                </p>
                <a routerLink="/" data-slot="button" [class]="primaryButton + ' mt-8'"
                  ><ng-icon name="lucideHouse" data-icon="inline-start" aria-hidden="true" />Go to
                  the home page</a
                >
              </div>
            }
            @case ('accepted') {
              <div
                hlmCard
                size="bare"
                class="mx-auto flex max-w-lg flex-col items-center px-6 py-10 text-center md:py-12"
              >
                <span
                  class="flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground"
                >
                  <ng-icon name="lucideCircleCheck" class="text-2xl" aria-hidden="true" />
                </span>
                <h1
                  #heading
                  tabindex="-1"
                  class="mt-6 rounded-md text-2xl font-semibold tracking-tight text-balance md:text-3xl focus:outline-2 focus:outline-offset-2 focus:outline-ring"
                >
                  You’re on the staff of {{ accepted()?.organizationName }}
                </h1>
                <p class="mt-3 text-balance text-muted-foreground">{{ acceptedLine() }}</p>
                <a
                  [routerLink]="destination().link"
                  data-slot="button"
                  [class]="primaryButton + ' mt-8'"
                  >{{ destination().label }}</a
                >
              </div>
            }
            @default {
              @if (summary(); as invite) {
                <div hlmCard size="bare" class="mx-auto w-full max-w-md overflow-hidden">
                  <div class="px-5 pt-6 md:px-8 md:pt-8">
                    <span
                      class="flex size-10 items-center justify-center rounded-lg bg-accent text-accent-foreground"
                    >
                      <ng-icon name="lucideMailOpen" class="text-xl" aria-hidden="true" />
                    </span>
                    <p class="mt-4 text-sm font-medium text-muted-foreground">Staff invite</p>
                    <h1 class="mt-1 text-2xl font-semibold tracking-tight text-balance">
                      Join {{ invite.organizationName }}
                    </h1>
                    <p class="mt-2 text-sm text-muted-foreground">{{ lead() }}</p>
                  </div>
                  <dl
                    class="mx-5 mt-5 divide-y divide-border rounded-lg border border-border text-sm md:mx-8"
                  >
                    <div class="flex flex-wrap justify-between gap-x-4 gap-y-0.5 px-3 py-2.5">
                      <dt class="text-muted-foreground">Organization</dt>
                      <dd class="font-medium sm:text-end">{{ invite.organizationName }}</dd>
                    </div>
                    <div class="flex flex-wrap justify-between gap-x-4 gap-y-0.5 px-3 py-2.5">
                      <dt class="text-muted-foreground">Role</dt>
                      <dd class="font-medium sm:text-end">{{ roleName() }}</dd>
                    </div>
                    @if (invite.leagueNames.length > 0) {
                      <div class="flex flex-wrap justify-between gap-x-4 gap-y-0.5 px-3 py-2.5">
                        <dt class="text-muted-foreground">
                          {{ invite.leagueNames.length === 1 ? 'League' : 'Leagues' }}
                        </dt>
                        <dd class="font-medium sm:text-end">{{ leagueList() }}</dd>
                      </div>
                    }
                    @if (seasonNames().length > 0) {
                      <div class="flex flex-wrap justify-between gap-x-4 gap-y-0.5 px-3 py-2.5">
                        <dt class="text-muted-foreground">
                          {{ seasonNames().length === 1 ? 'Season' : 'Seasons' }}
                        </dt>
                        <dd class="font-medium sm:text-end">{{ seasonList() }}</dd>
                      </div>
                    }
                    @if (tournamentNames().length > 0) {
                      <div class="flex flex-wrap justify-between gap-x-4 gap-y-0.5 px-3 py-2.5">
                        <dt class="text-muted-foreground">
                          {{ tournamentNames().length === 1 ? 'Tournament' : 'Tournaments' }}
                        </dt>
                        <dd class="font-medium sm:text-end">{{ tournamentList() }}</dd>
                      </div>
                    }
                    @if (campNames().length > 0) {
                      <div class="flex flex-wrap justify-between gap-x-4 gap-y-0.5 px-3 py-2.5">
                        <dt class="text-muted-foreground">
                          {{ campNames().length === 1 ? 'Camp' : 'Camps' }}
                        </dt>
                        <dd class="font-medium sm:text-end">{{ campList() }}</dd>
                      </div>
                    }
                    @if (trainingNames().length > 0) {
                      <div class="flex flex-wrap justify-between gap-x-4 gap-y-0.5 px-3 py-2.5">
                        <dt class="text-muted-foreground">
                          {{
                            trainingNames().length === 1 ? 'Training program' : 'Training programs'
                          }}
                        </dt>
                        <dd class="font-medium sm:text-end">{{ trainingList() }}</dd>
                      </div>
                    }
                    @if (coachedList(); as coached) {
                      <div class="flex flex-wrap justify-between gap-x-4 gap-y-0.5 px-3 py-2.5">
                        <dt class="text-muted-foreground">Coaching</dt>
                        <dd class="font-medium sm:text-end">{{ coached }}</dd>
                      </div>
                    }
                    @if (expires(); as expires) {
                      <div class="flex flex-wrap justify-between gap-x-4 gap-y-0.5 px-3 py-2.5">
                        <dt class="text-muted-foreground">Expires</dt>
                        <dd class="font-medium sm:text-end">{{ expires }}</dd>
                      </div>
                    }
                  </dl>
                  <div class="px-5 pt-5 pb-6 md:px-8 md:pb-8">
                    @if (view() === 'signedOut') {
                      <p class="text-sm text-muted-foreground">
                        To accept, create an account or sign in with the email address this invite
                        was sent to.
                      </p>
                      <a
                        routerLink="/sign-up"
                        [queryParams]="returnToParams"
                        data-slot="button"
                        [class]="primaryButton + ' mt-4 w-full'"
                        >Create an account</a
                      >
                      <a
                        routerLink="/sign-in"
                        [queryParams]="returnToParams"
                        data-slot="button"
                        [class]="outlineButton + ' mt-2 w-full'"
                        >Sign in</a
                      >
                    } @else {
                      @if (refusal(); as refusal) {
                        @if (refusal === 'offline') {
                          <app-invite-offline-alert
                            #alert
                            [description]="refusalDescription(refusal)"
                            class="mb-4"
                          />
                        } @else {
                          <app-invite-alert
                            #alert
                            [kind]="refusal === 'alreadyMember' ? 'info' : 'error'"
                            [title]="refusalTitle(refusal, invite.organizationName)"
                            [description]="refusalDescription(refusal)"
                            class="mb-4"
                          />
                        }
                      }
                      @if (refusal() === 'alreadyMember') {
                        <a routerLink="/app" data-slot="button" [class]="outlineButton + ' w-full'"
                          >Go to your organizations</a
                        >
                      } @else {
                        <p class="text-sm text-muted-foreground">
                          Signed in{{ name() ? ' as ' : ''
                          }}<span class="font-medium text-foreground">{{ name() }}</span
                          >.
                        </p>
                        @if (refusal() === 'emailMismatch') {
                          <button
                            type="button"
                            data-slot="button"
                            [class]="primaryButton + ' mt-4 w-full'"
                            [attr.aria-disabled]="switching() ? 'true' : null"
                            (click)="switchAccount()"
                          >
                            <ng-icon
                              name="lucideLogOut"
                              data-icon="inline-start"
                              aria-hidden="true"
                            />Sign in with a different account
                          </button>
                        } @else {
                          <button
                            type="button"
                            data-slot="button"
                            [class]="
                              online()
                                ? primaryButton + ' mt-4 w-full'
                                : primaryButton + ' mt-4 w-full opacity-50'
                            "
                            [attr.aria-disabled]="accepting() || !online() ? 'true' : null"
                            (click)="accept()"
                          >
                            @if (accepting()) {
                              <hlm-spinner data-icon="inline-start" />Accepting…
                            } @else {
                              <ng-icon
                                name="lucideCheck"
                                data-icon="inline-start"
                                aria-hidden="true"
                              />Accept invite
                            }
                          </button>
                          <p role="status" class="sr-only">
                            {{ accepting() ? 'Accepting the invite.' : '' }}
                          </p>
                        }
                      }
                    }
                  </div>
                </div>
              }
            }
          }
        </div>
      }
      <app-page-load-status [stalled]="stalled()" />
    </app-public-layout>
  `,
})
export class AcceptInvitePage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly store = inject(InviteTokenStore);
  private readonly pageTitle = inject(PageTitle);

  protected readonly skeletonRows = [0, 1, 2];
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly returnToParams = { returnTo: ACCEPT_INVITE_PATH };
  protected readonly path = ACCEPT_INVITE_PATH;

  /**
   * The stored token: the route guard has already moved it out of the URL. It is read again only
   * when the guard captures another link while the page is open, and a new token starts the page
   * over (the signals below follow it).
   */
  private readonly token = linkedSignal({
    source: this.store.captured,
    computation: () => this.store.read(),
  });

  private readonly invite = injectQuery(api.invites.getByToken, () => {
    const token = this.token();
    return token ? { token } : skipToken;
  });
  // Asked only once Convex has accepted the token, so the first answer is the caller's own row.
  private readonly me = injectQuery(api.users.me, () =>
    this.auth.convexAuthenticated() ? {} : skipToken,
  );
  private readonly acceptInvite = injectMutation(api.invites.accept);

  private readonly sessionKnown = signal(false);
  protected readonly accepting = signal(false);
  protected readonly online = injectOnline();
  protected readonly switching = signal(false);
  protected readonly refusal = linkedSignal<string | null, Refusal | null>({
    source: this.token,
    computation: () => null,
  });
  private readonly refusedAsInvalid = linkedSignal<string | null, boolean>({
    source: this.token,
    computation: () => false,
  });
  protected readonly accepted = linkedSignal<string | null, AcceptedInvite | null>({
    source: this.token,
    computation: () => null,
  });

  protected readonly name = computed(() => this.me.value()?.name ?? null);

  /**
   * The invite being shown. It keeps the last valid answer: accepting makes `getByToken` answer
   * `invalid` a moment before `accept` returns, and the page must not flash the invalid view.
   */
  protected readonly summary = linkedSignal<
    ReturnType<typeof this.invite.value>,
    InviteSummary | null
  >({
    source: this.invite.value,
    computation: (answer, previous) =>
      answer?.status === 'valid' ? answer : (previous?.value ?? null),
  });

  private readonly phase = computed<View>(() => {
    if (this.accepted()) return 'accepted';
    if (!this.token() || this.refusedAsInvalid()) return 'invalid';
    if (this.accepting() || this.refusal() !== null) return 'ready';
    const answer = this.invite.value();
    if (answer === undefined) return this.invite.error() ? 'loadFailed' : 'checking';
    if (answer.status === 'invalid') return 'invalid';
    if (!this.sessionKnown()) return 'checking';
    if (!this.auth.signedIn()) return 'signedOut';
    if (!this.auth.convexAuthenticated() || this.me.value() === undefined) return 'checking';
    return 'ready';
  });

  // Offline, the offline note already explains the wait, so none runs.
  private readonly waitedOut = injectPageLoadWait(
    () => this.phase() === 'checking' && this.online(),
    () => this.token(),
  );
  protected readonly stalled = computed(() => this.phase() === 'checking' && this.waitedOut());

  protected readonly view = computed<View>(() => (this.stalled() ? 'loadFailed' : this.phase()));

  protected readonly coachedList = computed(() => namesOf(this.summary()?.coaches));
  protected readonly lead = computed(() => {
    const coached = this.coachedList();
    if (!coached) return this.manageLead();
    return this.managesNothing()
      ? `You’re invited to coach ${coached}.`
      : `${this.manageLead()} You’re also invited to coach ${coached}.`;
  });
  private readonly managesNothing = computed(() => {
    const invite = this.summary();
    const assigned = [
      ...(invite?.leagueNames ?? []),
      ...this.seasonNames(),
      ...this.tournamentNames(),
      ...this.campNames(),
      ...this.trainingNames(),
    ];
    return invite !== null && !isOrganizationWide(invite.role) && assigned.length === 0;
  });
  protected readonly roleName = computed(() => {
    const invite = this.summary();
    if (!invite) return '';
    const role = ROLE_LABEL[invite.role];
    if (!this.coachedList()) return role;
    return this.managesNothing() ? 'Coach' : `${role} and coach`;
  });
  private readonly manageLead = computed(() => {
    const invite = this.summary();
    if (invite && isOrganizationWide(invite.role)) {
      return `You’re invited to help manage the organization as ${ROLE_WITH_ARTICLE[invite.role]}.`;
    }
    const what = runsWhat({
      leagues: invite?.leagueNames.length ?? 0,
      seasons: this.seasonNames().length,
      tournaments: this.tournamentNames().length,
      camps: this.campNames().length,
      trainings: this.trainingNames().length,
    });
    return `You’re invited to run ${what} as a manager.`;
  });
  protected readonly leagueList = computed(() => LIST.format(this.summary()?.leagueNames ?? []));
  protected readonly seasonNames = computed(() => (this.summary()?.seasons ?? []).map(seasonLabel));
  protected readonly seasonList = computed(() => LIST.format(this.seasonNames()));
  protected readonly tournamentNames = computed(() => this.summary()?.tournamentNames ?? []);
  protected readonly tournamentList = computed(() => LIST.format(this.tournamentNames()));
  protected readonly campNames = computed(() => this.summary()?.campNames ?? []);
  protected readonly campList = computed(() => LIST.format(this.campNames()));
  protected readonly trainingNames = computed(() => this.summary()?.trainingNames ?? []);
  protected readonly trainingList = computed(() => LIST.format(this.trainingNames()));
  protected readonly expires = computed(() => {
    const at = this.summary()?.expiresAt;
    return at === undefined ? null : formatDay(at);
  });
  protected readonly acceptedLine = computed(() => {
    const done = this.accepted();
    const coached = namesOf(done?.coaches);
    const coaches = coached && `coach for ${coached}.`;
    if (done && isOrganizationWide(done.role)) {
      const role = `You’re ${ROLE_WITH_ARTICLE[done.role]}.`;
      return coaches ? `${role} You’re also a ${coaches}` : role;
    }
    const names = [
      ...(done?.leagueNames ?? []),
      ...(done?.seasons ?? []).map(seasonLabel),
      ...(done?.tournaments ?? []).map((t) => t.name),
      ...(done?.camps ?? []).map((c) => c.name),
      ...(done?.trainings ?? []).map((t) => t.name),
    ];
    if (coaches && names.length === 0) return `You’re a ${coaches}`;
    const manages = `You’re a manager for ${LIST.format(names)}.`;
    return coaches ? `${manages} You’re also a ${coaches}` : manages;
  });

  /** The link holds slugs only, never the token. */
  protected readonly destination = computed<{ label: string; link: string[] }>(() => {
    const done = this.accepted();
    const organization = done?.organizationSlug;
    if (done && organization) {
      if (isOrganizationWide(done.role)) {
        return {
          label: `Open ${done.organizationName}`,
          link: ['/app', 'organizations', organization],
        };
      }
      const [only, ...others] = placesOf(done, ['/app', 'organizations', organization]);
      if (only && others.length === 0) return { label: `Open ${only.name}`, link: only.link };
    }
    return { label: 'Go to your organizations', link: ['/app'] };
  });

  private readonly alert = viewChild<InviteAlert | InviteOfflineAlert>('alert');
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  constructor() {
    void this.auth.isSignedIn().then(() => this.sessionKnown.set(true));
    effect(() => {
      const view = this.view();
      if (view !== 'loadFailed') {
        this.pageTitle.set([
          view === 'accepted'
            ? 'Invite accepted'
            : view === 'invalid'
              ? 'Invite unavailable'
              : 'Staff invite',
        ]);
      }
      // An unusable invite is refused for good: nothing more to accept with this token. The link
      // may be opened again on this page (`captured` changes), which stores the token again.
      this.store.captured();
      if (view === 'invalid' || this.refusal() === 'alreadyMember') this.store.clear();
    });
  }

  protected refusalTitle(refusal: Exclude<Refusal, 'offline'>, organizationName: string): string {
    if (refusal === 'alreadyMember') return `You’re already on the staff of ${organizationName}.`;
    return REFUSALS[refusal].title;
  }

  protected refusalDescription(refusal: Refusal): string {
    return refusal === 'alreadyMember'
      ? 'This invite can’t change your role. Ask an owner if it should change.'
      : REFUSALS[refusal].description;
  }

  protected async accept(): Promise<void> {
    const token = this.token();
    if (this.accepting() || !token) return;
    // Offline, the button looks disabled but stays focusable: a press explains and sends nothing.
    if (!this.online()) {
      this.refusal.set('offline');
      this.focusAfterRender('alert');
      return;
    }
    this.refusal.set(null);
    this.accepting.set(true);
    try {
      const result = await this.acceptInvite.run({ token });
      this.store.clear();
      this.accepted.set(result);
      this.focusAfterRender('heading');
    } catch (failure) {
      const code = refusalCode(failure);
      if (code === 'invalid') {
        this.refusedAsInvalid.set(true);
      } else {
        if (code === 'alreadyMember') this.store.clear();
        this.refusal.set(code ?? (failure instanceof ConvexOfflineError ? 'offline' : 'failed'));
        this.focusAfterRender('alert');
      }
    } finally {
      this.accepting.set(false);
    }
  }

  /** Signs out, then opens sign-in; the token stays in `sessionStorage`, out of `returnTo`. */
  protected async switchAccount(): Promise<void> {
    if (this.switching()) return;
    this.switching.set(true);
    try {
      await this.auth.signOut();
      await this.router.navigate(['/sign-in'], { queryParams: this.returnToParams });
    } finally {
      this.switching.set(false);
    }
  }

  private focusAfterRender(target: 'alert' | 'heading'): void {
    afterNextRender(
      () => {
        if (target === 'alert') this.alert()?.focus();
        else this.heading()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }
}
