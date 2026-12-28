import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { combineLatest, map } from 'rxjs';
import { formatCalendarDate } from '../../../../convex/lib/seasonInput';
import { trainingAgesLabel } from '../../../../convex/lib/trainingInput';
import {
  trainingClassDate,
  trainingHours,
  trainingPatternText,
} from '../../../../convex/lib/trainingPattern';
import { trainingHasAgeRange } from '../../../../convex/lib/trainingRegistration';
import { api, injectMutation, injectQuery, skipToken } from '../../core/data/convex';
import { injectNow } from '../../core/now';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';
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
import { CLASS_QUERY, registerTrainingPath } from './register-training-path';
import {
  classClosedLine,
  registerTrainingState,
  registrationOptions,
  trainingClosedLine,
  type TrainingRegistrationAnswer,
} from './register-training-state';

type Answer = NonNullable<TrainingRegistrationAnswer>;
type NoticeText = Pick<Notice, 'title' | 'description'>;

const MESSAGES = {
  noTrainingTitle: 'This training program is not open for registration.',
  noTrainingDescription: 'It may have been removed. Go back to the training page.',
  registeredTitle: (name: string) => `You're registered for ${name}.`,
  registeredDescription: 'Your place is held in every class. You’ll find it on the training page.',
  registeredPricedDescription:
    'Your place is held in every class. You’ll find it on the training page, and its payment on Home.',
  closedTitle: 'Registration for this training program is closed.',
  fullTitle: 'A class is full.',
  fullDescription: (date: string | undefined) =>
    date === undefined
      ? 'A series registration holds a place in every class, so it cannot be taken while one is full. You can join the waitlist instead.'
      : `${trainingClassDate(date)} has no place left, and a series registration holds a place in every class. You can join the waitlist instead.`,
  joinWaitlist: 'Join the waitlist',
  hasPlaceTitle: 'Every class has a place free.',
  hasPlaceDescription: 'Register for the series instead.',
  classHasPlaceTitle: 'This class has a place free.',
  classHasPlaceDescription: 'Register for it instead.',
  registerInstead: 'Register',
  waitlistNoteTitle: (waiting: boolean, singleClass: boolean) => {
    if (waiting) return 'People are waiting for a place.';
    return singleClass ? 'This class is full.' : 'A class is full.';
  },
  waitingTitle: 'People are waiting for a place.',
  waitingDescription:
    'A new registration waits behind them, so no place is left for the series. You can join the waitlist instead.',
  waitlistNoteDescription: (singleClass: boolean) =>
    singleClass
      ? 'Join the waitlist. When a place is free, the organizer offers it to the first person waiting.'
      : 'Join the waitlist. When every class has a place, the organizer offers the series to the first person waiting.',
  waitlistedTitle: (name: string) => `You're on the waitlist for ${name}.`,
  waitlistedDescription:
    'The organizer offers the series to the first person waiting. Your position is on the training page.',
  classWaitlistedTitle: (date: string) => `You're on the waitlist for ${trainingClassDate(date)}.`,
  classPaymentOpenTitle: "Your payment for a class isn't finished.",
  classPaymentOpenDescription:
    'Finish it on Home, or try again in about an hour. A bank payment can take a few days.',
  classPaymentUnconfirmedTitle: "Your payment for a class can't be confirmed.",
  classPaymentUnconfirmedDescription: 'Ask the organizer if they received it.',
  tryAgain: 'Try again',
  classWaitlistedDescription:
    'The organizer offers a place to the first person waiting. Your position is on the training page.',
  adultNotAllowedTitle: (maximumAge: number | undefined) =>
    maximumAge === undefined
      ? 'This training program is not for adults.'
      : `This training program is for ages up to ${maximumAge}.`,
  adultNotAllowedDescription: 'An adult cannot register themself for it.',
  minorNotAllowedTitle: (minimumAge: number | undefined) =>
    minimumAge === undefined
      ? 'This training program is not for children.'
      : `This training program is for ages ${minimumAge} and over.`,
  minorNotAllowedDescription: 'A child cannot be registered for it.',
  classNotOpenTitle: 'This class is not open for registration.',
  classNotOpenDescription: 'It may have passed or been cancelled. Go back to the training page.',
  singleNotAllowedTitle: 'This training program does not take registrations for a single class.',
  singleNotAllowedDescription: 'Register for the whole series from the training page.',
  classClosedTitle: 'Registration for this class is closed.',
  classFullTitle: 'This class is full.',
  classFullDescription: (date: string) =>
    `${trainingClassDate(date)} has no place left. You can join the waitlist instead.`,
  classRegisteredTitle: (date: string) => `You're registered for ${trainingClassDate(date)}.`,
  classRegisteredDescription: 'You’ll find your place on the training page.',
  classRegisteredPricedDescription:
    'You’ll find your place on the training page, and its payment on Home.',
  seriesHoldsClassDescription:
    'Your series registration holds a place in every class, this one included.',
} as const;

