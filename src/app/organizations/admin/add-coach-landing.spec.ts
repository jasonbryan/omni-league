import type { Routes } from '@angular/router';
import { AddCoachLanding, CoachesLanding } from './add-coach-landing';
import { forbiddenError, openAdmin } from './testing/admin-harness';
import {
  AS_ORGANIZER,
  CAMP,
  CAMPS_BASE,
  CAMP_ROUTES,
  CAMP_URL,
  GET_CAMP,
  LIST_COACHES,
  LIST_SESSIONS,
} from './testing/camp-harness';
import { setBrowserOnline } from './testing/offline-view';
import {
  GET_TRAINING,
  LIST_CLASSES,
  TRAINING,
  TRAINING_ROUTES,
  TRAINING_URL,
} from './testing/training-harness';

describe('AddCoachLanding', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;

  afterEach(() => setBrowserOnline(true));

  async function open(url: string, routes: Routes = CAMP_ROUTES) {
    o = await openAdmin(routes, url);
    o.acceptToken();
    await o.flush();
  }

  async function answerCamp(camp: object | null = CAMP) {
    o.subscription(GET_CAMP)!.emit(camp);
    await o.flush();
    o.subscription(LIST_SESSIONS)?.emit([]);
    await o.flush();
  }

  async function answerCoaches() {
    o.subscription(LIST_COACHES)!.emit([]);
    await o.flush();
  }

  const landing = () => o.harness.routeDebugElement!.injector.get(AddCoachLanding);
  const panel = () => document.querySelector('#add-coach');
  const expectLanded = () => {
    expect(landing().pending()).toBe(false);
    expect(document.activeElement).toBe(document.querySelector('#add-coach #coach-name'));
    expect(panel()).not.toBeNull();
  };

  async function closePanel() {
    document.querySelector<HTMLElement>('[aria-label="Close"]')!.click();
    await o.flush();
    expect(panel()).toBeNull();
  }

  it.each([
    ['no fragment', CAMP_URL],
    ['another fragment', `${CAMP_URL}#add-session`],
  ])('does not arm for %s', async (_label, url) => {
    await open(url);
    expect(landing().pending()).toBe(false);
  });

  it('waits for the camp and then its coaches, then opens the form and focuses Name', async () => {
    await open(`${CAMP_URL}#add-coach`);
    await answerCamp();
    expect(landing().pending()).toBe(true);
    expect(panel()).toBeNull();
    await answerCoaches();
    expectLanded();
  });

  it('opens the form of a training program the same way', async () => {
    await open(`${TRAINING_URL}#add-coach`, TRAINING_ROUTES);
    o.subscription(GET_TRAINING)!.emit(TRAINING);
    await o.flush();
    o.subscription(LIST_CLASSES)!.emit([]);
    await answerCoaches();
    expectLanded();
  });

  it('opens the form when the coaches fail, and not again when they answer later', async () => {
    await open(`${CAMP_URL}#add-coach`);
    await answerCamp();
    o.subscription(LIST_COACHES)!.fail(new Error('Server Error'));
    await o.flush();
    expectLanded();
    await closePanel();
    await answerCoaches();
    expect(panel()).toBeNull();
  });

  it('settles with no form for a manager, who cannot add a coach', async () => {
    await open(`${CAMP_URL}#add-coach`);
    await answerCamp(AS_ORGANIZER);
    await answerCoaches();
    expect(landing().pending()).toBe(false);
    expect(panel()).toBeNull();
  });

  it('settles on the not-found view', async () => {
    await open(`${CAMP_URL}#add-coach`);
    await answerCamp(null);
    expect(landing().pending()).toBe(false);
    expect(panel()).toBeNull();
  });

  it('settles on the no-access view of a training program', async () => {
    await open(`${TRAINING_URL}#add-coach`, TRAINING_ROUTES);
    o.subscription(GET_TRAINING)!.fail(forbiddenError());
    await o.flush();
    expect(landing().pending()).toBe(false);
    expect(panel()).toBeNull();
  });

  it('does not land after a scroll while the coaches are held', async () => {
    await open(`${CAMP_URL}#add-coach`);
    await answerCamp();
    document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
    await answerCoaches();
    expect(panel()).toBeNull();
  });

  it('lands on another camp the page changes to, and not on a change of fragment alone', async () => {
    await open(CAMP_URL);
    await answerCamp();
    await answerCoaches();
    await o.harness.navigateByUrl(`${CAMP_URL}#add-coach`);
    await o.flush();
    expect(landing().pending()).toBe(false);
    await o.harness.navigateByUrl(`${CAMPS_BASE}/fall-break-camp#add-coach`);
    await o.flush();
    expect(landing().pending()).toBe(true);
    await answerCamp({ ...CAMP, campId: 'cp_fall', programId: 'pg_fall', slug: 'fall-break-camp' });
    await answerCoaches();
    expectLanded();
  });
});

describe('CoachesLanding', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;
  const scrolled = vi.fn<(this: Element) => void>();
  const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');

  beforeEach(() => {
    scrolled.mockReset();
    // jsdom has no scrollIntoView.
    Element.prototype.scrollIntoView = scrolled;
  });
  afterEach(() => {
    if (original) Object.defineProperty(Element.prototype, 'scrollIntoView', original);
    else delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  async function open() {
    o = await openAdmin(CAMP_ROUTES, `${CAMP_URL}#coaches`);
    o.acceptToken();
    await o.flush();
    o.subscription(GET_CAMP)!.emit(CAMP);
    await o.flush();
  }

  async function answer(name: string) {
    o.subscription(name)!.emit([]);
    await o.flush();
  }

  const heading = () => o.page.querySelector('#coaches-heading');
  const landing = () => o.harness.routeDebugElement!.injector.get(CoachesLanding);

  it('waits for the coaches and the sessions above them, then lands on the heading with no form', async () => {
    await open();
    await answer(LIST_COACHES);
    expect(landing().pending()).toBe(true);
    expect(scrolled).not.toHaveBeenCalled();
    await answer(LIST_SESSIONS);
    expect(landing().pending()).toBe(false);
    expect(scrolled.mock.contexts).toEqual([heading()]);
    expect(document.activeElement).toBe(heading());
    expect(document.querySelector('#add-coach')).toBeNull();
  });

  it('settles on the no-access view', async () => {
    await open();
    o.subscription(GET_CAMP)!.fail(forbiddenError());
    await o.flush();
    expect(landing().pending()).toBe(false);
  });
});
