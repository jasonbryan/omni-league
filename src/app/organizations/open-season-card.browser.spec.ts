import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { expectNoAxeViolations } from '../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout } from '../core/testing/browser/screen';
import { OrganizationOverview } from './organization-overview';
import type { PublicOpenSeasonRows } from './organization-path';
import { GULF_COAST } from './testing/pages';

const OPEN_SEASON: PublicOpenSeasonRows[number] = {
  name: 'Summer 2027',
  slug: 'summer-2027',
  startDate: '2027-06-06',
  endDate: '2027-08-29',
  registrationDeadline: '2027-05-23',
  minimumRosterSize: 4,
  isFull: false,
  teamPriceCents: 40000,
  playerPriceCents: 0,
  feeShownToPayer: false,
  league: {
    name: 'Sunday Reverse Coed 4s',
    slug: 'sunday-reverse-coed-4s',
    sportName: 'Beach volleyball',
    divisionLabel: 'Coed · 4v4 · BB',
    locationNames: ['North Beach Sand Courts'],
  },
};

describe('an open season’s card in a browser', () => {
  let fixture: ComponentFixture<OrganizationOverview>;
  let root: HTMLElement;

  async function show(openSeasons: PublicOpenSeasonRows | undefined): Promise<void> {
    fixture.componentRef.setInput('openSeasons', openSeasons);
    await fixture.whenStable();
    await settleLayout();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(OrganizationOverview);
    root = fixture.nativeElement as HTMLElement;
    const { leagues, locations, ...page } = GULF_COAST;
    const inputs = {
      page,
      leagues,
      locations,
      openTournaments: [],
      openCamps: [],
      expectedOpenSeasons: 1,
      now: Date.parse('2027-04-01T18:00:00Z'),
    };
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
  });

  it.each([
    ['a phone', PHONE],
    ['a desktop', DESKTOP],
  ])(
    'on %s, has no accessibility violation loaded or loading, and keeps its height when it arrives',
    async (_, screen) => {
      await setScreen(screen);
      const cardHeight = () => {
        const cards = root.querySelectorAll('#registration-open [data-slot="card"]');
        expect(cards).toHaveLength(1);
        return cards[0].getBoundingClientRect().height;
      };

      await show(undefined);
      expect(root.querySelector('app-open-seasons-skeleton')).not.toBeNull();
      await expectNoAxeViolations(root);
      const reserved = cardHeight();

      await show([OPEN_SEASON]);
      expect(root.querySelector('#registration-open')!.textContent).toContain('Team $400.00');
      await expectNoAxeViolations(root);
      expect(cardHeight()).toBeCloseTo(reserved, 0);
    },
  );
});
