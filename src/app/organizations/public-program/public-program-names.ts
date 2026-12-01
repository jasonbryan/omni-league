import type { ProgramType } from '../../../../convex/lib/programs';

export type PublicProgramType = Extract<ProgramType, 'tournament' | 'camp' | 'training'>;

interface Named {
  slug: string;
  name: string;
}

/** The history state a link writes: the organization, and the program under its type's key. */
export type PublicProgramNames = { organization: Named } & Partial<
  Record<PublicProgramType, Named>
>;

export function publicProgramNames(
  type: PublicProgramType,
  organization: Named,
  program: Named,
): PublicProgramNames {
  return {
    organization: { slug: organization.slug, name: organization.name },
    [type]: { slug: program.slug, name: program.name },
  };
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function readNamed(value: unknown): Named | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { slug, name } = value as Record<string, unknown>;
  return isText(slug) && isText(name) ? { slug, name } : undefined;
}

/**
 * Navigation state is whatever the history entry holds, so the names are used only when each field is
 * text and the slugs are the route's: a stale or edited entry falls back to the plain skeleton.
 */
export function readPublicProgramNames(
  type: PublicProgramType,
  state: unknown,
  route: { orgSlug: string; slug: string },
): PublicProgramNames | undefined {
  if (typeof state !== 'object' || state === null) return undefined;
  const { organization, [type]: program } = state as Record<string, unknown>;
  const org = readNamed(organization);
  const named = readNamed(program);
  if (!org || !named) return undefined;
  if (org.slug !== route.orgSlug || named.slug !== route.slug) return undefined;
  return publicProgramNames(type, org, named);
}
