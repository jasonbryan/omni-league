import { computed, inject, signal, type Signal } from '@angular/core';
import type { FunctionArgs, FunctionReturnType } from 'convex/server';
import type { AskedParticipant } from '../../../../convex/lib/individualRegistration';
import { formatUsd } from '../../../../convex/lib/price';
import { AuthService } from '../../core/auth/auth.service';
import type { api } from '../../core/data/convex';
import type { PricedOffer } from './place-cost';

export type Attending = 'self' | 'minor';

export type NoticeState =
  | 'registered'
  | 'waitlisted'
  | 'class-waitlisted'
  | 'closed'
  | 'full'
  | 'has-place'
  | 'adult-not-allowed'
  | 'minor-not-allowed'
  | 'no-session'
  | 'no-training'
  | 'class-not-open'
  | 'single-not-allowed'
  | 'class-payment-open'
  | 'class-payment-unconfirmed'
  | 'payments-unavailable';

export type RegisterProgramState =
  'loading' | 'not-found' | 'signed-out' | 'waitlist' | 'form' | NoticeState;

export interface Notice {
  icon: 'lucideCalendarX' | 'lucideCircleAlert' | 'lucideCircleCheck' | 'lucideUsers';
  title: string;
  description?: string;
  action?: { label: string; asksWaitlist?: boolean };
}

export interface Fact {
  label: string;
  value: string;
}

export interface RegisterProgramHeading {
  name: string;
  organizationName: string;
  facts: readonly Fact[];
}

export interface RegistrationRequest {
  participant: AskedParticipant;
  ageConfirmed: boolean;
}

type CampAnswer = NonNullable<FunctionReturnType<typeof api.campRegistrations.getForRegistration>>;

/** The price of the place, as the page's query answers it. All are absent with no price. */
export interface PlaceOffer extends PricedOffer {
  payments?: CampAnswer['payments'] | undefined;
}

export const priceFacts = ({ payment }: PlaceOffer): Fact[] =>
  payment ? [{ label: 'Price', value: formatUsd(payment.priceCents) }] : [];

export interface RegisteredPlace {
  registrationId: string;
  /** What opens its Checkout. */
  checkout: FunctionArgs<typeof api.payments.start>;
}

/** The one session, class, or series that the form registers for. */
export interface RegistrationOffer extends PlaceOffer {
  titleSubject: string;
  pendingName: string;
  options: readonly Attending[];
  hasAgeRange: boolean;
  minimumAge: number | undefined;
  maximumAge: number | undefined;
  ageOn: string;
  waitlistNote: { title: string; description: string };
  register: (request: RegistrationRequest) => Promise<RegisteredPlace>;
  join: (request: RegistrationRequest) => Promise<unknown>;
}

/** What `RegisterProgram` needs to know about one program type. */
export abstract class ProgramRegistration {
  protected readonly auth = inject(AuthService);
  protected readonly tokenKnown = signal(false);

  // A query that waits for this is asked signed out as well, so an unknown program shows the not-found view before any sign-in.
  // Signed in, it waits until Convex has accepted the token, so its first answer says whether the caller holds a place.
  protected readonly callerKnown = computed(
    () => this.tokenKnown() && (!this.auth.signedIn() || this.auth.convexAuthenticated()),
  );

  abstract readonly kind: 'camp' | 'training';
  abstract readonly skeletonSubject: string;
  /** Refusal codes that only this program type has. */
  abstract readonly refusals: Readonly<Record<string, NoticeState>>;

  /** A new value for each navigation, which clears what an earlier submit left on the page. */
  abstract readonly route: Signal<unknown>;
  abstract readonly path: Signal<string>;
  abstract readonly programHref: Signal<string>;

  abstract readonly failed: Signal<boolean>;
  abstract readonly offlineWithoutAnswer: Signal<boolean>;
  abstract readonly state: Signal<RegisterProgramState>;
  abstract readonly heading: Signal<RegisterProgramHeading | null>;
  /** Null when the address names nothing to register for. */
  abstract readonly offer: Signal<RegistrationOffer | null>;

  constructor() {
    void this.auth.isSignedIn().then(() => this.tokenKnown.set(true));
  }

  abstract kicker(joining: boolean): string;
  abstract notice(state: NoticeState): Notice | null;
}