function seriesPlacesText(
  placesLeft: number,
  fullClassDate: string | undefined,
  waiting: boolean,
): string {
  if (waiting) return 'Full, with people on the waitlist';
  if (fullClassDate !== undefined) return `${trainingClassDate(fullClassDate)} is full`;
  return `At least ${placesLeft} ${placesLeft === 1 ? 'place' : 'places'} left in every class`;
}

function trainingFacts(training: Answer, classAsked: boolean): Fact[] {
  const {
    pattern,
    minimumAge,
    maximumAge,
    placesLeft,
    fullClassDate,
    seriesWaitlist,
    singleClass,
  } = training;
  const ages =
    minimumAge === undefined && maximumAge === undefined
      ? []
      : [
          minimumAge !== undefined && minimumAge === maximumAge
            ? { label: 'Age', value: String(minimumAge) }
            : { label: 'Ages', value: trainingAgesLabel(minimumAge, maximumAge) },
        ];
  if (classAsked) {
    return singleClass === undefined
      ? [{ label: 'Schedule', value: trainingPatternText(pattern) }, ...ages]
      : [
          { label: 'Class', value: trainingClassDate(singleClass.date) },
          { label: 'Time', value: trainingHours(singleClass.startTime, singleClass.endTime) },
          ...ages,
          ...priceFacts(training),
          {
            label: 'Places left',
            value: `${singleClass.placesLeft} ${singleClass.placesLeft === 1 ? 'place' : 'places'} left`,
          },
          { label: 'Registration closes', value: formatCalendarDate(singleClass.date) },
        ];
  }
  return [
    { label: 'Schedule', value: trainingPatternText(pattern) },
    { label: 'First class', value: formatCalendarDate(pattern.firstDate) },
    ...ages,
    ...priceFacts(training),
    {
      label: 'Places left',
      value: seriesPlacesText(placesLeft, fullClassDate, seriesWaitlist === true),
    },
    { label: 'Registration closes', value: formatCalendarDate(pattern.registrationDeadline) },
  ];
}

@Injectable()
export class TrainingRegistration extends ProgramRegistration {
  private readonly now = injectNow();
  private readonly registerForTraining = injectMutation(api.trainingRegistrations.register);
  private readonly joinWaitlist = injectMutation(api.trainingWaitlist.join);

  readonly kind = 'training';
  readonly skeletonSubject = 'training program';
  readonly refusals = {
    classFull: 'full',
    seriesHasPlace: 'has-place',
    classHasPlace: 'has-place',
    alreadyWaitingForClass: 'class-waitlisted',
    trainingNotFound: 'no-training',
    classNotFound: 'class-not-open',
    singleClassNotAllowed: 'single-not-allowed',
    classPaymentOpen: 'class-payment-open',
    classPaymentUnconfirmed: 'class-payment-unconfirmed',
  } as const;

