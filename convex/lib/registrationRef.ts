import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';

export const registrationIdFields = {
  campRegistrationId: v.optional(v.id('campRegistrations')),
  trainingRegistrationId: v.optional(v.id('trainingRegistrations')),
};

export const registrationRefValidator = v.union(
  v.object({ campRegistrationId: v.id('campRegistrations') }),
  v.object({ trainingRegistrationId: v.id('trainingRegistrations') }),
);

export type RegistrationRef =
  | { campRegistrationId: Id<'campRegistrations'> }
  | { trainingRegistrationId: Id<'trainingRegistrations'> };

export type RegistrationDoc = Doc<'campRegistrations'> | Doc<'trainingRegistrations'>;

export function isCampRegistration(
  registration: RegistrationDoc,
): registration is Doc<'campRegistrations'> {
  return 'campId' in registration;
}

export function registrationRef(registration: RegistrationDoc): RegistrationRef {
  return isCampRegistration(registration)
    ? { campRegistrationId: registration._id }
    : { trainingRegistrationId: registration._id };
}
