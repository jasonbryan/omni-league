import type { FunctionReturnType } from 'convex/server';
import type { api } from '../../core/data/convex';

export type CoachRow = FunctionReturnType<typeof api.programCoaches.listForManagement>[number];
type CoachKeeps = NonNullable<CoachRow['access'] | CoachRow['invite']>['keeps'];

const WITHOUT_COACHING: Record<
  'access' | 'invite',
  Record<CoachKeeps, (noun: string) => string>
> = {
  access: {
    program: (noun) => `They also manage this ${noun}, so they keep their access to it.`,
    other: (noun) =>
      `Their access to this ${noun} ends at once. They stay on the staff for what else they manage or coach.`,
    nothing: (noun) =>
      `Their access to this ${noun} ends at once. They manage and coach nothing else, so they leave the staff.`,
  },
  invite: {
    program: (noun) => `Their invite still works, because it also lets them manage this ${noun}.`,
    other: (noun) =>
      `Their invite will no longer include this ${noun}. It still works for what else it includes.`,
    nothing: () => 'Their invite is revoked, and its link stops working at once.',
  },
};

/** What someone with access, or an invite, still has once they stop coaching the program. */
export function withoutCoachingText({ access, invite }: CoachRow, noun: string): string {
  if (access) return WITHOUT_COACHING.access[access.keeps](noun);
  return invite ? WITHOUT_COACHING.invite[invite.keeps](noun) : '';
}
