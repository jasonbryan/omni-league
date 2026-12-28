import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { combineLatest, map } from 'rxjs';
import { campSessionTimes } from '../../../../convex/lib/campSessionInput';
import { formatCalendarDate } from '../../../../convex/lib/seasonInput';
import { api, injectMutation, injectQuery, skipToken } from '../../core/data/convex';
import { injectNow } from '../../core/now';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';
import { seasonDates } from '../league/season-dates';
import { publicProgramPath } from '../public-program/public-program-path';
import {
  ProgramRegistration,
  priceFacts,
  type Fact,
  type Notice,
  type NoticeState,
  type RegisterProgramHeading,
  type RegistrationOffer,
} from '../register-program/program-registration';
import { registerCampPath } from './register-camp-path';
import {
  campClosedLine,
  registerCampState,
  registrationOptions,
  type CampRegistrationAnswer,
} from './register-camp-state';

const MESSAGES = {
  noSessionTitle: 'This session was not found.',
  noSessionDescription:
    'It may have been removed, or the link is incomplete. Choose a session on the camp page.',
  registeredTitle: (session: string) => `You're registered for ${session}.`,
  registeredDescription: 'Your place is held. You’ll find it on the camp page.',
  registeredPricedDescription:
    'Your place is held. You’ll find it on the camp page, and its payment on Home.',
  closedTitle: 'Registration for this session is closed.',
  fullTitle: 'This session is full.',
  fullDescription:
    'Its last place was taken while you were registering. You can join the waitlist instead.',
  joinWaitlist: 'Join the waitlist',
  hasPlaceTitle: 'This session has a place free.',
  hasPlaceDescription: 'Register for it instead.',
  registerInstead: 'Register',
  waitlistNoteTitle: 'This session is full.',
  waitlistNoteDescription:
    'Join the waitlist. If a place opens, the organizer offers it to the first person waiting.',
  waitlistedTitle: (session: string) => `You're on the waitlist for ${session}.`,
  waitlistedDescription:
    'The organizer offers the next place to the first person waiting. Your position is on the camp page.',
  adultNotAllowedTitle: (minimumAge: number, maximumAge: number) =>
    `This camp is for ages ${minimumAge} to ${maximumAge}.`,
  adultNotAllowedDescription: 'An adult cannot register themself for it.',
  minorNotAllowedTitle: (minimumAge: number) => `This camp is for ages ${minimumAge} and over.`,
  minorNotAllowedDescription: 'A child cannot be registered for it.',
} as const;

function campFacts(camp: NonNullable<CampRegistrationAnswer>): Fact[] {
  const { session, minimumAge, maximumAge } = camp;
  if (!session) return [];
  const times = campSessionTimes(session.dailyStartTime, session.dailyEndTime);
  return [
    { label: 'Session', value: session.name },
    { label: 'Dates', value: seasonDates(session.startDate, session.endDate) },
    ...(times === null ? [] : [{ label: 'Hours', value: times }]),
    minimumAge === maximumAge
      ? { label: 'Age', value: String(minimumAge) }
      : { label: 'Ages', value: `${minimumAge} to ${maximumAge}` },
    ...priceFacts(camp),
    {
      label: 'Places left',
      value:
        session.placesLeft === 0
          ? 'Full'
          : `${session.placesLeft} ${session.placesLeft === 1 ? 'place' : 'places'} left`,
    },
    {
      label: 'Registration closes',
      value: formatCalendarDate(session.registrationDeadline),
    },
  ];
}

@Injectable()
export class CampRegistration extends ProgramRegistration {
  private readonly now = injectNow();
  private readonly registerForCamp = injectMutation(api.campRegistrations.register);
  private readonly joinWaitlist = injectMutation(api.campWaitlist.join);

  readonly kind = 'camp';
  readonly skeletonSubject = 'camp session';
  readonly refusals = {
    sessionFull: 'full',
    sessionHasPlace: 'has-place',
    campNotFound: 'no-session',
  } as const;

