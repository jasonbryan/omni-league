import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCircleCheck,
  lucideListOrdered,
  lucideMapPin,
  lucideUserRound,
  lucideUsers,
} from '@ng-icons/lucide';
import { campAgesLabel } from '../../../../convex/lib/campInput';
import { coachNamesText, coachesLabel } from '../../../../convex/lib/coachInput';
import { campSessionTimes } from '../../../../convex/lib/campSessionInput';
import {
  MAX_MINORS_PER_SESSION,
  participantsOffered,
  type Participant,
} from '../../../../convex/lib/individualRegistration';
import { registrationIsOpen } from '../../../../convex/lib/registration';
import { formatCalendarDate } from '../../../../convex/lib/seasonInput';
import { SavedCopyNote } from '../../offline/saved-copy-note';
import { HlmBadge } from '../../ui/badge';
import { HlmBreadcrumbImports } from '../../ui/breadcrumb';
import { OUTLINE_BUTTON } from '../../ui/button/button-classes';
import { HlmCard } from '../../ui/card';
import { seasonDateParts } from '../league/season-dates';
import { organizationPath } from '../organization-path';
import { campSessionPriceLine } from '../program-price-lines';
import { PROGRAM_ROW, SESSION_ACTIONS } from '../public-program/program-row-classes';
import { registeredLine } from '../registered-line';
import { RegisteredText } from '../registered-text';
import { registerCampPath } from '../register-camp/register-camp-path';
import {
  CRUMB_LINK,
  CRUMB_LIST,
  LEAGUE_HEADING,
} from '../public-league/public-league-header-classes';
import { campSessionStatus } from './camp-session-status';
import type { PublicCampData } from './public-camp-view';

const FACT = 'relative min-h-16 min-w-0 py-3 ps-14';
const FACT_ICON =
  'absolute start-0 top-3 flex size-10 items-center justify-center rounded-lg bg-accent text-accent-foreground';

type PublicCampSession = PublicCampData['sessions'][number];

function waitingLine(participant: Participant, position: number): string {
  const who = participant.kind === 'self' ? 'You are' : `${participant.minorName} is`;
  return `${who} on the waitlist, position ${position}`;
}

