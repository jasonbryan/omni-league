import { forbiddenError, openAdmin, text } from './testing/admin-harness';
import { setBrowserOnline } from './testing/offline-view';
import { CampAddSessionLanding } from './camp-add-session-landing';
import {
  AS_ORGANIZER,
  CAMP,
  CAMPS_BASE,
  CAMP_ROUTES,
  CAMP_URL,
  GET_CAMP,
  LIST_SESSIONS,
} from './testing/camp-harness';

const OTHER_URL = `${CAMPS_BASE}/fall-break-camp`;
const OTHER = { ...CAMP, campId: 'cp_fall', name: 'Fall Break Camp', slug: 'fall-break-camp' };

describe('CampAddSessionLanding', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;

  afterEach(() => vi.restoreAllMocks());

  async function open(url: string) {
    o = await openAdmin(CAMP_ROUTES, url);
    o.acceptToken();
    await o.flush();
  }

  const landing = () => o.harness.routeDebugElement!.injector.get(CampAddSessionLanding);
  const main = () => o.harness.routeNativeElement!.querySelector<HTMLElement>('main')!;
  const panel = () => document.querySelector('#add-session');
  const name = () => document.querySelector<HTMLInputElement>('#add-session #name');
  const answer = async (camp: object | null = CAMP) => {
    o.subscription(GET_CAMP)!.emit(camp);
    await o.flush();
    o.subscription(LIST_SESSIONS)?.emit([]);
    await o.flush();
  };
  const expectLanded = () => {
    expect(landing().pending()).toBe(false);
    expect(panel()).not.toBeNull();
    expect(document.activeElement).toBe(name());
  };
  const expectNotLandedYet = () => {
    expect(landing().pending()).toBe(true);
    expect(panel()).toBeNull();
  };
  const expectNothingLanded = () => {
    expect(landing().pending()).toBe(false);
    expect(panel()).toBeNull();
    expect(main().contains(document.activeElement) && document.activeElement !== main()).toBe(
      false,
    );
  };

  async function closePanel() {
    document.querySelector<HTMLElement>('[aria-label="Close"]')!.click();
    await o.flush();
    expect(panel()).toBeNull();
  }

  describe('arming', () => {
    it('arms for a camp page opened with #add-session', async () => {
      await open(`${CAMP_URL}#add-session`);
      expect(landing().pending()).toBe(true);
    });

    it.each([
      ['no fragment', CAMP_URL],
      ['another fragment', `${CAMP_URL}#sessions`],
    ])('does not arm for %s', async (_label, url) => {
      await open(url);
      expect(landing().pending()).toBe(false);
    });
  });

  describe('landing', () => {
    it('waits for the camp and then its sessions, then opens the form and focuses Name', async () => {
      await open(`${CAMP_URL}#add-session`);
      o.subscription(GET_CAMP)!.emit(CAMP);
      await o.flush();
      expectNotLandedYet();
      o.subscription(LIST_SESSIONS)!.emit([]);
      await o.flush();
      expectLanded();
    });

    it('opens the form when the sessions fail, and not again when they answer later', async () => {
      await open(`${CAMP_URL}#add-session`);
      o.subscription(GET_CAMP)!.emit(CAMP);
      await o.flush();
      o.subscription(LIST_SESSIONS)!.fail(new Error('Server Error'));
      await o.flush();
      expect(main().querySelector('#sessions [data-slot="alert"]')).not.toBeNull();
      expectLanded();
      await closePanel();
      o.subscription(LIST_SESSIONS)!.emit([]);
      await o.flush();
      expect(panel()).toBeNull();
    });

    it('does not open again when the camp changes after it was closed', async () => {
      await open(`${CAMP_URL}#add-session`);
      await answer();
      await closePanel();
      await answer({ ...CAMP, minimumAge: 10 });
      expect(panel()).toBeNull();
    });

    it('waits through the not-saved view, then lands on the form once the connection and the camp return', async () => {
      await open(`${CAMP_URL}#add-session`);
      setBrowserOnline(false);
      await o.flush();
      expect(main().querySelector('app-not-saved-view')).not.toBeNull();
      expect(landing().pending()).toBe(true);
      setBrowserOnline(true);
      await answer();
      expectLanded();
    });

    it('lands on the form once when the sessions go offline before they answer, and not again when the connection returns', async () => {
      await open(`${CAMP_URL}#add-session`);
      setBrowserOnline(false);
      o.subscription(GET_CAMP)!.emit(CAMP);
      await o.flush();
      expect(main().querySelector('#sessions [data-slot="offline-line"]')).not.toBeNull();
      expectLanded();
      await closePanel();
      setBrowserOnline(true);
      await o.flush();
      o.subscription(LIST_SESSIONS)!.emit([]);
      await o.flush();
      expect(panel()).toBeNull();
    });

    it('lands for an assigned league organizer too', async () => {
      await open(`${CAMP_URL}#add-session`);
      await answer(AS_ORGANIZER);
      expectLanded();
    });
  });

  describe('nothing to land on', () => {
    it('settles on the not-found view', async () => {
      await open(`${CAMP_URL}#add-session`);
      await answer(null);
      expectNothingLanded();
    });

    it('settles on the no-access view', async () => {
      await open(`${CAMP_URL}#add-session`);
      o.subscription(GET_CAMP)!.fail(forbiddenError());
      await o.flush();
      expectNothingLanded();
    });

    it('settles on the error view', async () => {
      await open(`${CAMP_URL}#add-session`);
      o.subscription(GET_CAMP)!.fail(new Error('connect ECONNREFUSED'));
      await o.flush();
      expectNothingLanded();
    });
  });

  describe('cancelling', () => {
    it('does not land after a scroll while the camp query is held', async () => {
      await open(`${CAMP_URL}#add-session`);
      document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
      expect(landing().pending()).toBe(false);
      await answer();
      expect(panel()).toBeNull();
    });

    it('does not land after a scroll between the camp answering and its sessions answering', async () => {
      await open(`${CAMP_URL}#add-session`);
      o.subscription(GET_CAMP)!.emit(CAMP);
      await o.flush();
      document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
      expect(landing().pending()).toBe(false);
      o.subscription(LIST_SESSIONS)!.emit([]);
      await o.flush();
      expect(panel()).toBeNull();
    });

    it('keeps the landing when <main> takes focus', async () => {
      await open(`${CAMP_URL}#add-session`);
      main().focus();
      expect(landing().pending()).toBe(true);
      await answer();
      expectLanded();
    });
  });

  describe('arriving at another camp', () => {
    it('lands on the form of camp B when the page already shows A and the link carries #add-session', async () => {
      await open(CAMP_URL);
      await answer();
      expect(landing().pending()).toBe(false);
      await o.harness.navigateByUrl(`${OTHER_URL}#add-session`);
      await o.flush();
      expect(landing().pending()).toBe(true);
      o.subscription(GET_CAMP)!.emit(OTHER);
      await o.flush();
      expect(text(main().querySelector('h1'))).toBe(OTHER.name);
      expectNotLandedYet();
      o.subscription(LIST_SESSIONS)!.emit([]);
      await o.flush();
      expectLanded();
    });

    it('does not arm on a change of fragment alone on the same camp', async () => {
      await open(CAMP_URL);
      await answer();
      await o.harness.navigateByUrl(`${CAMP_URL}#add-session`);
      await o.flush();
      expect(landing().pending()).toBe(false);
      expect(panel()).toBeNull();
    });
  });
});
