import { formatGameDay } from '../../../../convex/lib/leagueGameInput';

export interface ScheduleDay<Game> {
  date: string;
  heading: string;
  games: Game[];
}

/** The games come in date and time order, as both schedule queries return them. */
export function scheduleDays<Game extends { date: string }>(
  games: readonly Game[],
): ScheduleDay<Game>[] {
  const days: ScheduleDay<Game>[] = [];
  for (const game of games) {
    const last = days.at(-1);
    if (last?.date === game.date) last.games.push(game);
    else days.push({ date: game.date, heading: formatGameDay(game.date), games: [game] });
  }
  return days;
}