/** The dates are written from the stored text (`seasonDateParts`), never through `Date`, so the server and a browser in any time zone render the same text. */
@Component({
  selector: 'app-public-camp-content',
  imports: [
    HlmBadge,
    HlmBreadcrumbImports,
    HlmCard,
    NgIcon,
    RegisteredText,
    RouterLink,
    SavedCopyNote,
  ],
  providers: [
    provideIcons({
      lucideCircleCheck,
      lucideListOrdered,
      lucideMapPin,
      lucideUserRound,
      lucideUsers,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div class="mx-auto w-full max-w-6xl px-4 pt-4 pb-6 md:px-8 md:pt-8 md:pb-10">
      <nav hlmBreadcrumb aria-label="Breadcrumb">
        <ol hlmBreadcrumbList class="${CRUMB_LIST}">
          <li hlmBreadcrumbItem>
            <a hlmBreadcrumbLink [link]="organizationHref()" class="${CRUMB_LINK}">{{
              camp().organization.name
            }}</a>
          </li>
          <li hlmBreadcrumbSeparator></li>
          <li hlmBreadcrumbItem>
            <a hlmBreadcrumbLink [link]="organizationHref()" fragment="camps" class="${CRUMB_LINK}"
              >Camps</a
            >
          </li>
        </ol>
      </nav>
      <h1 class="${LEAGUE_HEADING}">{{ camp().name }}</h1>
      <p class="mt-2 font-medium md:mt-3">{{ ages() }}</p>
      <p class="mt-1 text-muted-foreground">{{ sportAndPlaces() }}</p>
      @if (savedAt(); as savedAt) {
        <app-saved-copy-note [savedAt]="savedAt" />
      }
    </div>
    <div class="border-t border-border">
      <div class="mx-auto grid w-full max-w-6xl grid-cols-1 gap-x-12 px-4 md:px-8 lg:grid-cols-3">
        <section
          id="sessions"
          aria-labelledby="sessions-heading"
          class="scroll-mt-20 py-8 md:py-10 lg:col-span-2 lg:row-start-1"
        >
          <div hlmCard size="bare" class="overflow-hidden">
            <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5">
              <h2 id="sessions-heading" class="font-semibold">Sessions</h2>
            </div>
            <ul role="list" class="divide-y divide-border">
              @for (session of sessions(); track session.startDate + session.name) {
                <li class="${PROGRAM_ROW}">
                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <h3 class="font-semibold">{{ session.name }}</h3>
                      @if (session.status.badge; as badge) {
                        <span hlmBadge [variant]="session.status.badgeVariant ?? 'muted'">{{
                          badge
                        }}</span>
                      }
                    </div>
                    <p class="mt-1 text-sm text-muted-foreground">
                      <time [attr.datetime]="session.startDate">{{ session.dates.start }}</time>
                      @if (session.dates.end; as end) {
                        &ndash; <time [attr.datetime]="session.endDate">{{ end }}</time>
                      }
                      @if (session.times; as times) {
                        &middot; {{ times }}
                      }
                    </p>
                    <p class="mt-0.5 text-sm text-muted-foreground">
                      <span
                        data-slot="session-places"
                        [class]="session.status.full ? 'font-medium text-foreground' : ''"
                        >{{ session.status.places }}</span
                      >
                      @if (session.price; as price) {
                        &middot; <span data-slot="session-price">{{ price }}</span>
                      }
                      &middot;
                      <span
                        ><span class="max-sm:sr-only">Registration </span>closes
                        <time [attr.datetime]="session.registrationDeadline">{{
                          session.closes
                        }}</time></span
                      >
                    </p>
                  </div>
                  @if (
                    session.canRegister ||
                    session.canJoin ||
                    session.registeredLine ||
                    session.waitingLines.length > 0
                  ) {
                    <div data-slot="session-actions" class="${SESSION_ACTIONS}">
                      @if (session.registeredLine || session.waitingLines.length > 0) {
                        <div class="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
                          @if (session.registeredLine; as line) {
                            <p
                              data-slot="session-registered"
                              class="flex min-w-0 items-center gap-1.5 text-sm font-medium"
                            >
                              <ng-icon
                                name="lucideCircleCheck"
                                class="shrink-0 text-base"
                                aria-hidden="true"
                              /><app-registered-text
                                [line]="line"
                                [paymentDue]="session.paymentDue"
                              />
                            </p>
                          }
                          @for (line of session.waitingLines; track line) {
                            <p
                              data-slot="session-waitlist"
                              class="flex min-w-0 items-center gap-1.5 text-sm font-medium"
                            >
                              <ng-icon
                                name="lucideListOrdered"
                                class="shrink-0 text-base"
                                aria-hidden="true"
                              /><span class="wrap-anywhere">{{ line }}</span>
                            </p>
                          }
                        </div>
                      }
                      @if (session.canRegister; as sessionId) {
                        <a
                          [routerLink]="registerPath()"
                          [queryParams]="{ session: sessionId }"
                          data-slot="button"
                          [class]="registerButton + ' ms-auto shrink-0'"
                          >Register<span class="sr-only"> for {{ session.name }}</span></a
                        >
                      }
                      @if (session.canJoin; as sessionId) {
                        <a
                          [routerLink]="registerPath()"
                          [queryParams]="{ session: sessionId }"
                          data-slot="button"
                          [class]="registerButton + ' ms-auto shrink-0'"
                          >Join the waitlist<span class="sr-only"> for {{ session.name }}</span></a
                        >
                      }
                    </div>
                  }
                </li>
              }
            </ul>
          </div>
        </section>
        <section
          aria-labelledby="details-heading"
          class="pb-6 md:pb-10 lg:col-start-3 lg:row-start-1 lg:pt-10"
        >
          <h2 id="details-heading" class="sr-only">Camp details</h2>
          <dl class="grid lg:-my-3">
            @if (coachNames(); as names) {
              <div [class]="fact">
                <dt class="text-sm text-muted-foreground">
                  <span [class]="factIcon"
                    ><ng-icon name="lucideUserRound" class="text-lg" aria-hidden="true" /></span
                  >{{ coachesLabel() }}
                </dt>
                <dd data-slot="coach" class="mt-0.5 font-medium wrap-anywhere">{{ names }}</dd>
              </div>
            }
            <div [class]="fact">
              <dt class="text-sm text-muted-foreground">
                <span [class]="factIcon"
                  ><ng-icon name="lucideUsers" class="text-lg" aria-hidden="true" /></span
                >Age range
              </dt>
              <dd class="mt-0.5 font-medium">{{ ages() }}</dd>
            </div>
            @if (camp().locations.length) {
              <div [class]="fact">
                <dt class="text-sm text-muted-foreground">
                  <span [class]="factIcon"
                    ><ng-icon name="lucideMapPin" class="text-lg" aria-hidden="true" /></span
                  >{{ locationsLabel() }}
                </dt>
                @for (location of camp().locations; track location.name) {
                  <dd class="mt-0.5">
                    <span class="font-medium">{{ location.name }}</span>
                    <span class="block text-sm text-muted-foreground">{{ location.address }}</span>
                  </dd>
                }
              </div>
            }
          </dl>
        </section>
      </div>
    </div>
  `,
})
export class PublicCampContent {
  readonly camp = input.required<PublicCampData>();
  readonly savedAt = input<number | undefined>(undefined);
  /** The viewer's clock, so each session's status follows its deadline after hydration. */
  readonly now = input.required<number>();
  readonly registeredSessionIds = input<readonly string[]>([]);
  readonly registeredMinors = input<readonly { sessionId: string; minorName: string }[]>([]);
  readonly waitlist = input<
    readonly { sessionId: string; participant: Participant; position: number }[]
  >([]);
  /** The sessions where a payment of the viewer's is due, for themselves or a minor. */
  readonly paymentDueSessionIds = input<readonly string[]>([]);

  protected readonly registerButton = OUTLINE_BUTTON;
  protected readonly fact = FACT;
  protected readonly factIcon = FACT_ICON;

  protected readonly ages = computed(() =>
    campAgesLabel(this.camp().minimumAge, this.camp().maximumAge),
  );
  protected readonly coachesLabel = computed(() => coachesLabel(this.camp().coachNames));
  protected readonly coachNames = computed(() => coachNamesText(this.camp().coachNames));
  protected readonly sessions = computed(() => {
    const camp = this.camp();
    const offered = participantsOffered(camp);
    return camp.sessions.map((session: PublicCampSession) => {
      const { sessionId } = session;
      const registered = sessionId !== undefined && this.registeredSessionIds().includes(sessionId);
      const children = this.registeredMinors()
        .filter((minor) => minor.sessionId === sessionId)
        .map((minor) => minor.minorName);
      const waiting = this.waitlist().filter((entry) => entry.sessionId === sessionId);
      const waitingChildren = waiting.filter(({ participant }) => participant.kind === 'minor');
      const canAddSelf =
        offered.includes('self') &&
        !registered &&
        !waiting.some(({ participant }) => participant.kind === 'self');
      const canAddChild =
        offered.includes('minor') &&
        children.length + waitingChildren.length < MAX_MINORS_PER_SESSION;
      const asks =
        sessionId !== undefined &&
        (canAddSelf || canAddChild) &&
        registrationIsOpen(session, this.now());
      const full = session.placesLeft === 0;
      return {
        ...session,
        status: campSessionStatus(session, this.now()),
        dates: seasonDateParts(session.startDate, session.endDate),
        times: campSessionTimes(session.dailyStartTime, session.dailyEndTime),
        price: campSessionPriceLine(session, camp),
        closes: formatCalendarDate(session.registrationDeadline),
        registeredLine: registeredLine(registered, children),
        paymentDue: sessionId !== undefined && this.paymentDueSessionIds().includes(sessionId),
        waitingLines: waiting.map(({ participant, position }) =>
          waitingLine(participant, position),
        ),
        canRegister: asks && !full ? sessionId : null,
        canJoin: asks && full ? sessionId : null,
      };
    });
  });
  protected readonly registerPath = computed(() =>
    registerCampPath(this.camp().organization.slug, this.camp().slug),
  );
  protected readonly locationsLabel = computed(() =>
    this.camp().locations.length === 1 ? 'Location' : 'Locations',
  );
  protected readonly sportAndPlaces = computed(() =>
    [this.camp().sportName, ...this.camp().locations.map(({ name }) => name)].join(' · '),
  );
  protected readonly organizationHref = computed(() =>
    organizationPath(this.camp().organization.slug),
  );
}
