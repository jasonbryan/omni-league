import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { GAP_ABOVE_FOOTER_PX, StickyFooterFocus } from './sticky-footer-focus';

class FakeResizeObserver {
  static last: FakeResizeObserver | undefined;
  observed: Element[] = [];
  disconnected = false;
  constructor(readonly callback: () => void) {
    FakeResizeObserver.last = this;
  }
  observe(element: Element) {
    this.observed.push(element);
  }
  disconnect() {
    this.disconnected = true;
  }
}

@Component({
  imports: [StickyFooterFocus],
  template: `
    @if (shown()) {
      <form appStickyFooterFocus>
        <input id="field" />
        <div id="status" tabindex="-1">Saved.</div>
        <div data-slot="field">
          <input id="address" data-keep-in-view="address-status address-error" />
          <p id="address-description" data-slot="field-description">Your page lives here.</p>
          <div id="address-status">Available</div>
          @if (addressTaken()) {
            <div id="address-error">That address is taken.</div>
          }
        </div>
        <div data-slot="field">
          <input id="age" />
          <p id="age-description" data-slot="field-description">Whole years.</p>
          @if (ageInvalid()) {
            <div data-slot="field-error" id="age-error">Enter a whole number of years.</div>
          }
        </div>
        <div data-slot="field">
          <div data-slot="field-error" id="other-error">Enter a name.</div>
        </div>
        <div data-slot="field">
          <p id="note-description" data-slot="field-description">Shown above the control.</p>
          <input id="note" />
        </div>
        <div data-slot="field">
          <input id="plain" />
        </div>
        <div data-slot="form-footer" [style.position]="position()">
          <button id="submit" type="submit">Save</button>
        </div>
      </form>
    }
  `,
})
class Host {
  readonly shown = signal(true);
  readonly position = signal('sticky');
  readonly addressTaken = signal(false);
  readonly ageInvalid = signal(false);
}

