import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CONVEX_CLIENT } from '../data/convex/client-token';
import { FakeConvexClient } from '../data/convex/testing/fake-convex-client';
import { resetVisibility, setVisibility } from '../service-worker/testing/fake-sw-update';
import { SendingStatus } from './sending-status';

const NOW = Date.UTC(2026, 11, 6, 23, 58, 0);
const MIDNIGHT = Date.UTC(2026, 11, 7);

describe('SendingStatus', () => {
  let client: FakeConvexClient;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(NOW);
    client = new FakeConvexClient();
    TestBed.configureTestingModule({ providers: [{ provide: CONVEX_CLIENT, useValue: client }] });
  });

  afterEach(() => {
    resetVisibility();
    vi.useRealTimers();
  });

  async function open() {
    const service = TestBed.inject(SendingStatus);
    TestBed.tick();
    await TestBed.inject(ApplicationRef).whenStable();
    return service;
  }

  function emit(value: unknown) {
    const subscription = client.activeSubscriptions.find(
      (sub) => sub.name === 'authEmail:sendingStatus',
    );
    if (!subscription) throw new Error('no authEmail:sendingStatus subscription');
    subscription.emit(value);
    TestBed.tick();
  }

  it('is one root instance subscribed to authEmail.sendingStatus with no arguments', async () => {
    const service = await open();
    expect(TestBed.inject(SendingStatus)).toBe(service);
    expect(client.activeSubscriptions).toEqual([
      expect.objectContaining({ name: 'authEmail:sendingStatus', args: {} }),
    ]);
  });

  it('is undefined until the first result, then the result', async () => {
    const service = await open();
    expect(service.status()).toBeUndefined();
    emit({ enabled: true, paused: false, resumesAt: null });
    expect(service.status()).toEqual({ enabled: true, paused: false, resumesAt: null });
  });

  it('reports disabled sending as it arrives', async () => {
    const service = await open();
    emit({ enabled: false, paused: false, resumesAt: null });
    expect(service.status()).toEqual({ enabled: false, paused: false, resumesAt: null });
  });

  it('reports paused until the client clock passes resumesAt, with no new query result', async () => {
    const service = await open();
    emit({ enabled: true, paused: true, resumesAt: MIDNIGHT });
    expect(service.status()).toEqual({ enabled: true, paused: true, resumesAt: MIDNIGHT });
    vi.advanceTimersByTime(MIDNIGHT - NOW - 1);
    TestBed.tick();
    expect(service.status()?.paused).toBe(true);
    vi.advanceTimersByTime(1);
    TestBed.tick();
    expect(service.status()).toEqual({ enabled: true, paused: false, resumesAt: null });
  });

  it('reports not paused at once for a result whose resumesAt has already passed', async () => {
    const service = await open();
    vi.setSystemTime(MIDNIGHT + 5_000);
    emit({ enabled: true, paused: true, resumesAt: MIDNIGHT });
    expect(service.status()).toEqual({ enabled: true, paused: false, resumesAt: null });
  });

  it('reads the clock again when the page becomes visible after a sleep', async () => {
    const service = await open();
    emit({ enabled: true, paused: true, resumesAt: MIDNIGHT });
    vi.setSystemTime(MIDNIGHT + 60_000);
    setVisibility('visible');
    TestBed.tick();
    expect(service.status()?.paused).toBe(false);
  });
});
