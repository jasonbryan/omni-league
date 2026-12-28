import type { AlertText } from '../organizations/admin/alert-text';

/** Names no reason: a player learns nothing of the organization's platform bill. */
export function joiningPausedText(program: 'season' | 'tournament'): AlertText {
  return { title: `Joining this ${program} is paused.`, description: 'Ask the organizer.' };
}

/** Names no reason, as joining does. */
export function registeringPausedText(program: 'camp' | 'training'): AlertText {
  return { title: `Registering for this ${program} is paused.`, description: 'Ask the organizer.' };
}
