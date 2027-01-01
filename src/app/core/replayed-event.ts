import { EventPhase } from '@angular/core/primitives/event-dispatch';

export function isReplayedEvent(event: Event): boolean {
  return event.eventPhase === EventPhase.REPLAY;
}
