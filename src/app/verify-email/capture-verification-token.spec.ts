import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { captureVerificationToken } from './capture-verification-token';
import { VERIFICATION_TOKEN_KEY, VerificationTokenStore } from './verification-token-store';

const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJlbWFpbCI6Im1heWFAZXhhbXBsZS5jb20ifQ.c2ln';

@Component({ template: 'verify' })
class Verify {}

afterEach(() => sessionStorage.clear());

describe('captureVerificationToken', () => {
  async function open(url: string) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: 'verify-email',
            component: Verify,
            canActivate: [captureVerificationToken],
            runGuardsAndResolvers: 'always',
          },
        ]),
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    return harness;
  }

  const url = () => TestBed.inject(Router).url;

  it('moves the token into sessionStorage and keeps only returnTo in the URL', async () => {
    await open(`/verify-email?returnTo=%2Finvites%2Faccept#${TOKEN}`);
    expect(sessionStorage.getItem(VERIFICATION_TOKEN_KEY)).toBe(TOKEN);
    expect(url()).toBe('/verify-email?returnTo=%2Finvites%2Faccept');
    expect(url()).not.toContain(TOKEN);
  });

  it('drops any other query parameter, so a token there is never kept', async () => {
    await open(`/verify-email?token=${TOKEN}&returnTo=%2Fapp`);
    expect(url()).toBe('/verify-email?returnTo=%2Fapp');
    expect(sessionStorage.getItem(VERIFICATION_TOKEN_KEY)).toBeNull();
  });

  it('does not store a fragment that is not shaped like the token, and forgets an earlier one', async () => {
    sessionStorage.setItem(VERIFICATION_TOKEN_KEY, TOKEN);
    await open('/verify-email#not-a-token');
    expect(sessionStorage.getItem(VERIFICATION_TOKEN_KEY)).toBeNull();
    expect(url()).toBe('/verify-email');
  });

  it('leaves the stored token and the URL alone with no fragment', async () => {
    sessionStorage.setItem(VERIFICATION_TOKEN_KEY, TOKEN);
    await open('/verify-email?returnTo=%2Fapp');
    expect(TestBed.inject(VerificationTokenStore).read()).toBe(TOKEN);
    expect(url()).toBe('/verify-email?returnTo=%2Fapp');
  });

  it('captures a second link opened on the open page', async () => {
    const harness = await open(`/verify-email#${TOKEN}`);
    const second = `${TOKEN}x`;
    await harness.navigateByUrl(`/verify-email#${second}`);
    expect(sessionStorage.getItem(VERIFICATION_TOKEN_KEY)).toBe(second);
    expect(url()).toBe('/verify-email');
  });
});
