import { ChangeDetectionStrategy, Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BrnSelectTrigger } from '@spartan-ng/brain/select';
import { userEvent } from 'vitest/browser';
import { openScreen } from '../testing/browser/open-screen';
import { DESKTOP, PHONE, setScreen, settleLayout } from '../testing/browser/screen';
import { screenNamed } from '../../testing/screens/screen-list';
import { HlmSelectImports } from '../../ui/select';
import { FormPanel } from './form-panel';

@Component({
  imports: [FormPanel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button #opener type="button" id="opener" (click)="lower.open(opener)">Open</button>
    <app-form-panel #lower panelId="lower" heading="Lower">
      <ng-template>
        <button #second type="button" id="second" (click)="upper.open(second)">Open</button>
      </ng-template>
    </app-form-panel>
    <app-form-panel #upper panelId="upper" heading="Upper">
      <ng-template><input id="typing" aria-label="Typing" /></ng-template>
    </app-form-panel>
  `,
})
class TwoPanels {
  readonly lower = viewChild.required<FormPanel>('lower');
  readonly upper = viewChild.required<FormPanel>('upper');
}

@Component({
  imports: [BrnSelectTrigger, FormPanel, HlmSelectImports],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (openerShown()) {
      <button #opener type="button" id="opener" (click)="panel().open(opener)">Open</button>
    }
    <p id="notice" tabindex="-1">{{ notice() }}</p>
    <app-form-panel panelId="host" heading="Host">
      <ng-template>
        <form (submit)="save($event)">
          <button type="submit" id="save">Save</button>
          <hlm-select>
            <button brnSelectTrigger hlmSelectTrigger type="button" id="age">
              <span hlmSelectValue></span>
            </button>
            <hlm-select-content *hlmSelectPortal>
              <hlm-select-item value="adult">Adult</hlm-select-item>
            </hlm-select-content>
          </hlm-select>
        </form>
      </ng-template>
    </app-form-panel>
  `,
})
class Host {
  readonly panel = viewChild.required(FormPanel);
  readonly openerShown = signal(true);
  readonly notice = signal('');
  keepsOpener = true;
  saves = 0;
  hiddenAtNotice: boolean | null = null;

  save(event: Event): void {
    event.preventDefault();
    this.saves++;
    this.openerShown.set(this.keepsOpener);
    this.panel().close({
      onClosed: () => {
        this.hiddenAtNotice = document.querySelector('#notice')!.closest('[aria-hidden]') !== null;
        this.notice.set('Saved.');
      },
      whenOpenerGone: () => document.querySelector<HTMLElement>('#notice')!.focus(),
    });
  }
}

describe('FormPanel in a browser', () => {
  async function open() {
    const root = await openScreen(screenNamed('the admin locations tab'));
    const button = [...root.querySelectorAll<HTMLElement>('main button')].find(
      (candidate) => candidate.textContent.trim() === 'Add a location',
    )!;
    await userEvent.click(button);
    await vi.waitFor(() => expect(document.querySelector('hlm-sheet-content')).not.toBeNull());
    await settleLayout();
    return document.querySelector('hlm-sheet-content')!;
  }

  it('covers the whole screen on a phone', async () => {
    await setScreen(PHONE);
    const { left, top, width, height } = (await open()).getBoundingClientRect();
    expect([left, top, width, height]).toEqual([0, 0, PHONE.width, PHONE.height]);
  });

  it('is a full-height column at the end side on a desktop', async () => {
    await setScreen(DESKTOP);
    const { top, right, width, height } = (await open()).getBoundingClientRect();
    expect([top, right, height]).toEqual([0, DESKTOP.width, DESKTOP.height]);
    expect(width).toBeLessThan(DESKTOP.width / 2);
  });

  it('stays open after a press outside, with what was typed', async () => {
    await setScreen(DESKTOP);
    const panel = await open();
    const name = panel.querySelector<HTMLInputElement>('#name')!;
    await userEvent.fill(name, 'Mustang Courts');
    document.querySelector<HTMLElement>('.cdk-overlay-backdrop')!.click();
    await settleLayout();
    expect(panel.isConnected).toBe(true);
    expect(name.value).toBe('Mustang Courts');
  });

  describe('around a save', () => {
    async function openHost(keepsOpener = true) {
      await setScreen(DESKTOP);
      const fixture = TestBed.createComponent(Host);
      fixture.componentInstance.keepsOpener = keepsOpener;
      await fixture.whenStable();
      await userEvent.click(document.querySelector('#opener')!);
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('save'));
      await settleLayout();
      return fixture.componentInstance;
    }
    const gone = () =>
      vi.waitFor(() => expect(document.querySelector('hlm-sheet-content')).toBeNull());

    it('saves once when Enter is pressed again while the panel slides out', async () => {
      const host = await openHost();
      await userEvent.keyboard('{Enter}{Enter}');
      await gone();
      expect(host.saves).toBe(1);
    });

    it('takes a save again after it is opened again', async () => {
      const host = await openHost();
      await userEvent.keyboard('{Enter}');
      await gone();
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('opener'));
      await userEvent.keyboard('{Enter}');
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('save'));
      await userEvent.keyboard('{Enter}');
      await gone();
      expect(host.saves).toBe(2);
    });

    it('says what was saved once the page is no longer hidden from a screen reader', async () => {
      const host = await openHost();
      expect(document.querySelector('#notice')!.closest('[aria-hidden]')).not.toBeNull();
      await userEvent.keyboard('{Enter}');
      await gone();
      expect(host.hiddenAtNotice).toBe(false);
    });

    it('still says what was saved when Close is pressed while the panel slides out', async () => {
      const host = await openHost();
      const close = document.querySelector<HTMLElement>('[aria-label="Close"]')!;
      document.querySelector<HTMLElement>('#save')!.click();
      close.click();
      await gone();
      await vi.waitFor(() => expect(host.notice()).toBe('Saved.'));
    });

    it('focuses what the page names when the save takes the opener away', async () => {
      await openHost(false);
      await userEvent.keyboard('{Enter}');
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('notice'));
    });

    it('never takes focus from a control when a late reply focuses something on the page', async () => {
      await openHost();
      const age = document.querySelector<HTMLElement>('#age')!;
      age.focus();
      const blurred = vi.fn();
      age.addEventListener('blur', blurred);
      document.querySelector<HTMLElement>('#notice')!.focus();
      expect(blurred).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(age);
      await userEvent.keyboard('{Escape}');
      await gone();
      document.querySelector<HTMLElement>('#notice')!.focus();
      expect(document.activeElement?.id).toBe('notice');
    });

    it('keeps focus off the page after the control that had it is disabled', async () => {
      await openHost();
      const save = document.querySelector<HTMLButtonElement>('#save')!;
      save.focus();
      save.disabled = true;
      document.querySelector<HTMLElement>('#notice')!.focus();
      expect(document.activeElement?.id).not.toBe('notice');
    });

    it('gives the page back after it was opened twice', async () => {
      const host = await openHost();
      const page = document.querySelector('#notice')!.closest('body > *')!;
      host.panel().open(document.querySelector<HTMLElement>('#opener')!);
      expect(page.hasAttribute('inert')).toBe(true);
      host.panel().close();
      await gone();
      expect(page.hasAttribute('inert')).toBe(false);
    });

    it('leaves the page to a reader and the keyboard again when it is destroyed while open', async () => {
      await openHost();
      const page = document.querySelector('#notice')!.closest('body > *')!;
      expect(page.hasAttribute('inert')).toBe(true);
      TestBed.resetTestingModule();
      expect(page.hasAttribute('inert')).toBe(false);
    });

    it('leaves Escape to an open select, and closes on the next one', async () => {
      await openHost();
      await userEvent.click(document.querySelector('#age')!);
      await vi.waitFor(() => expect(document.querySelector('[role="listbox"]')).not.toBeNull());
      await userEvent.keyboard('{Escape}');
      await vi.waitFor(() => expect(document.querySelector('[role="listbox"]')).toBeNull());
      await settleLayout();
      expect(document.querySelector('#save')).not.toBeNull();
      await userEvent.keyboard('{Escape}');
      await gone();
    });
  });

  describe('opened over another panel', () => {
    async function openBoth() {
      await setScreen(DESKTOP);
      const fixture = TestBed.createComponent(TwoPanels);
      await fixture.whenStable();
      await userEvent.click(document.querySelector('#opener')!);
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('second'));
      await settleLayout();
      await userEvent.click(document.querySelector('#second')!);
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('typing'));
      await settleLayout();
      const page = document.querySelector('#opener')!.closest('body > *')!;
      const held = () => page.hasAttribute('inert');
      return { ...fixture.componentInstance, held };
    }
    const gone = (id: string) =>
      vi.waitFor(() => expect(document.querySelector(`#${id}`)).toBeNull());

    it('keeps focus when the lower one closes first, and gives the page back after both', async () => {
      const { lower, upper, held } = await openBoth();
      const blurred = vi.fn();
      document.querySelector('#typing')!.addEventListener('blur', blurred);
      lower().close();
      await gone('lower');
      await settleLayout();
      expect(blurred).not.toHaveBeenCalled();
      expect(document.activeElement?.id).toBe('typing');
      expect(held()).toBe(true);
      upper().close();
      await gone('upper');
      expect(held()).toBe(false);
    });

    it('returns focus to the lower one when the upper one closes first, and still holds the page', async () => {
      const { lower, upper, held } = await openBoth();
      upper().close();
      await gone('upper');
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('second'));
      expect(held()).toBe(true);
      lower().close();
      await gone('lower');
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('opener'));
      expect(held()).toBe(false);
    });
  });
});
