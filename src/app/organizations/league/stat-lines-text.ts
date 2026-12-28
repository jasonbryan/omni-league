import type { StatField } from '../../../../convex/lib/sports';
import type { StatValues } from '../../../../convex/lib/statLineInput';

export const STAT_LINES_TEXTS = {
  checkConnection: 'Check your connection and try again.',
  paymentDue: 'Players can be added once their fee is paid.',
  kept: "These stat lines stay as they are, because the player isn't active on the team now.",
  save: {
    offline: "Your stat lines are still here. Try again when you're connected.",
    failed: 'The stat lines could not be saved.',
    done: {
      title: 'Stat lines saved.',
      description: "The season's teams and organizers can see them.",
    },
  },
  undo: {
    offline: "The stat lines are unchanged. Try again when you're connected.",
    failed: 'The stat lines could not be undone.',
    changed: 'Someone else changed them first. The table shows their stat lines now.',
    done: {
      title: 'Stat lines undone.',
      description: 'The team has its earlier stat lines again.',
    },
  },
} as const;

/** `Lena Ortiz: Aces 1, Kills 4`, and the name alone in a sport with no stats. */
export function keptLineText(
  fields: readonly StatField[],
  { name, values }: { name: string; values: StatValues },
): string {
  if (fields.length === 0) return name;
  return `${name}: ${fields.map(({ key, label }) => `${label} ${values[key] ?? 0}`).join(', ')}`;
}
