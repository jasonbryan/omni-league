import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CONVEX_CLIENT, api, injectQuery, skipToken } from '../core/data/convex';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { injectOfflineWithoutAnswer } from './offline-without-answer';

@Component({ template: '', changeDetection: ChangeDetectionStrategy.OnPush })
class Host {
  readonly asking = signal(true);
  readonly copyOf = signal<string | undefined>(undefined);
  readonly listCopy = signal(false);

  private readonly teams = injectQuery(api.teams.listMine, () => (this.asking() ? {} : skipToken));
  private readonly organizations = injectQuery(api.organizations.listMine, () =>
    this.asking() ? {} : skipToken,
  );
  private readonly copy = injectQuery(api.tournaments.getForCopy, () => {
    const slug = this.copyOf();
    return slug === undefined ? skipToken : { organizationSlug: 'gulf-coast', slug };
  });

  readonly withoutAnswer = injectOfflineWithoutAnswer(() => [
    this.teams,
    this.organizations,
    ...(this.listCopy() ? [this.copy] : []),
  ]);
}

describe('injectOfflineWithoutAnswer', () => {
  let client: FakeConvexClient;
  let host: Host;

  function setBrowserOnline(online: boolean): void {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online);
    window.dispatchEvent(new Event(online ? 'online' : 'offline'));
    TestBed.tick();
  }

  function answer(name: string, value: unknown): void {
    for (const subscription of client.activeSubscriptions) {
      if (subscription.name === name) subscription.emit(value);
    }
    TestBed.tick();
  }

  beforeEach(() => {
    client = new FakeConvexClient();
    TestBed.configureTestingModule({ providers: [{ provide: CONVEX_CLIENT, useValue: client }] });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    host = fixture.componentInstance;
  });

  afterEach(() => vi.restoreAllMocks());

  it('is false online, whether or not the queries have answered', () => {
    expect(host.withoutAnswer()).toBe(false);
    answer('teams:listMine', []);
    expect(host.withoutAnswer()).toBe(false);
  });

  it('is true offline while a listed query has no value and no error', () => {
    setBrowserOnline(false);
    expect(host.withoutAnswer()).toBe(true);
    answer('teams:listMine', []);
    expect(host.withoutAnswer()).toBe(true);
  });

  it('is false offline once every listed query has a value or an error', () => {
    setBrowserOnline(false);
    answer('teams:listMine', []);
    for (const subscription of client.activeSubscriptions) {
      if (subscription.name === 'organizations:listMine') subscription.fail(new Error('failed'));
    }
    TestBed.tick();
    expect(host.withoutAnswer()).toBe(false);
  });

  it('counts a query skipped with skipToken as no answer', () => {
    host.asking.set(false);
    TestBed.tick();
    setBrowserOnline(false);
    expect(host.withoutAnswer()).toBe(true);
  });

  it('turns false when the answers arrive after reconnecting', () => {
    setBrowserOnline(false);
    expect(host.withoutAnswer()).toBe(true);
    setBrowserOnline(true);
    expect(host.withoutAnswer()).toBe(false);
    answer('teams:listMine', []);
    answer('organizations:listMine', []);
    expect(host.withoutAnswer()).toBe(false);
  });

  it('stays false offline for a page that loaded online and lists only the queries it waits on', () => {
    answer('teams:listMine', []);
    answer('organizations:listMine', []);
    setBrowserOnline(false);
    expect(host.withoutAnswer()).toBe(false);
  });

  it('is not turned true by a skipped query the caller leaves off the list', () => {
    answer('teams:listMine', []);
    answer('organizations:listMine', []);
    setBrowserOnline(false);
    expect(host.copyOf()).toBeUndefined();
    expect(host.withoutAnswer()).toBe(false);
  });

  it('is turned true by a skipped query the caller lists', () => {
    answer('teams:listMine', []);
    answer('organizations:listMine', []);
    setBrowserOnline(false);
    host.listCopy.set(true);
    TestBed.tick();
    expect(host.withoutAnswer()).toBe(true);
  });
});
