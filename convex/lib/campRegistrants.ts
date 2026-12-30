import { v, type Infer, type ObjectType } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import {
  campPlacePrice,
  registrantPayment,
  type registrantPaymentField,
} from '../payments/registration';
import { authEmailsOf } from './authUsers';
import type { Participant } from './individualRegistration';
import type { ProgramAction } from './permissions';

export const REMOVED_ACCOUNT_NAME = 'Removed account';

/** The email is there only for a caller with `viewGuardianContact`. */
export const guardianValidator = v.object({ name: v.string(), email: v.optional(v.string()) });

export interface NamedParticipant {
  name: string;
  guardian?: Infer<typeof guardianValidator>;
}

/** What the caller may do in the program, as `requireProgramReader` answers it. What they may not see is neither read nor returned. */
export type May = (action: ProgramAction) => boolean;

export type RegistrantPayment = ObjectType<typeof registrantPaymentField>;

export interface CampRegistrant extends NamedParticipant, RegistrantPayment {
  registrationId: Id<'campRegistrations'>;
  registeredAt: number;
}

export function byName(
  a: { name: string; registeredAt: number },
  b: { name: string; registeredAt: number },
): number {
  return (
    a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.registeredAt - b.registeredAt
  );
}

export async function namedParticipants(
  ctx: Pick<QueryCtx, 'db' | 'runQuery'>,
  rows: readonly { userId: Id<'users'>; participant: Participant }[],
  may: May,
): Promise<NamedParticipant[]> {
  const userIds = [...new Set(rows.map(({ userId }) => userId))];
  const users = new Map<Id<'users'>, Doc<'users'>>();
  for (const user of await Promise.all(userIds.map((id) => ctx.db.get('users', id)))) {
    if (user) users.set(user._id, user);
  }
  const guardianIds = new Set(
    rows.flatMap(({ userId, participant }) =>
      participant.kind === 'minor' && users.has(userId) ? [users.get(userId)!.authUserId] : [],
    ),
  );
  const emails = may('viewGuardianContact') ? await authEmailsOf(ctx, [...guardianIds]) : null;
  return rows.map(({ userId, participant }): NamedParticipant => {
    const user = users.get(userId);
    if (participant.kind === 'self') return { name: user?.name ?? REMOVED_ACCOUNT_NAME };
    return {
      name: participant.minorName,
      ...(user && {
        guardian: {
          name: user.name,
          ...(emails && { email: emails.get(user.authUserId) ?? '' }),
        },
      }),
    };
  });
}

export async function campRegistrantsOf(
  ctx: Pick<QueryCtx, 'db' | 'runQuery'>,
  camp: Doc<'camps'>,
  session: Doc<'campSessions'>,
  may: May,
): Promise<CampRegistrant[]> {
  const registrations = await ctx.db
    .query('campRegistrations')
    .withIndex('by_sessionId_and_userId_and_participantKey', (q) => q.eq('sessionId', session._id))
    .take(session.places);
  const named = await namedParticipants(ctx, registrations, may);
  const price = campPlacePrice(camp, session);
  const payments = may('viewPaymentState')
    ? await Promise.all(
        registrations.map((registration) => registrantPayment(ctx, registration, price)),
      )
    : [];
  return registrations
    .map((registration, index): CampRegistrant => ({
      registrationId: registration._id,
      registeredAt: registration.createdAt,
      ...named[index],
      ...payments[index],
    }))
    .sort(byName);
}
