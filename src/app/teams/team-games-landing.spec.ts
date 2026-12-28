import { forbiddenError, openAdmin } from '../organizations/admin/testing/admin-harness';
import { setBrowserOnline } from '../organizations/admin/testing/offline-view';
import { TeamGamesLanding } from './team-games-landing';
import { TeamPage } from './team-page';
import { SHARKS, TEAM_URL } from './testing/team-payment-harness';
import { NO_TEAM_GAMES, TEAM_GAMES } from './testing/team-games';

const GET = 'teams:getForMember';
const ROUTES = [{ path: 'app/teams/:teamId', component: TeamPage }];
const TEAM = { ...SHARKS, hasTeamPayment: false };

describe('TeamGamesLanding', () => {
  let o: Awaited<ReturnType<typeof openAdmin>>;
  let scrolled: ReturnType<typeof vi.fn<() => void>>;
  const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');

  beforeEach(() => {
    // jsdom has no scrollIntoView.
    scrolled = vi.fn<() => void>();
    Element.prototype.scrollIntoView = scrolled;
  });
  afterEach(() => {
    window.dispatchEvent(new Event('online'));
    vi.restoreAllMocks();
    if (original) Object.defineProperty(Element.prototype, 'scrollIntoView', original);
    else delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  const landing = () => o.harness.routeDebugElement!.injector.get(TeamGamesLanding);
  const panel = () => o.harness.routeNativeElement!.querySelector<HTMLElement>('section#games');
  const open = async (url = `${TEAM_URL}#games`) => {
    o = await openAdmin(ROUTES, url);
    o.acceptToken();
    await o.flush();
  };
  const answerTeam = async (team: object | null = TEAM) => {
    o.subscription(GET)!.emit(team);
    await o.flush();
  };
  const answerGames = async () => {
    o.subscription(TEAM_GAMES)!.emit(NO_TEAM_GAMES);
    await o.flush();
  };
  const expectLanded = () => {
    expect(landing().pending()).toBe(false);
    expect(scrolled.mock.contexts).toEqual([panel()]);
    expect(document.activeElement).toBe(panel());
  };
  const expectNothingLanded = () => {
    expect(landing().pending()).toBe(false);
    expect(scrolled).not.toHaveBeenCalled();
  };

  it('arms only for a team page opened with #games', async () => {
    await open();
    expect(landing().pending()).toBe(true);
    await o.harness.navigateByUrl('/app/teams/team_gulls');
    expect(landing().pending()).toBe(false);
    await o.harness.navigateByUrl(`${TEAM_URL}#games`);
    expect(landing().pending()).toBe(true);
    await o.harness.navigateByUrl('/app/teams/team_gulls#invite');
    expect(landing().pending()).toBe(false);
  });

  it('scrolls to the panel and focuses it once the games answer, and not again', async () => {
    await open();
    await answerTeam();
    expect(landing().pending()).toBe(true);
    expect(scrolled).not.toHaveBeenCalled();
    await answerGames();
    expectLanded();
    scrolled.mockClear();
    await answerGames();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('lands once the games have failed', async () => {
    await open();
    await answerTeam();
    o.subscription(TEAM_GAMES)!.fail(new Error('connect ECONNREFUSED'));
    await o.flush();
    expectLanded();
  });

  it('lands when the connection goes before the games answer', async () => {
    await open();
    await answerTeam();
    setBrowserOnline(false);
    o.convex.setConnected(false);
    await o.flush();
    expectLanded();
  });

  it('waits for the payment section above the panel', async () => {
    await open();
    await answerTeam({ ...TEAM, hasTeamPayment: true });
    await answerGames();
    expect(landing().pending()).toBe(true);
    o.subscription('payments:teamPayment')!.fail(new Error('connect ECONNREFUSED'));
    await o.flush();
    expectLanded();
  });

  it.each([
    ['a tournament team, which has no Games panel', { ...TEAM, season: undefined }],
    ['a team that is not found', null],
  ])('settles with no scroll for %s', async (_name, team) => {
    await open();
    await answerTeam(team);
    expectNothingLanded();
    expect(panel()).toBeNull();
  });

  it('settles with no scroll on the no-access view', async () => {
    await open();
    o.subscription(GET)!.fail(forbiddenError());
    await o.flush();
    expectNothingLanded();
  });

  it('does not land after the user scrolls', async () => {
    await open();
    document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
    await answerTeam();
    await answerGames();
    expectNothingLanded();
    expect(document.activeElement).not.toBe(panel());
  });
});
