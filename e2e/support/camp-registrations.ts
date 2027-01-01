import { convexRun } from './convex';
import type { Tenant } from './tenant';
import type { TestUser } from './users';

type CampParticipant = { kind: 'self' } | { kind: 'minor'; minorName: string };

export async function seedCampRegistration(
  tenant: Tenant,
  campSlug: string,
  sessionName: string,
  user: TestUser,
  participant: CampParticipant,
): Promise<void> {
  await convexRun('testing:seedCampRegistration', {
    organizationSlug: tenant.slug,
    campSlug,
    sessionName,
    email: user.email,
    participant,
  });
}

export async function seedCampWaitlistEntry(
  tenant: Tenant,
  campSlug: string,
  sessionName: string,
  user: TestUser,
  participant: CampParticipant,
): Promise<void> {
  await convexRun('testing:seedCampWaitlistEntry', {
    organizationSlug: tenant.slug,
    campSlug,
    sessionName,
    email: user.email,
    participant,
  });
}
