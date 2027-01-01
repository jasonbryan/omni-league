import type { AlertText } from '../organizations/admin/alert-text';

export function joiningPausedText(program: 'season' | 'tournament'): AlertText {
  return { title: `Joining this ${program} is paused.`, description: 'Ask the organizer.' };
}

export function registeringPausedText(program: 'camp' | 'training'): AlertText {
  return { title: `Registering for this ${program} is paused.`, description: 'Ask the organizer.' };
}
