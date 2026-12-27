import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { captureResetToken } from './capture-reset-token';
import { RESET_TOKEN_KEY, ResetTokenStore } from './reset-token-store';

const TOKEN = 'Ab3dEf6hIj9kLm2nOp5qRs8t';

@Component({ template: 'reset' })
class Reset {}

afterEach(() => sessionStorage.clear());

describe('captureResetToken', () => {
  async function open(url: string) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: 'reset-password',
            component: Reset,
            canActivate: [captureResetToken],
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
    await open(`/reset-password?returnTo=%2Finvites%2Faccept#${TOKEN}`);
    expect(sessionStorage.getItem(RESET_TOKEN_KEY)).toBe(TOKEN);
    expect(url()).toBe('/reset-password?returnTo=%2Finvites%2Faccept');
    expect(url()).not.toContain(TOKEN);
  });

  it('drops any other query parameter, so a token there is never kept', async () => {
    await open(`/reset-password?token=${TOKEN}&returnTo=%2Fapp`);
    expect(url()).toBe('/reset-password?returnTo=%2Fapp');
    expect(sessionStorage.getItem(RESET_TOKEN_KEY)).toBeNull();
  });

  it('does not store a fragment that is not shaped like the token, and forgets an earlier one', async () => {
    sessionStorage.setItem(RESET_TOKEN_KEY, TOKEN);
    await open(`/reset-password#${'a'.repeat(200)}`);
    expect(sessionStorage.getItem(RESET_TOKEN_KEY)).toBeNull();
    expect(url()).toBe('/reset-password');
  });

  it('leaves the stored token and the URL alone with no fragment', async () => {
    sessionStorage.setItem(RESET_TOKEN_KEY, TOKEN);
    await open('/reset-password?returnTo=%2Fapp');
    expect(TestBed.inject(ResetTokenStore).read()).toBe(TOKEN);
    expect(url()).toBe('/reset-password?returnTo=%2Fapp');
  });

  it('captures a second link opened on the open page', async () => {
    const harness = await open(`/reset-password#${TOKEN}`);
    const second = `${TOKEN}x`;
    await harness.navigateByUrl(`/reset-password#${second}`);
    expect(sessionStorage.getItem(RESET_TOKEN_KEY)).toBe(second);
    expect(url()).toBe('/reset-password');
  });
});