  readonly route = toSignal(
    combineLatest([inject(ActivatedRoute).paramMap, inject(ActivatedRoute).queryParamMap]).pipe(
      map(([params, query]) => ({
        orgSlug: params.get('orgSlug') ?? '',
        trainingSlug: params.get('trainingSlug') ?? '',
        classId: query.get(CLASS_QUERY) ?? undefined,
      })),
    ),
    { requireSync: true },
  );
  private readonly classAsked = computed(() => this.route().classId !== undefined);
  readonly path = computed(() => {
    const { orgSlug, trainingSlug, classId } = this.route();
    return registerTrainingPath(orgSlug, trainingSlug, classId);
  });
  readonly programHref = computed(() => {
    const { orgSlug, trainingSlug } = this.route();
    return publicProgramPath('training', orgSlug, trainingSlug);
  });

  private readonly registration = injectQuery(api.trainingRegistrations.getForRegistration, () => {
    if (!this.callerKnown()) return skipToken;
    const { orgSlug, trainingSlug, classId } = this.route();
    return { orgSlug, trainingSlug, ...(classId !== undefined && { classId }) };
  });
  private readonly training = computed(() => this.registration.value() ?? null);

  readonly failed = computed(() => this.registration.error() !== undefined);
  readonly offlineWithoutAnswer = injectOfflineWithoutAnswer(() => [this.registration]);
  readonly state = computed(() =>
    registerTrainingState({
      answer: this.tokenKnown() ? this.registration.value() : undefined,
      signedIn: this.auth.signedIn(),
      nowMs: this.now(),
      classAsked: this.classAsked(),
    }),
  );

  readonly heading = computed<RegisterProgramHeading | null>(() => {
    const training = this.training();
    return (
      training && {
        name: training.name,
        organizationName: training.organizationName,
        facts: trainingFacts(training, this.classAsked()),
      }
    );
  });

  readonly offer = computed<RegistrationOffer | null>(() => {
    const training = this.training();
    if (!training) return null;
    const classAsked = this.classAsked();
    const target = {
      trainingId: training.trainingId,
      ...(classAsked && training.singleClass && { classId: training.singleClass.classId }),
    };
    return {
      titleSubject: this.titleSubject(),
      pendingName: training.name,
      options: registrationOptions(training),
      hasAgeRange: trainingHasAgeRange(training),
      minimumAge: training.minimumAge,
      maximumAge: training.maximumAge,
      ageOn: training.singleClass?.date ?? training.pattern.firstDate,
      waitlistNote: {
        title: MESSAGES.waitlistNoteTitle(training.seriesWaitlist === true, classAsked),
        description: MESSAGES.waitlistNoteDescription(classAsked),
      },
      payment: training.payment,
      credits: training.credits,
      payments: training.payments,
      register: async (request) => {
        const { registrationId } = await this.registerForTraining.run({ ...target, ...request });
        return {
          registrationId,
          checkout: { kind: 'registration', trainingRegistrationId: registrationId },
        };
      },
      join: (request) => this.joinWaitlist.run({ ...target, ...request }),
    };
  });

  private readonly titleSubject = computed(() =>
    this.classAsked() ? 'a class' : 'a training series',
  );

  kicker(joining: boolean): string {
    return `${joining ? 'Join the waitlist for' : 'Register for'} ${this.titleSubject()}`;
  }

