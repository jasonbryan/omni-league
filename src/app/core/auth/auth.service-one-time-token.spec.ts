import { TestBed } from '@angular/core/testing';
import { AUTH_CLIENT } from './auth-client';
import { AuthService } from './auth.service';
import { FakeAuthClient, provideFakeAuthClient } from './testing/fake-auth-client';

describe('AuthService after a Google return', () => {
  let client: FakeAuthClient;
  let start: string;

  beforeEach(() => {
    client = new FakeAuthClient();
    client.storedCookie = '';
    start = `${location.pathname}${location.search}${location.hash}`;
  });

  afterEach(() => {
    history.replaceState(null, '', start);
  });

  function arriveAt(url: string, state: unknown = { navigationId: 1 }): number {
    history.pushState(state, '', url);
    return history.length;
  }

  function configure(fake: FakeAuthClient | null = client) {
    TestBed.configureTestingModule({
      providers: [fake ? provideFakeAuthClient(fake) : { provide: AUTH_CLIENT, useValue: null }],
    });
    return TestBed.inject(AuthService);
  }

  it('exchanges the one-time token once and is signed in', async () => {
    client.oneTimeTokens.add('ott-1');
    arriveAt('/leagues/sunset/register?ott=ott-1');
    const auth = configure();
    await expect(auth.isSignedIn()).resolves.toBe(true);
    expect(client.verifiedOneTimeTokens).toEqual(['ott-1']);
    expect(client.sessionListeners).toBe(1);
  });

  it('removes the token from the URL by replacing the entry, before the client loads, keeping the rest', () => {
    client.oneTimeTokens.add('ott-1');
    const length = arriveAt('/find?sport=soccer&ott=ott-1#results', { navigationId: 7 });
    const replace = vi.spyOn(history, 'replaceState');
    configure();
    expect(`${location.pathname}${location.search}${location.hash}`).toBe(
      '/find?sport=soccer#results',
    );
    expect(replace).toHaveBeenCalledTimes(1);
    expect(history.length).toBe(length);
    expect(history.state).toEqual({ navigationId: 7 });
    replace.mockRestore();
  });

  it('stays signed out on a token the server refuses, and leaves no token in the URL', async () => {
    arriveAt('/app?ott=spent');
    const auth = configure();
    await expect(auth.isSignedIn()).resolves.toBe(false);
    expect(client.verifiedOneTimeTokens).toEqual(['spent']);
    expect(location.search).toBe('');
  });

  it('stays signed out when the exchange throws', async () => {
    client.crossDomain.oneTimeToken.verify = () => Promise.reject(new TypeError('Failed to fetch'));
    arriveAt('/app?ott=ott-1');
    const auth = configure();
    await expect(auth.isSignedIn()).resolves.toBe(false);
  });

  it('exchanges nothing and leaves history alone with no token in the URL', async () => {
    arriveAt('/app?sport=soccer');
    const replace = vi.spyOn(history, 'replaceState');
    const auth = configure();
    await expect(auth.isSignedIn()).resolves.toBe(false);
    expect(client.verifiedOneTimeTokens).toEqual([]);
    expect(replace).not.toHaveBeenCalled();
    replace.mockRestore();
  });

  it('a reload of the cleaned URL does not exchange again', async () => {
    client.oneTimeTokens.add('ott-1');
    arriveAt('/app?ott=ott-1');
    await configure().isSignedIn();
    TestBed.resetTestingModule();
    await configure().isSignedIn();
    expect(client.verifiedOneTimeTokens).toEqual(['ott-1']);
  });
});
