import { expect, onTestFinished, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideServiceWorker } from '@angular/service-worker';
import { routes } from '../../../app.routes';
import { AuthService } from '../../auth/auth.service';
import { FakeAuthClient, provideFakeAuthClient } from '../../auth/testing/fake-auth-client';
import { CONVEX_CLIENT } from '../../data/convex';
import { FakeConvexClient } from '../../data/convex/testing/fake-convex-client';

export interface Screen {
  url: string;
  today: string;
  signedIn?: boolean;
  /** The answer of every query the screen asks, by function name. */
  answers: Record<string, unknown>;
  /** Session storage of a page opened from a link that carries a token. */
  stored?: Record<string, string>;
}

/** Opens a screen through the routes of the app, with every query answered. */
export async function openScreen(screen: Screen): Promise<HTMLElement> {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(`${screen.today}T18:00:00Z`) });
  localStorage.clear();
  sessionStorage.clear();
  for (const [key, value] of Object.entries(screen.stored ?? {}))
    sessionStorage.setItem(key, value);
  onTestFinished(() => {
    vi.useRealTimers();
    sessionStorage.clear();
  });

  const convex = new FakeConvexClient();
  for (const [name, value] of Object.entries(screen.answers)) convex.answerEvery(name, value);
  const auth = new FakeAuthClient();
  if (!screen.signedIn) auth.storedCookie = '';
  TestBed.configureTestingModule({
    providers: [
      provideFakeAuthClient(auth),
      { provide: CONVEX_CLIENT, useValue: convex },
      provideRouter(routes),
      provideServiceWorker('ngsw-worker.js', { enabled: false }),
    ],
  });
  auth.emitSession(screen.signedIn ? { id: 's1' } : null);
  const harness = await RouterTestingHarness.create(screen.url);
  if (screen.signedIn) TestBed.inject(AuthService).onChange(true);
  const settle = async () => {
    TestBed.tick();
    await harness.fixture.whenStable();
  };
  await settle();
  await vi.waitFor(async () => {
    await settle();
    const unanswered = convex.activeSubscriptions
      .map(({ name }) => name)
      .filter((name) => !(name in screen.answers));
    expect(unanswered, 'queries the test gives no answer to').toEqual([]);
    const root = harness.fixture.nativeElement as HTMLElement;
    expect(root.querySelector('main h1'), 'the heading of the screen').not.toBeNull();
    expect(root.querySelector('main [data-slot="skeleton"]'), 'a loading placeholder').toBeNull();
  });
  return harness.routeNativeElement!;
}
