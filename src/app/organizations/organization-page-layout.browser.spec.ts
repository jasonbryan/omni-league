import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NO_DIVISION_FILTERS } from '../../../convex/lib/leagueFilters';
import { DESKTOP, PHONE, setScreen, settleLayout } from '../core/testing/browser/screen';
import { filterGroups } from './division-filters';
import { OrganizationOverview } from './organization-overview';
import { OrganizationSkeleton } from './organization-skeleton';
import { GULF_COAST } from './testing/pages';

const FACETS = [
  { gender: 'coed', playersPerSide: 4, level: 'bb', ageGroup: 'adult' },
  { gender: 'mens', playersPerSide: 11, level: 'rec', ageGroup: 'adult' },
] as const;

async function showPage(): Promise<HTMLElement> {
  const fixture: ComponentFixture<OrganizationOverview> =
    TestBed.createComponent(OrganizationOverview);
  const { leagues, locations, ...page } = GULF_COAST;
  const inputs = {
    page,
    leagues,
    locations,
    openSeasons: [],
    openTournaments: [],
    openCamps: [],
    facets: FACETS,
    filterGroups: filterGroups(FACETS, NO_DIVISION_FILTERS, undefined),
    now: Date.parse('2027-04-01T18:00:00Z'),
  };
  for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
  await fixture.whenStable();
  await settleLayout();
  return fixture.nativeElement as HTMLElement;
}

async function showSkeleton(): Promise<HTMLElement> {
  const fixture = TestBed.createComponent(OrganizationSkeleton);
  await fixture.whenStable();
  await settleLayout();
  return fixture.nativeElement as HTMLElement;
}

const rules = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>(':scope div, :scope nav')].filter(
    (element) =>
      element.closest('section, [data-slot="card"]') === null &&
      parseFloat(getComputedStyle(element).borderBottomWidth) > 0,
  );

describe('the organization page’s layout in a browser', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

  it('puts the chips, the filters, and the count in one block with one rule under it', async () => {
    await setScreen(DESKTOP);
    const root = await showPage();
    expect(rules(root)).toHaveLength(1);
    const [rule] = rules(root);
    expect(rule.querySelector('[data-filter-buttons]')).not.toBeNull();
    const chips = root.querySelector('nav[aria-label="Sports"]')!;
    expect(chips.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      rule.getBoundingClientRect().top,
    );
  });

  it('gives the programs the full width of a desktop, with Locations below them', async () => {
    await setScreen(DESKTOP);
    const root = await showPage();
    const leagues = root.querySelector('#leagues')!.getBoundingClientRect();
    const locations = root.querySelector('#locations')!.getBoundingClientRect();
    expect(locations.top).toBeGreaterThanOrEqual(leagues.bottom);
    expect(locations.left).toBe(leagues.left);
    expect(locations.width).toBe(leagues.width);
  });

  it.each([
    ['a phone', PHONE],
    ['a desktop', DESKTOP],
  ])('on %s, reserves the height of the filter bar while it loads', async (_, screen) => {
    await setScreen(screen);
    const skeleton = await showSkeleton();
    const reserved = skeleton
      .querySelector('[data-testid="filters-skeleton"]')!
      .getBoundingClientRect().height;
    skeleton.remove();
    const page = await showPage();
    const form = page.querySelector('app-league-filters form')!.getBoundingClientRect().height;
    expect(form).toBeCloseTo(reserved, 0);
  });
});
