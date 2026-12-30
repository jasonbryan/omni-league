import type { Routes } from '@angular/router';
import { AddCoachLanding } from './add-coach-landing';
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
