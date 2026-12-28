import { seasonDates } from './league/season-dates';
import type { PublicOpenCampRows } from './organization-path';
import { campSessionPriceLine } from './program-price-lines';
import { compare } from './season-status';

type OpenCampSession = PublicOpenCampRows[number];
type SomeSessions = readonly [OpenCampSession, ...OpenCampSession[]];

export interface OpenCampOffer {
  /** The sessions with places left, or every one when all are full, in the order given. */
  readonly sessions: SomeSessions;
  readonly full: boolean;
}

const VARIED_PRICE = 'Price depends on the session';

function isSome(sessions: readonly OpenCampSession[]): sessions is SomeSessions {
  return sessions.length > 0;
}

/** One offer per camp, in the order of each camp's first session. */
export function openCampOffers(sessions: PublicOpenCampRows): OpenCampOffer[] {
  const byCamp = new Map<string, OpenCampSession[]>();
  for (const session of sessions) {
    byCamp.set(session.slug, [...(byCamp.get(session.slug) ?? []), session]);
  }
  return [...byCamp.values()].flatMap((all): OpenCampOffer[] => {
    const withPlaces = all.filter((session) => session.placesLeft > 0);
    if (isSome(withPlaces)) return [{ sessions: withPlaces, full: false }];
    return isSome(all) ? [{ sessions: all, full: true }] : [];
  });
}

export function campOfferDates(sessions: SomeSessions): string {
  const starts = sessions.map((session) => session.startDate).sort(compare);
  const ends = sessions.map((session) => session.endDate).sort(compare);
  return seasonDates(starts[0], ends[ends.length - 1]);
}

/** Undefined while any session's price is unknown, as in a copy saved before camps had prices. */
export function campOfferPrice(sessions: SomeSessions): string | undefined {
  const lines = sessions.map((session) => campSessionPriceLine(session, session));
  if (lines.includes(undefined)) return undefined;
  return new Set(lines).size === 1 ? lines[0] : VARIED_PRICE;
}
