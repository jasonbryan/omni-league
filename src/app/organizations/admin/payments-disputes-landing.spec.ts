import { AdminArea } from './admin-area';
import { AdminOverview } from './admin-overview';
import { AdminPayments } from './admin-payments';
import { PaymentsDisputesLanding } from './payments-disputes-landing';
import { adminRoutes, COASTAL, GET_ADMIN_CONTEXT, openAdmin } from './testing/admin-harness';
import { setBrowserOnline } from './testing/offline-view';
import {
  ACTIVE,
  CONFIGURED,
  DISPUTES,
  OPEN_DISPUTES,
  PAYMENTS,
  PAYMENTS_URL,
  STATUS,
} from './testing/payments-harness';

const ROUTES = adminRoutes(AdminArea, [
  { path: '', component: AdminOverview },
  { path: 'payments', component: AdminPayments },
]);
const OVERVIEW_URL = `/app/organizations/${COASTAL.slug}`;
const LINK = `${PAYMENTS_URL}#disputes`;

describe('PaymentsDisputesLanding', () => {
  let o: Awaited<ReturnType<typeof openAdmin>>;
  let scrolled: ReturnType<typeof vi.fn<() => void>>;
  const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');

  beforeEach(() => {
    // jsdom has no scrollIntoView.
    scrolled = vi.fn<() => void>();
    Element.prototype.scrollIntoView = scrolled;
  });
  afterEach(() => {
    vi.restoreAllMocks();
    if (original) Object.defineProperty(Element.prototype, 'scrollIntoView', original);
    else delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  async function open(url: string) {
    o = await openAdmin(ROUTES, url);
    o.acceptToken();
    await o.flush();
  }

  const landing = () => o.harness.routeDebugElement!.injector.get(PaymentsDisputesLanding);
  const main = () => o.harness.routeNativeElement!.querySelector<HTMLElement>('main')!;
  const disputes = () => main().querySelector('#disputes');
  const answerContext = async () => {
    o.subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
    await o.flush();
  };
  const answerAccount = async () => {
    o.subscription(CONFIGURED)!.emit(PAYMENTS);
    o.subscription(STATUS)!.emit(ACTIVE);
    await o.flush();
  };
  const answerDisputes = async () => {
    o.subscription(OPEN_DISPUTES)!.emit(DISPUTES);
    await o.flush();
  };
  const expectLanded = () => {
    expect(landing().pending()).toBe(false);
    expect(scrolled.mock.contexts as Element[]).toEqual([disputes()]);
    expect(document.activeElement).toBe(disputes());
  };
  const expectNotLanded = () => {
    expect(scrolled).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(disputes());
  };

  it.each([
    ['no fragment', PAYMENTS_URL],
    ['another fragment', `${PAYMENTS_URL}#next-bill`],
    ['the fragment on another tab', `${OVERVIEW_URL}#disputes`],
  ])('does not arm for %s', async (_label, url) => {
    await open(url);
    expect(landing().pending()).toBe(false);
  });

  it('waits for the organization, the account, and the disputes, then focuses the section', async () => {
    await open(LINK);
    for (const answer of [answerContext, answerAccount]) {
      await answer();
      expect(landing().pending()).toBe(true);
      expectNotLanded();
    }
    await answerDisputes();
    expectLanded();
  });

  it('lands on a section that failed, and not again when it answers later', async () => {
    await open(LINK);
    await answerContext();
    await answerAccount();
    o.subscription(OPEN_DISPUTES)!.fail(new Error('Server Error'));
    await o.flush();
    expectLanded();
    scrolled.mockClear();
    (document.activeElement as HTMLElement).blur();
    await answerDisputes();
    expectNotLanded();
  });

  it('lands on a section that is offline with no answer', async () => {
    await open(LINK);
    await answerContext();
    await answerAccount();
    setBrowserOnline(false);
    await o.flush();
    expectLanded();
  });

  it.each([
    { choice: 'a scroll', act: () => new WheelEvent('wheel', { bubbles: true }) },
    { choice: 'a key', act: () => new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }) },
  ])('does not land after $choice while the disputes load', async ({ act }) => {
    await open(LINK);
    await answerContext();
    await answerAccount();
    document.body.dispatchEvent(act());
    expect(landing().pending()).toBe(false);
    await answerDisputes();
    expectNotLanded();
  });

  it('lands when the link is followed from the Overview', async () => {
    await open(OVERVIEW_URL);
    await answerContext();
    expect(landing().pending()).toBe(false);
    await o.harness.navigateByUrl(LINK);
    await o.flush();
    expect(landing().pending()).toBe(true);
    await answerAccount();
    await answerDisputes();
    expectLanded();
  });
});
