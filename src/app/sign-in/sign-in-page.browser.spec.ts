import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FakeAuthClient, provideFakeAuthClient } from '../core/auth/testing/fake-auth-client';
import { CONVEX_CLIENT } from '../core/data/convex';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { expectAccessible } from '../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, useTouch } from '../core/testing/browser/screen';
import { SignInPage } from './sign-in-page';

const TOUCH_TARGET_PX = 44;
const SHOW_PASSWORD = 'button[aria-controls="password"]';
const FORGOT_LINK = '#forgot-password-link';
const SUBMIT = 'button[type="submit"]';

const tabStops = (topBarFind: string) => [
  'a[href$="#main"]',
  'header a[href="/"]',
  topBarFind,
  '#email',
  '#password',
  SHOW_PASSWORD,
  FORGOT_LINK,
  SUBMIT,
  'main p a[href^="/sign-up"]',
  'footer a[href="/"]',
  'footer a[href="/programs"]',
  'footer a[href="/app"]',
  'footer a[href="/app/organizations/new"]',
  'footer a[href^="/sign-in"]',
];

const SCREENS = [
  { name: 'phone', size: PHONE, topBarFind: 'header a[href="/programs"]' },
  { name: 'desktop', size: DESKTOP, topBarFind: 'header form[role="search"] input' },
];

describe('SignInPage in a browser', () => {
  async function open(): Promise<HTMLElement> {
    const client = new FakeAuthClient();
    client.storedCookie = '';
    const convex = new FakeConvexClient();
    convex.answerEvery('authEmail:sendingStatus', { enabled: true });
    TestBed.configureTestingModule({
      providers: [
        provideFakeAuthClient(client),
        { provide: CONVEX_CLIENT, useValue: convex },
        provideRouter([{ path: 'sign-in', component: SignInPage }]),
      ],
    });
    const harness = await RouterTestingHarness.create('/sign-in');
    client.emitSession(null);
    await harness.fixture.whenStable();
    return harness.routeNativeElement!;
  }

  for (const { name, size, topBarFind } of SCREENS) {
    it(`passes axe, the Tab order, and reflow on a ${name}`, async () => {
      await setScreen(size);
      await expectAccessible(await open(), tabStops(topBarFind));
    });
  }

  it('gives every form control a 44px target on a touch screen', async () => {
    await setScreen(PHONE);
    await useTouch();
    expect(matchMedia('(pointer: coarse)').matches).toBe(true);
    const page = await open();
    for (const selector of ['#email', '#password', SHOW_PASSWORD, FORGOT_LINK, SUBMIT]) {
      const { width, height } = page.querySelector(selector)!.getBoundingClientRect();
      expect(Math.min(width, height), selector).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    }
  });
});