  notice(state: NoticeState): Notice | null {
    const training = this.training();
    if (!training) return null;
    const singleClass = this.classAsked() ? training.singleClass : undefined;
    switch (state) {
      case 'no-training':
        return {
          icon: 'lucideCircleAlert',
          title: MESSAGES.noTrainingTitle,
          description: MESSAGES.noTrainingDescription,
        };
      case 'registered':
        return { icon: 'lucideCircleCheck', ...this.registeredText(training) };
      case 'adult-not-allowed':
        return {
          icon: 'lucideUsers',
          title: MESSAGES.adultNotAllowedTitle(training.maximumAge),
          description: MESSAGES.adultNotAllowedDescription,
        };
      case 'minor-not-allowed':
        return {
          icon: 'lucideUsers',
          title: MESSAGES.minorNotAllowedTitle(training.minimumAge),
          description: MESSAGES.minorNotAllowedDescription,
        };
      case 'closed':
        return {
          icon: 'lucideCalendarX',
          title: singleClass ? MESSAGES.classClosedTitle : MESSAGES.closedTitle,
          description: singleClass
            ? classClosedLine(singleClass.date)
            : trainingClosedLine(training, this.now()),
        };
      case 'full':
        return {
          icon: 'lucideUsers',
          ...this.fullText(training),
          action: { label: MESSAGES.joinWaitlist, asksWaitlist: true },
        };
      case 'has-place':
        return {
          icon: 'lucideCircleCheck',
          title: singleClass ? MESSAGES.classHasPlaceTitle : MESSAGES.hasPlaceTitle,
          description: singleClass
            ? MESSAGES.classHasPlaceDescription
            : MESSAGES.hasPlaceDescription,
          action: { label: MESSAGES.registerInstead },
        };
      case 'waitlisted':
        return {
          icon: 'lucideCircleCheck',
          ...(singleClass?.waitlisted
            ? this.classWaitlistedText(singleClass.date)
            : {
                title: MESSAGES.waitlistedTitle(training.name),
                description: MESSAGES.waitlistedDescription,
              }),
        };
      case 'class-waitlisted':
        return { icon: 'lucideCircleCheck', ...this.classWaitlistedText(singleClass?.date ?? '') };
      case 'class-not-open':
        return {
          icon: 'lucideCalendarX',
          title: MESSAGES.classNotOpenTitle,
          description: MESSAGES.classNotOpenDescription,
        };
      case 'single-not-allowed':
        return {
          icon: 'lucideCircleAlert',
          title: MESSAGES.singleNotAllowedTitle,
          description: MESSAGES.singleNotAllowedDescription,
        };
      case 'class-payment-open':
        return {
          icon: 'lucideCircleAlert',
          title: MESSAGES.classPaymentOpenTitle,
          description: MESSAGES.classPaymentOpenDescription,
          action: { label: MESSAGES.tryAgain },
        };
      case 'class-payment-unconfirmed':
        return {
          icon: 'lucideCircleAlert',
          title: MESSAGES.classPaymentUnconfirmedTitle,
          description: MESSAGES.classPaymentUnconfirmedDescription,
          action: { label: MESSAGES.tryAgain },
        };
      default:
        return null;
    }
  }

  private fullText(training: Answer): NoticeText {
    if (this.classAsked() && training.singleClass) {
      return {
        title: MESSAGES.classFullTitle,
        description: MESSAGES.classFullDescription(training.singleClass.date),
      };
    }
    return training.seriesWaitlist
      ? { title: MESSAGES.waitingTitle, description: MESSAGES.waitingDescription }
      : {
          title: MESSAGES.fullTitle,
          description: MESSAGES.fullDescription(training.fullClassDate),
        };
  }

  private classWaitlistedText(date: string): NoticeText {
    return {
      title: MESSAGES.classWaitlistedTitle(date),
      description: MESSAGES.classWaitlistedDescription,
    };
  }

  private registeredText(training: Answer): NoticeText {
    const priced = training.payment !== undefined;
    const singleClass = this.classAsked() ? training.singleClass : undefined;
    if (singleClass?.held === 'series') {
      return {
        title: MESSAGES.registeredTitle(training.name),
        description: MESSAGES.seriesHoldsClassDescription,
      };
    }
    if (singleClass) {
      return {
        title: MESSAGES.classRegisteredTitle(singleClass.date),
        description: priced
          ? MESSAGES.classRegisteredPricedDescription
          : MESSAGES.classRegisteredDescription,
      };
    }
    return {
      title: MESSAGES.registeredTitle(training.name),
      description: priced ? MESSAGES.registeredPricedDescription : MESSAGES.registeredDescription,
    };
  }
}
