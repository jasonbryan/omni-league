import { TestBed } from '@angular/core/testing';
import { expect, vi } from 'vitest';
import { barText } from '../../shell/testing/bar-title';

export const NOT_SAVED_HEADING = "This page isn't saved on this device";
export const SIGNED_IN_BODY =
  "Pages from your account are never kept on this device, so this one needs a connection. It will appear as soon as you're connected, or you can try again.";
export const SIGNED_OUT_BODY =
  "Registration needs a connection, so this page isn't kept on this device. It will appear as soon as you're connected, or you can try again.";
export const NOT_SAVED_TITLE = 'Not saved on this device';

/** The caller restores the spy with `vi.restoreAllMocks()` after each test. */
export function setBrowserOnline(online: boolean): void {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online);
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  TestBed.tick();
}

const clean = (element: Element | null | undefined) =>
  element?.textContent?.replace(/\s+/g, ' ').trim();

export function expectNotSavedView(page: HTMLElement, body: string, retryHref: string): void {
  const main = page.querySelector('main')!;
  expect(main.querySelectorAll('h1')).toHaveLength(1);
  expect(clean(main.querySelector('h1'))).toBe(NOT_SAVED_HEADING);
  expect(clean(main.querySelector('p'))).toBe(body);
  expect(main.querySelector('ng-icon[name="lucideWifiOff"]')).not.toBeNull();
  const retry = main.querySelector('a[data-slot="button"]');
  expect(clean(retry)).toBe('Try again');
  expect(retry?.getAttribute('href')).toBe(retryHref);
  expect(main.querySelector('[role="status"], [role="alert"], [data-slot="skeleton"]')).toBeNull();
  expect(main.querySelector('form')).toBeNull();
  expect(document.title).toBe(`${NOT_SAVED_TITLE} | Omni League`);
  expect(barText(page)).toBe(NOT_SAVED_TITLE);
}

export function expectNoNotSavedView(page: HTMLElement): void {
  expect(page.querySelector('main')!.textContent).not.toContain(NOT_SAVED_HEADING);
}
