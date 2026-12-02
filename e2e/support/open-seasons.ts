import { addCalendarDays, dateAtUtcMinus12 } from '../../convex/lib/registration';
import { slugify } from '../../convex/lib/slugs';
import { sportName } from '../../convex/lib/sports';
import { DEMO, DEMO_CAMPS, DEMO_RUN_SEASONS, DEMO_TOURNAMENTS } from '../../convex/seed';
import type { PublicOpenSeasonRows } from '../../src/app/organizations/organization-path';
import { compare, openSeasonsBySoonestDeadline } from '../../src/app/organizations/season-status';

export interface ExpectedOpenCard {
  title: string;
  subtitle: string;
}

type OpenSeasonRow = PublicOpenSeasonRows[number];
type SeasonFields = Pick<
  OpenSeasonRow,
  'name' | 'slug' | 'startDate' | 'endDate' | 'registrationDeadline' | 'minimumRosterSize'
>;

/**
 * The Registration open cards that `seed:demo` gives an organization's page at `nowMs`, in page
 * order. Every demo season is dated from `runMs`, the time the seed ran, which is `nowMs` unless a
 * kept deployment was seeded earlier.
 */
export function expectedOpenCards(
  orgSlug: string,
  nowMs: number,
  runMs = nowMs,
): ExpectedOpenCard[] {
  return openSeasonRows(orgSlug, nowMs, runMs).map((row) => ({
    title: row.league.name,
    subtitle: row.name,
  }));
}

function openSeasonRows(orgSlug: string, nowMs: number, runMs: number): OpenSeasonRow[] {
  const tenant = DEMO.find((t) => t.organization.slug === orgSlug);
  if (tenant === undefined) throw new Error(`No demo organization has the slug ${orgSlug}`);
  const publishedLeagues = new Map(
    tenant.leagues
      .filter((league) => (league.status ?? 'published') === 'published')
      .map((league) => [slugify(league.name), league]),
  );
  const rows: OpenSeasonRow[] = [];
  const addRow = (leagueSlug: string, season: SeasonFields) => {
    const league = publishedLeagues.get(leagueSlug);
    if (league === undefined) return;
    rows.push({
      ...season,
      league: {
        name: league.name,
        slug: leagueSlug,
        sportName: sportName(league.sport),
        locationNames: [...league.locations],
      },
    });
  };
  const today = dateAtUtcMinus12(runMs);
  for (const run of DEMO_RUN_SEASONS) {
    if (run.organizationSlug !== orgSlug || (run.status ?? 'published') !== 'published') continue;
    addRow(run.leagueSlug, {
      name: run.name,
      slug: run.slug,
      startDate: addCalendarDays(today, run.startDaysFromRun),
      endDate: addCalendarDays(today, run.endDaysFromRun),
      registrationDeadline: addCalendarDays(today, run.deadlineDaysFromRun),
      minimumRosterSize: run.playersPerSide,
    });
  }
  return openSeasonsBySoonestDeadline(rows, nowMs);
}

export function expectedRegistrationOpenCards(
  orgSlug: string,
  nowMs: number,
  runMs = nowMs,
): ExpectedOpenCard[] {
  const today = dateAtUtcMinus12(nowMs);
  const runToday = dateAtUtcMinus12(runMs);
  const cards = openSeasonRows(orgSlug, nowMs, runMs).map((row) => ({
    deadline: row.registrationDeadline,
    title: row.league.name,
    subtitle: row.name,
  }));
  for (const tournament of DEMO_TOURNAMENTS) {
    const deadline = addCalendarDays(runToday, tournament.deadlineDaysFromRun);
    const start = addCalendarDays(runToday, tournament.startDaysFromRun);
    if (tournament.organizationSlug !== orgSlug || tournament.status !== 'published') continue;
    if (today > deadline || today >= start) continue;
    cards.push({ deadline, title: tournament.name, subtitle: 'Tournament' });
  }
  for (const camp of DEMO_CAMPS) {
    if (camp.organizationSlug !== orgSlug || camp.published !== true) continue;
    for (const session of camp.sessions) {
      const start = addCalendarDays(runToday, session.startDaysFromRun);
      const deadline = addCalendarDays(start, -session.deadlineDaysBeforeStart);
      if (today > deadline || today >= start) continue;
      cards.push({ deadline, title: camp.name, subtitle: session.name });
    }
  }
  return cards
    .sort(
      (a, b) =>
        compare(a.deadline, b.deadline) ||
        compare(a.title, b.title) ||
        compare(a.subtitle, b.subtitle),
    )
    .map(({ title, subtitle }) => ({ title, subtitle }));
}
