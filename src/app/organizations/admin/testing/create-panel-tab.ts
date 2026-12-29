import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AdminArea } from '../admin-area';
import { PRIMARY_BUTTON } from '../button-classes';
import {
  adminRoutes,
  COASTAL,
  COASTAL_LOCATIONS,
  Elsewhere,
  GET_ADMIN_CONTEXT,
  LIST_FOR_ADMIN,
  openAdmin,
  text,
} from './admin-harness';

export interface CreatePanelTab {
  readonly component: Type<unknown>;
  readonly path: 'leagues' | 'tournaments' | 'camps' | 'training';
  readonly kind: 'league' | 'tournament' | 'camp' | 'training';
  readonly noun: string;
  readonly list: string;
}

const tokens = (value: string) => value.split(' ').sort();

export function describeCreatePanel(name: string, tab: CreatePanelTab): void {
  const routes = adminRoutes(AdminArea, [
    { path: tab.path, component: tab.component },
    { path: 'locations', component: Elsewhere },
  ]);
  const base = `/app/organizations/${COASTAL.slug}`;
  const url = `${base}/${tab.path}`;
  const fragment = `#create-${tab.kind}`;

  describe(name, () => {
    let o: Awaited<ReturnType<typeof openAdmin>>;
    let scrollIntoView: ReturnType<typeof vi.fn>;
    const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');

    beforeEach(() => {
      scrollIntoView = vi.fn();
      Element.prototype.scrollIntoView = scrollIntoView as Element['scrollIntoView'];
    });

    afterEach(() => {
      if (original) Object.defineProperty(Element.prototype, 'scrollIntoView', original);
      else delete (Element.prototype as Partial<Element>).scrollIntoView;
      vi.restoreAllMocks();
    });

    async function open(locations: unknown[] | null = COASTAL_LOCATIONS, from = url) {
      o = await openAdmin(routes, from);
      o.acceptToken();
      o.subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
      await o.flush();
      o.subscription(tab.list)!.emit([]);
      if (locations) await locationsArrive(locations);
      await o.flush();
    }

    async function locationsArrive(locations: unknown[] = COASTAL_LOCATIONS) {
      o.subscription(LIST_FOR_ADMIN)!.emit(locations);
      await o.flush();
    }

    const button = () =>
      [...o.page.querySelectorAll<HTMLButtonElement>('main button')].find(
        (candidate) => text(candidate) === `Create a ${tab.noun}`,
      )!;
    const panel = () => document.querySelector<HTMLElement>(`section${fragment}`);
    const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
    const nameInput = () => panel()!.querySelector<HTMLInputElement>('#name')!;
    const goToLocations = () => panel()!.querySelector<HTMLAnchorElement>('a[href]')!;
    const close = () => document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!;

    async function press(element: HTMLElement) {
      element.click();
      await o.flush();
    }

    it('keeps the form off the page, with a primary button that opens it in a panel', async () => {
      await open();
      expect(o.page.querySelector('form')).toBeNull();
      expect(dialog()).toBeNull();
      expect(tokens(button().className)).toEqual(tokens(PRIMARY_BUTTON));
      expect(button().getAttribute('aria-haspopup')).toBe('dialog');
      await press(button());
      expect(dialog()!.getAttribute('aria-labelledby')).toBe(`create-${tab.kind}-heading`);
      expect(text(panel()!.querySelector('h2'))).toBe(`Create a ${tab.noun}`);
      expect(panel()!.querySelector('form')).not.toBeNull();
      expect(document.activeElement).toBe(nameInput());
    });

    it.each([
      ['Close', () => close().click()],
      [
        'Escape',
        () =>
          nameInput().dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
          ),
      ],
    ])('closes on %s, and focus is back on the button', async (_name, dismiss) => {
      await open();
      await press(button());
      dismiss();
      await o.flush();
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(button());
    });

    it('says to add a location first, and links to Locations, when there is none', async () => {
      await open([]);
      await press(button());
      expect(text(panel()!.querySelector('p.font-medium'))).toBe('Add a location first');
      expect(text(panel())).toContain(
        `Every ${tab.noun} is held at one or more of your locations.`,
      );
      expect(text(goToLocations())).toBe('Go to Locations');
      expect(goToLocations().getAttribute('href')).toBe(`${base}/locations`);
      expect(panel()!.querySelector('form')).toBeNull();
      expect(document.activeElement).toBe(goToLocations());
    });

    it('takes the panel away with it when "Go to Locations" is pressed', async () => {
      await open([]);
      await press(button());
      await press(goToLocations());
      expect(TestBed.inject(Router).url).toBe(`${base}/locations`);
      expect(dialog()).toBeNull();
    });

    it('pressed before the locations answer, says it is loading, then focuses Name', async () => {
      await open(null);
      await press(button());
      expect(text(panel()!.querySelector('[role="status"]'))).toBe('Loading the locations.');
      expect(panel()!.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
      expect(panel()!.querySelector('form')).toBeNull();
      await locationsArrive();
      expect(panel()!.querySelector('[data-slot="skeleton"]')).toBeNull();
      expect(document.activeElement).toBe(nameInput());
    });

    it('shows the alert when the locations fail, and focuses Name once they arrive', async () => {
      await open(null);
      await press(button());
      o.subscription(LIST_FOR_ADMIN)!.fail(new Error('Server Error: secret'));
      await o.flush();
      expect(text(panel()!.querySelector('[role="alert"]'))).toBe(
        'The locations could not be loaded. Check your connection and try again.',
      );
      await locationsArrive();
      expect(document.activeElement).toBe(nameInput());
    });

    it('leaves focus in the form when the locations are updated', async () => {
      await open();
      await press(button());
      const slug = panel()!.querySelector<HTMLInputElement>('#slug')!;
      slug.focus();
      await locationsArrive([...COASTAL_LOCATIONS]);
      expect(document.activeElement).toBe(slug);
    });

    describe(`arriving with ${fragment}`, () => {
      it('opens the panel once the locations have answered, not before', async () => {
        await open(null, `${url}${fragment}`);
        expect(dialog()).toBeNull();
        await locationsArrive();
        expect(document.activeElement).toBe(nameInput());
      });

      it('opens on "Add a location first" when there is no location', async () => {
        await open([], `${url}${fragment}`);
        expect(document.activeElement).toBe(goToLocations());
      });

      it('opens on the alert when the locations could not be loaded', async () => {
        await open(null, `${url}${fragment}`);
        o.subscription(LIST_FOR_ADMIN)!.fail(new Error('Server Error'));
        await o.flush();
        expect(text(panel()!.querySelector('[role="alert"]'))).toContain(
          'The locations could not be loaded.',
        );
      });

      it('returns focus to the button on close', async () => {
        await open(COASTAL_LOCATIONS, `${url}${fragment}`);
        await press(close());
        expect(document.activeElement).toBe(button());
      });

      it('opens once: a later update does not open the panel again', async () => {
        await open(COASTAL_LOCATIONS, `${url}${fragment}`);
        await press(close());
        await locationsArrive([...COASTAL_LOCATIONS]);
        expect(dialog()).toBeNull();
      });

      it('stays closed when the user scrolls before the locations answer', async () => {
        await open(null, `${url}${fragment}`);
        document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
        await locationsArrive();
        expect(dialog()).toBeNull();
      });
    });

    it.each(['', '#details'])('does not open by itself at "%s"', async (other) => {
      await open(COASTAL_LOCATIONS, `${url}${other}`);
      expect(dialog()).toBeNull();
    });
  });
}
