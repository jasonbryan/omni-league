import { registrationIsOpen } from '../../../../convex/lib/registration';
import { formatCalendarDate } from '../../../../convex/lib/seasonInput';
import type { PublicTournamentData } from './public-tournament-view';

export type TournamentRegistrationCard =
  | { kind: 'open'; closes: string }
  | { kind: 'full'; closes: string }
  | { kind: 'closed'; deadline: string };

export function tournamentRegistrationCard(
  tournament: Pick<PublicTournamentData, 'registrationDeadline' | 'startDate' | 'isFull'>,
  nowMs: number,
): TournamentRegistrationCard {
  const deadline = formatCalendarDate(tournament.registrationDeadline);
  if (!registrationIsOpen(tournament, nowMs)) return { kind: 'closed', deadline };
  return tournament.isFull
    ? { kind: 'full', closes: deadline }
    : { kind: 'open', closes: deadline };
}