  readonly route = toSignal(
    combineLatest([inject(ActivatedRoute).paramMap, inject(ActivatedRoute).queryParamMap]).pipe(
      map(([params, query]) => ({
        orgSlug: params.get('orgSlug') ?? '',
        campSlug: params.get('campSlug') ?? '',
        sessionId: query.get('session') ?? undefined,
      })),
    ),
    { requireSync: true },
  );
  readonly path = computed(() => {
    const { orgSlug, campSlug, sessionId } = this.route();
    return registerCampPath(orgSlug, campSlug, sessionId);
  });
  readonly programHref = computed(() => {
    const { orgSlug, campSlug } = this.route();
    return publicProgramPath('camp', orgSlug, campSlug);
  });

  private readonly registration = injectQuery(api.campRegistrations.getForRegistration, () => {
    if (!this.callerKnown()) return skipToken;
    const { sessionId, ...slugs } = this.route();
    return sessionId === undefined ? slugs : { ...slugs, sessionId };
  });
  private readonly camp = computed(() => this.registration.value() ?? null);
  private readonly session = computed(() => this.camp()?.session ?? null);

  readonly failed = computed(() => this.registration.error() !== undefined);
  readonly offlineWithoutAnswer = injectOfflineWithoutAnswer(() => [this.registration]);
  readonly state = computed(() =>
    registerCampState({
      answer: this.tokenKnown() ? this.registration.value() : undefined,
      signedIn: this.auth.signedIn(),
      nowMs: this.now(),
    }),
  );

  readonly heading = computed<RegisterProgramHeading | null>(() => {
    const camp = this.camp();
    return (
      camp && { name: camp.name, organizationName: camp.organizationName, facts: campFacts(camp) }
    );
  });

  readonly offer = computed<RegistrationOffer | null>(() => {
    const camp = this.camp();
    const session = this.session();
    if (!camp || !session) return null;
    const { sessionId } = session;
    return {
      titleSubject: session.name,
      pendingName: session.name,
      options: registrationOptions(camp),
      hasAgeRange: true,
      minimumAge: camp.minimumAge,
      maximumAge: camp.maximumAge,
      ageOn: session.startDate,
      waitlistNote: {
        title: MESSAGES.waitlistNoteTitle,
        description: MESSAGES.waitlistNoteDescription,
      },
      payment: camp.payment,
      payments: camp.payments,
      register: async (request) => {
        const { registrationId } = await this.registerForCamp.run({ sessionId, ...request });
        return {
          registrationId,
          checkout: { kind: 'registration', campRegistrationId: registrationId },
        };
      },
      join: (request) => this.joinWaitlist.run({ sessionId, ...request }),
    };
  });

  kicker(): string {
    return 'Register for a camp session';
  }

  notice(state: NoticeState): Notice | null {
    const camp = this.camp();
    const session = this.session();
    if (!camp) return null;
    switch (state) {
      case 'no-session':
        return {
          icon: 'lucideCircleAlert',
          title: MESSAGES.noSessionTitle,
          description: MESSAGES.noSessionDescription,
        };
      case 'registered':
        return {
          icon: 'lucideCircleCheck',
          title: MESSAGES.registeredTitle(session?.name ?? ''),
          description:
            camp.payment === undefined
              ? MESSAGES.registeredDescription
              : MESSAGES.registeredPricedDescription,
        };
      case 'adult-not-allowed':
        return {
          icon: 'lucideUsers',
          title: MESSAGES.adultNotAllowedTitle(camp.minimumAge, camp.maximumAge),
          description: MESSAGES.adultNotAllowedDescription,
        };
      case 'minor-not-allowed':
        return {
          icon: 'lucideUsers',
          title: MESSAGES.minorNotAllowedTitle(camp.minimumAge),
          description: MESSAGES.minorNotAllowedDescription,
        };
      case 'closed':
        return {
          icon: 'lucideCalendarX',
          title: MESSAGES.closedTitle,
          description: session ? campClosedLine(session) : '',
        };
      case 'full':
        return {
          icon: 'lucideUsers',
          title: MESSAGES.fullTitle,
          description: MESSAGES.fullDescription,
          action: { label: MESSAGES.joinWaitlist },
        };
      case 'has-place':
        return {
          icon: 'lucideCircleCheck',
          title: MESSAGES.hasPlaceTitle,
          description: MESSAGES.hasPlaceDescription,
          action: { label: MESSAGES.registerInstead },
        };
      case 'waitlisted':
        return {
          icon: 'lucideCircleCheck',
          title: MESSAGES.waitlistedTitle(session?.name ?? ''),
          description: MESSAGES.waitlistedDescription,
        };
      default:
        return null;
    }
  }
}
