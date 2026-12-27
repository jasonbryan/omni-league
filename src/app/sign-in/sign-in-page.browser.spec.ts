import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FakeAuthClient, provideFakeAuthClient } from '../core/auth/testing/fake-auth-client';
import { CONVEX_CLIENT } from '../core/data/convex';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { expectAccessible } from '../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, setTouch } from '../core/testing/browser/screen';
import { SignInPage } from './sign-in-page';

const TOUCH_TARGET_PX = 44;

describe('SignInPage in a browser', () => {
  async function open(): Promise<HTMLElement> {
    const client = new FakeAuthClient();
    client.storedCookie = '';
    TestBed.configureTestingModule({
      providers: [
        provideFakeAuthClient(client),
        { provide: CONVEX_CLIENT, useValue: new FakeConvexClient() },
        provideRouter([{ path: 'sign-in', component: SignInPage }]),
      ],
    });
    const harness = await RouterTestingHarness.create('/sign-in');
    client.emitSession(null);
    await harness.fixture.whenStable();
    return harness.routeNativeElement!;
  }

  afterEach(() => setTouch(false));

  for (const [name, size] of Object.entries({ phone: PHONE, desktop: DESKTOP })) {
    it(`passes axe, the Tab order, and reflow on a ${name}`, async () => {
      await setScreen(size);
      await expectAccessible(await open());
    });
  }

  it('gives every control a 44px target on a touch screen', async () => {
    await setScreen(PHONE);
    await setTouch(true);
    expect(matchMedia('(pointer: coarse)').matches).toBe(true);
    const page = await open();
    const small = [...page.querySelectorAll<HTMLElement>('button, input')]
      .filter((control) => control.checkVisibility())
      .map((control) => ({
        control: control.id || control.textContent,
        height: control.offsetHeight,
      }))
      .filter(({ height }) => height < TOUCH_TARGET_PX);
    expect(small).toEqual([]);
  });
});
