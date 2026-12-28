import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { expectNoAxeViolations, expectReflow } from '../../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout } from '../../core/testing/browser/screen';
import { PublicSeasonContent } from './public-season-content';
import { PublicSeasonSkeleton } from './public-season-skeleton';
import { SCHEDULE, STANDINGS, SUMMER_2027, SUMMER_2027_VIEW } from './testing/season-data';

const BEFORE_DEADLINE = Date.parse('2027-04-01T18:00:00Z');

async function shown(fixture: ComponentFixture<unknown>): Promise<HTMLElement> {
  await fixture.whenStable();
  await settleLayout();
  return fixture.nativeElement as HTMLElement;
}

function loaded(season = SUMMER_2027): Promise<HTMLElement> {
  const fixture = TestBed.createComponent(PublicSeasonContent);
  fixture.componentRef.setInput('view', { ...SUMMER_2027_VIEW, season });
  fixture.componentRef.setInput('schedule', { state: 'answered', games: SCHEDULE });
  fixture.componentRef.setInput('standings', { state: 'answered', standings: STANDINGS });
  fixture.componentRef.setInput('retryHref', '/');
  fixture.componentRef.setInput('now', BEFORE_DEADLINE);
  return shown(fixture);
}

const loading = () => shown(TestBed.createComponent(PublicSeasonSkeleton));

const heightOf = (root: HTMLElement, selector: string) =>
  root.querySelector(selector)!.getBoundingClientRect().height;

describe('the Season details in a browser', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

  it.each([
    ['a phone', PHONE],
    ['a desktop', DESKTOP],
  ])(
    'on %s, have no accessibility violation loaded or loading, and keep their height when they arrive',
    async (_, screen) => {
      await setScreen(screen);
      const skeleton = await loading();
      await expectNoAxeViolations(skeleton);
      const reserved = heightOf(skeleton, '[data-testid="season-skeleton-details"] > div');
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideRouter([])] });
      const content = await loaded();
      await expectNoAxeViolations(content);
      expect(content.querySelector('dl')!.textContent).toContain('Team $400.00');
      expect(heightOf(content, 'dl')).toBeCloseTo(reserved, 0);
    },
  );

  it('have no horizontal scroll at 320px with the longest price line', async () => {
    await setScreen(PHONE);
    await loaded({
      ...SUMMER_2027,
      teamPriceCents: 1_000_000,
      playerPriceCents: 1_000_000,
      feeShownToPayer: true,
    });
    await expectReflow();
  });
});