describe('StickyFooterFocus', () => {
  let host: Host;
  let element: HTMLElement;
  let scrolled: ReturnType<typeof vi.fn<(options?: ScrollToOptions) => void>>;
  let scrollY: number;

  function rect(top: number, bottom: number): DOMRect {
    return { top, bottom, left: 0, right: 100, width: 100, height: bottom - top } as DOMRect;
  }

  function placeOnPage(element: Element, top: number, bottom: number) {
    element.getBoundingClientRect = () => rect(top - scrollY, bottom - scrollY);
  }

  async function render() {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    const fixture = TestBed.createComponent(Host);
    element = fixture.nativeElement as HTMLElement;
    document.body.append(element);
    host = fixture.componentInstance;
    await fixture.whenStable();
    footer().getBoundingClientRect = () => rect(570, 640);
    scrollY = 0;
    scrolled = vi.fn<(options?: ScrollToOptions) => void>((options) => {
      scrollY += options?.top ?? 0;
    });
    vi.spyOn(window, 'scrollBy').mockImplementation(scrolled as typeof window.scrollBy);
    return fixture;
  }

  const field = () => element.querySelector<HTMLInputElement>('#field')!;
  const status = () => element.querySelector<HTMLElement>('#status')!;
  const address = () => element.querySelector<HTMLInputElement>('#address')!;
  const addressStatus = () => element.querySelector<HTMLElement>('#address-status')!;
  const addressError = () => element.querySelector<HTMLElement>('#address-error')!;
  const age = () => element.querySelector<HTMLInputElement>('#age')!;
  const ageDescription = () => element.querySelector<HTMLElement>('#age-description')!;
  const ageError = () => element.querySelector<HTMLElement>('#age-error')!;
  const otherError = () => element.querySelector<HTMLElement>('#other-error')!;
  const addressDescription = () => element.querySelector<HTMLElement>('#address-description')!;
  const note = () => element.querySelector<HTMLInputElement>('#note')!;
  const noteDescription = () => element.querySelector<HTMLElement>('#note-description')!;
  const plain = () => element.querySelector<HTMLInputElement>('#plain')!;
  const footer = () => element.querySelector<HTMLElement>('[data-slot="form-footer"]')!;
  const footerTop = () => footer().getBoundingClientRect().top;

  function setScrollPaddingTop(padding: string) {
    document.documentElement.style.setProperty('scroll-padding-top', padding);
  }

  afterEach(() => {
    document.documentElement.style.removeProperty('scroll-padding-top');
    element?.remove();
    FakeResizeObserver.last = undefined;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('scrolls the focused control back into view when the form grows and pushes it under the sticky footer', async () => {
    await render();
    expect(FakeResizeObserver.last?.observed).toEqual([element.querySelector('form')]);
    field().focus();
    placeOnPage(field(), 552, 596);
    FakeResizeObserver.last!.callback();
    expect(scrolled).toHaveBeenCalledOnce();
    expect(field().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
  });

  it('clears the footer once it rises to the bottom of the viewport, when the page is scrolled too little for it to stick', async () => {
    await render();
    vi.stubGlobal('innerHeight', 640);
    const footerHeight = 69;
    const stuckTop = 640 - footerHeight;
    const scrollToStick = 57;
    const heldTop = stuckTop + scrollToStick;
    footer().getBoundingClientRect = () => {
      const top = Math.max(stuckTop, heldTop - scrollY);
      return rect(top, top + footerHeight);
    };
    field().focus();
    placeOnPage(field(), 691, 735);
    FakeResizeObserver.last!.callback();
    expect(footerTop()).toBe(stuckTop);
    expect(field().getBoundingClientRect().bottom).toBe(stuckTop - GAP_ABOVE_FOOTER_PX);
  });

  it('brings a focused element with tabindex="-1" from under the footer to wholly above it', async () => {
    await render();
    placeOnPage(status(), 590, 630);
    status().focus();
    FakeResizeObserver.last!.callback();
    expect(status().getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
    expect(status().getBoundingClientRect().bottom).toBeLessThanOrEqual(footerTop());
  });

  it('measures a chip by its label, as the radio inside it is visually hidden', async () => {
    await render();
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    label.append(radio);
    field().before(label);
    placeOnPage(label, 540, 584);
    placeOnPage(radio, 540, 541);
    radio.focus();
    FakeResizeObserver.last!.callback();
    expect(label.getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
  });

  it('lifts the lowest of the status and the error under the focused control to 16px above the footer', async () => {
    const fixture = await render();
    host.addressTaken.set(true);
    await fixture.whenStable();
    placeOnPage(address(), 500, 544);
    placeOnPage(addressStatus(), 552, 572);
    placeOnPage(addressError(), 552, 592);
    address().focus();
    FakeResizeObserver.last!.callback();
    expect(scrolled).toHaveBeenCalledOnce();
    expect(addressError().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
  });

  it('lifts again when an error renders under the focused control after it took focus', async () => {
    const fixture = await render();
    placeOnPage(address(), 480, 524);
    placeOnPage(addressStatus(), 532, 552);
    address().focus();
    FakeResizeObserver.last!.callback();
    expect(scrolled).not.toHaveBeenCalled();
    host.addressTaken.set(true);
    await fixture.whenStable();
    placeOnPage(addressError(), 532, 572);
    FakeResizeObserver.last!.callback();
    expect(scrolled).toHaveBeenCalledOnce();
    expect(addressError().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
  });

  it('never lifts the focused control above the top of the viewport to show what is under it', async () => {
    const fixture = await render();
    host.addressTaken.set(true);
    await fixture.whenStable();
    placeOnPage(address(), 300, 344);
    placeOnPage(addressStatus(), 352, 372);
    placeOnPage(addressError(), 352, 900);
    address().focus();
    FakeResizeObserver.last!.callback();
    expect(address().getBoundingClientRect().top).toBe(0);
  });

  it("lifts the error in the focused control's field, which it does not name, to 16px above the footer", async () => {
    const fixture = await render();
    host.ageInvalid.set(true);
    await fixture.whenStable();
    placeOnPage(age(), 480, 524);
    placeOnPage(ageDescription(), 532, 552);
    placeOnPage(ageError(), 552, 592);
    placeOnPage(otherError(), 600, 640);
    age().focus();
    FakeResizeObserver.last!.callback();
    expect(scrolled).toHaveBeenCalledOnce();
    expect(ageError().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
  });

  it("lifts again when the error in the focused control's field renders after it took focus", async () => {
    const fixture = await render();
    placeOnPage(age(), 480, 524);
    placeOnPage(ageDescription(), 532, 552);
    placeOnPage(otherError(), 600, 640);
    age().focus();
    FakeResizeObserver.last!.callback();
    expect(scrolled).not.toHaveBeenCalled();
    host.ageInvalid.set(true);
    await fixture.whenStable();
    placeOnPage(ageError(), 552, 592);
    FakeResizeObserver.last!.callback();
    expect(scrolled).toHaveBeenCalledOnce();
    expect(ageError().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
  });

  it("lifts the lowest of several errors in the focused control's field to 16px above the footer", async () => {
    const fixture = await render();
    host.ageInvalid.set(true);
    await fixture.whenStable();
    const secondError = document.createElement('div');
    secondError.dataset['slot'] = 'field-error';
    ageError().after(secondError);
    placeOnPage(age(), 480, 524);
    placeOnPage(ageDescription(), 532, 552);
    placeOnPage(ageError(), 552, 592);
    placeOnPage(secondError, 592, 632);
    age().focus();
    FakeResizeObserver.last!.callback();
    expect(scrolled).toHaveBeenCalledOnce();
    expect(secondError.getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
  });

  it("lifts the focused control's own description, not another field's error, to 16px above the footer", async () => {
    await render();
    placeOnPage(age(), 480, 524);
    placeOnPage(ageDescription(), 532, 600);
    placeOnPage(otherError(), 600, 640);
    age().focus();
    FakeResizeObserver.last!.callback();
    expect(scrolled).toHaveBeenCalledOnce();
    expect(ageDescription().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
  });

  it('lifts the lowest of the description and the error under the focused control', async () => {
    const fixture = await render();
    host.ageInvalid.set(true);
    await fixture.whenStable();
    placeOnPage(age(), 480, 524);
    placeOnPage(ageDescription(), 532, 600);
    placeOnPage(ageError(), 600, 640);
    age().focus();
    FakeResizeObserver.last!.callback();
    expect(ageError().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
  });

  it('lifts again when the description under the focused control grows after it took focus', async () => {
    await render();
    placeOnPage(age(), 480, 524);
    placeOnPage(ageDescription(), 532, 552);
    age().focus();
    FakeResizeObserver.last!.callback();
    expect(scrolled).not.toHaveBeenCalled();
    placeOnPage(ageDescription(), 532, 600);
    FakeResizeObserver.last!.callback();
    expect(scrolled).toHaveBeenCalledOnce();
    expect(ageDescription().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
  });

  it('does not lift the description of a control that names its answers, which stay the only thing kept', async () => {
    await render();
    placeOnPage(address(), 480, 524);
    placeOnPage(addressDescription(), 532, 640);
    address().focus();
    FakeResizeObserver.last!.callback();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('keeps the named answer of a control above the footer, though its description is lower', async () => {
    await render();
    placeOnPage(address(), 480, 524);
    placeOnPage(addressStatus(), 532, 580);
    placeOnPage(addressDescription(), 580, 640);
    address().focus();
    FakeResizeObserver.last!.callback();
    expect(addressStatus().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
  });

  it('leaves the page alone for a description above the control that is clear of the footer', async () => {
    await render();
    placeOnPage(noteDescription(), 430, 462);
    placeOnPage(note(), 470, 514);
    note().focus();
    FakeResizeObserver.last!.callback();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('lifts a control under the footer by the control alone when its description is above it', async () => {
    await render();
    placeOnPage(noteDescription(), 508, 544);
    placeOnPage(note(), 552, 596);
    note().focus();
    FakeResizeObserver.last!.callback();
    expect(note().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
  });

  it('leaves the page alone for a control with no description or error in its field', async () => {
    await render();
    placeOnPage(plain(), 480, 524);
    plain().focus();
    FakeResizeObserver.last!.callback();
    expect(scrolled).not.toHaveBeenCalled();
  });

  for (const padding of ['72px', '108px']) {
    it(`never lifts the control above html's scroll-padding-top of ${padding} for a description too tall to fit`, async () => {
      await render();
      setScrollPaddingTop(padding);
      placeOnPage(age(), 300, 344);
      placeOnPage(ageDescription(), 352, 900);
      age().focus();
      FakeResizeObserver.last!.callback();
      expect(scrolled).toHaveBeenCalledOnce();
      expect(age().getBoundingClientRect().top).toBe(parseFloat(padding));
    });
  }

  it('does not scroll up for a tall description when the control already sits above the line scroll-padding-top keeps clear', async () => {
    await render();
    setScrollPaddingTop('72px');
    placeOnPage(age(), 40, 84);
    placeOnPage(ageDescription(), 92, 900);
    age().focus();
    FakeResizeObserver.last!.callback();
    expect(scrolled).not.toHaveBeenCalled();
  });

  for (const [padding, note] of [
    ['72px', 'under the top bar'],
    ['108px', 'under the top bar and the offline note'],
  ] as const) {
    it(`never lifts the focused control ${note}, which html's scroll-padding-top of ${padding} keeps clear`, async () => {
      const fixture = await render();
      setScrollPaddingTop(padding);
      host.addressTaken.set(true);
      await fixture.whenStable();
      placeOnPage(address(), 300, 344);
      placeOnPage(addressStatus(), 352, 372);
      placeOnPage(addressError(), 372, 900);
      address().focus();
      FakeResizeObserver.last!.callback();
      expect(scrolled).toHaveBeenCalledOnce();
      expect(address().getBoundingClientRect().top).toBe(parseFloat(padding));
    });
  }

  it('does not scroll up when the focused control already sits above the line scroll-padding-top keeps clear', async () => {
    const fixture = await render();
    setScrollPaddingTop('72px');
    host.addressTaken.set(true);
    await fixture.whenStable();
    placeOnPage(address(), 40, 84);
    placeOnPage(addressStatus(), 92, 112);
    placeOnPage(addressError(), 112, 900);
    address().focus();
    FakeResizeObserver.last!.callback();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('ignores a named answer that sits outside the form', async () => {
    await render();
    const elsewhere = document.createElement('div');
    elsewhere.id = 'address-error';
    document.body.append(elsewhere);
    placeOnPage(address(), 480, 524);
    placeOnPage(addressStatus(), 532, 552);
    placeOnPage(elsewhere, 560, 900);
    address().focus();
    FakeResizeObserver.last!.callback();
    elsewhere.remove();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('leaves the page alone for a control clear of the footer when what is under it is not named by it', async () => {
    await render();
    field().focus();
    placeOnPage(field(), 500, 544);
    placeOnPage(status(), 552, 600);
    FakeResizeObserver.last!.callback();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('leaves the page alone while the focused control is clear of the footer', async () => {
    await render();
    field().focus();
    placeOnPage(field(), 480, 524);
    FakeResizeObserver.last!.callback();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('leaves the page alone when the footer is not sticky, as on wide screens', async () => {
    const fixture = await render();
    host.position.set('static');
    await fixture.whenStable();
    field().focus();
    placeOnPage(field(), 600, 640);
    FakeResizeObserver.last!.callback();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('ignores the button inside the footer and focus outside the form', async () => {
    await render();
    element.querySelector<HTMLButtonElement>('#submit')!.focus();
    FakeResizeObserver.last!.callback();
    field().blur();
    FakeResizeObserver.last!.callback();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('checks again a frame after a control takes focus, once the browser has scrolled to it', async () => {
    await render();
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    placeOnPage(field(), 572, 592);
    field().focus();
    expect(scrolled).not.toHaveBeenCalled();
    frames.forEach((callback) => callback(0));
    expect(scrolled).toHaveBeenCalledOnce();
    expect(field().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
  });

  it('checks a control that takes focus without a focusin event, as a date input does in WebKit', async () => {
    await render();
    element.addEventListener('focusin', (event) => event.stopPropagation(), true);
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    placeOnPage(field(), 572, 592);
    field().focus();
    frames.forEach((callback) => callback(0));
    expect(scrolled).toHaveBeenCalledOnce();
    expect(field().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
  });

  it('stops observing when the form goes away', async () => {
    const fixture = await render();
    const observer = FakeResizeObserver.last!;
    host.shown.set(false);
    await fixture.whenStable();
    expect(observer.disconnected).toBe(true);
  });

  it('stops listening for focus when the form goes away', async () => {
    const fixture = await render();
    const form = element.querySelector('form')!;
    host.shown.set(false);
    await fixture.whenStable();
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    form.dispatchEvent(new FocusEvent('focus'));
    expect(frames).toEqual([]);
  });
});
