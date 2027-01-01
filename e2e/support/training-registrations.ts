import { convexRun } from './convex';
import type { Tenant } from './tenant';
import type { TestUser } from './users';

type TrainingParticipant = { kind: 'self' } | { kind: 'minor'; minorName: string };

export async function seedTrainingRegistration(
  tenant: Tenant,
  trainingSlug: string,
  user: TestUser,
  participant: TrainingParticipant,
  date?: string,
): Promise<void> {
  await convexRun('testing:seedTrainingRegistration', {
    organizationSlug: tenant.slug,
    trainingSlug,
    email: user.email,
    participant,
    ...(date !== undefined && { date }),
  });
}

export async function seedTrainingWaitlistEntry(
  tenant: Tenant,
  trainingSlug: string,
  user: TestUser,
  participant: TrainingParticipant,
  date?: string,
): Promise<void> {
  await convexRun('testing:seedTrainingWaitlistEntry', {
    organizationSlug: tenant.slug,
    trainingSlug,
    email: user.email,
    participant,
    ...(date !== undefined && { date }),
  });
}
