import {
  registrationIsOpen,
  seasonPhase,
  dateAtUtcMinus12,
} from '../../../convex/lib/registration';
import type { HlmBadgeVariant } from '../ui/badge';
import { seasonDates } from './league/season-dates';
import type { PublicCampRows, PublicOpenCampRows } from './organization-path';
import { BADGE_TEXT, closesText, compare, FULL_BADGE_TEXT } from './season-status';

type CampSession = PublicCampRows[number]['sessions'][number];

export interface CampStatusLine {
  badge: string;
  badgeVariant: HlmBadgeVariant;
  registrationOpen: boolean;
  text: string;
}

/** The query keeps the camps whose last session had not ended when it ran; the page drops one that has ended since. */
export function upcomingCamps<
  T extends { lastSessionEndDate: string; sessions: readonly unknown[] },
>(camps: readonly T[], nowMs: number): T[] {
  const today = dateAtUtcMinus12(nowMs);
  return camps.filter((camp) => camp.lastSessionEndDate >= today && camp.sessions.length > 0);
}

/** The sessions come in start order, so the first that has not ended is the earliest to come. */
export function nextCampSession(
  sessions: readonly CampSession[],
  nowMs: number,
): CampSession | undefined {
  const today = dateAtUtcMinus12(nowMs);
  return sessions.find((session) => session.endDate >= today) ?? sessions.at(-1);
}

/** A full, in-progress, or closed next session must not hide the Register link of a later open one, and a session with room comes before a waitlist. */
export function shownCampSession(
  sessions: readonly CampSession[],
  nowMs: number,
): CampSession | undefined {
  return (
    sessions.find((session) => registrationIsOpen(session, nowMs) && session.placesLeft > 0) ??
    sessions.find((session) => registrationIsOpen(session, nowMs)) ??
    nextCampSession(sessions, nowMs)
  );
}

/** Follows the season status, and a full session keeps its Register link because the camp page offers the waitlist there. */
export function campStatus(next: CampSession, nowMs: number): CampStatusLine {
  const phase = seasonPhase(next, nowMs);
  const registrationOpen = phase === 'registrationOpen';
  const full = registrationOpen && next.placesLeft === 0;
  const dates = seasonDates(next.startDate, next.endDate);
  return {
    badge: full ? FULL_BADGE_TEXT : BADGE_TEXT[phase],
    badgeVariant: full ? 'outline' : registrationOpen ? 'secondary' : 'muted',
    registrationOpen,
    text: !registrationOpen
      ? dates
      : full
        ? `${dates} · waitlist open`
        : `${dates} · closes ${closesText(next.registrationDeadline)}`,
  };
}

export function openCampSessionsBySoonestDeadline(
  sessions: PublicOpenCampRows,
  nowMs: number,
): PublicOpenCampRows {
  return sessions
    .filter((session) => registrationIsOpen(session, nowMs))
    .sort(
      (a, b) =>
        compare(a.registrationDeadline, b.registrationDeadline) ||
        compare(a.name, b.name) ||
        compare(a.sessionName, b.sessionName),
    );
}
