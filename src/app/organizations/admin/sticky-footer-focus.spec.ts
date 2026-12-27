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
        <fieldset id="format" aria-describedby="format-description format-note format-error">
          <label><input id="format-league" type="radio" name="format" /></label>
          <label><input id="format-ladder" type="radio" name="format" /></label>
          <p id="format-description">Pick how the season is played.</p>
          @if (formatNote()) {
            <div id="format-note">Someone else changed this.</div>
          }
          @if (formatInvalid()) {
            <div id="format-error">Choose a format.</div>
          }
        </fieldset>
        <fieldset id="locations" aria-describedby="locations-description locations-error">
          <p id="locations-description">Choose one or more.</p>
          <div data-slot="field"><input id="location-1" type="checkbox" /></div>
          <div data-slot="field"><input id="location-2" type="checkbox" /></div>
          @if (locationsInvalid()) {
            <div id="locations-error" data-slot="field-error">Choose a location.</div>
          }
        </fieldset>
        <fieldset id="limits" aria-describedby="limits-description">
          <p id="limits-description" data-slot="field-description">Leave a limit blank for none.</p>
          <div data-slot="field">
            <input id="maximum-teams" />
            <p id="maximum-teams-description" data-slot="field-description">Whole teams.</p>
          </div>
          <div data-slot="field">
            <input id="maximum-roster-size" />
            <p id="maximum-roster-size-description" data-slot="field-description">Whole players.</p>
          </div>
        </fieldset>
        <fieldset id="participant">
          <label><input id="participant-self" type="radio" name="participant" /></label>
          <p id="participant-help">Who is attending.</p>
        </fieldset>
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
  readonly formatNote = signal(false);
  readonly formatInvalid = signal(false);
  readonly locationsInvalid = signal(false);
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
  const formatChip = () => element.querySelector<HTMLInputElement>('#format-league')!;
  const lastFormatChip = () => element.querySelector<HTMLInputElement>('#format-ladder')!;
  const formatDescription = () => element.querySelector<HTMLElement>('#format-description')!;
  const formatNote = () => element.querySelector<HTMLElement>('#format-note')!;
  const formatError = () => element.querySelector<HTMLElement>('#format-error')!;
  const locationBox = () => element.querySelector<HTMLInputElement>('#location-1')!;
  const locationsDescription = () => element.querySelector<HTMLElement>('#locations-description')!;
  const locationsError = () => element.querySelector<HTMLElement>('#locations-error')!;
  const maximumTeams = () => element.querySelector<HTMLInputElement>('#maximum-teams')!;
  const limitsDescription = () => element.querySelector<HTMLElement>('#limits-description')!;
  const rosterDescription = () =>
    element.querySelector<HTMLElement>('#maximum-roster-size-description')!;
  const participant = () => element.querySelector<HTMLInputElement>('#participant-self')!;
  const participantHelp = () => element.querySelector<HTMLElement>('#participant-help')!;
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

  describe("a group's answers, which its fieldset names in aria-describedby", () => {
    it("lifts the lowest of a chip group's description, note, and error to 16px above the footer", async () => {
      const fixture = await render();
      host.formatNote.set(true);
      host.formatInvalid.set(true);
      await fixture.whenStable();
      const label = formatChip().closest('label')!;
      placeOnPage(label, 400, 444);
      placeOnPage(formatDescription(), 452, 492);
      placeOnPage(formatNote(), 500, 540);
      placeOnPage(formatError(), 548, 600);
      formatChip().focus();
      FakeResizeObserver.last!.callback();
      expect(scrolled).toHaveBeenCalledOnce();
      expect(formatError().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
    });

    it("lifts the description of a chip group's last chip, which keeps the same answers", async () => {
      await render();
      placeOnPage(lastFormatChip().closest('label')!, 480, 524);
      placeOnPage(formatDescription(), 532, 600);
      lastFormatChip().focus();
      FakeResizeObserver.last!.callback();
      expect(formatDescription().getBoundingClientRect().bottom).toBe(
        footerTop() - GAP_ABOVE_FOOTER_PX,
      );
    });

    it("lifts again when the chip group's error renders after a chip took focus", async () => {
      const fixture = await render();
      placeOnPage(formatChip().closest('label')!, 480, 524);
      placeOnPage(formatDescription(), 532, 552);
      formatChip().focus();
      FakeResizeObserver.last!.callback();
      expect(scrolled).not.toHaveBeenCalled();
      host.formatInvalid.set(true);
      await fixture.whenStable();
      placeOnPage(formatError(), 560, 600);
      FakeResizeObserver.last!.callback();
      expect(scrolled).toHaveBeenCalledOnce();
      expect(formatError().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
    });

    it("lifts the group's error under a check box, which sits after the rows and outside any field", async () => {
      const fixture = await render();
      host.locationsInvalid.set(true);
      await fixture.whenStable();
      placeOnPage(locationBox(), 480, 504);
      placeOnPage(locationsDescription(), 440, 470);
      placeOnPage(locationsError(), 540, 590);
      locationBox().focus();
      FakeResizeObserver.last!.callback();
      expect(scrolled).toHaveBeenCalledOnce();
      expect(locationsError().getBoundingClientRect().bottom).toBe(
        footerTop() - GAP_ABOVE_FOOTER_PX,
      );
    });

    it('ignores a named answer that sits outside the form', async () => {
      await render();
      const elsewhere = document.createElement('div');
      elsewhere.id = 'format-error';
      document.body.append(elsewhere);
      placeOnPage(formatChip().closest('label')!, 480, 524);
      placeOnPage(formatDescription(), 532, 552);
      placeOnPage(elsewhere, 560, 900);
      formatChip().focus();
      FakeResizeObserver.last!.callback();
      elsewhere.remove();
      expect(scrolled).not.toHaveBeenCalled();
    });

    for (const [padding, shown] of [
      ['72px', 'under the top bar'],
      ['108px', 'under the top bar and the offline note'],
    ] as const) {
      it(`never lifts a chip ${shown}, which html's scroll-padding-top of ${padding} keeps clear, for an answer too tall to fit`, async () => {
        const fixture = await render();
        setScrollPaddingTop(padding);
        host.formatInvalid.set(true);
        await fixture.whenStable();
        const label = formatChip().closest('label')!;
        placeOnPage(label, 300, 344);
        placeOnPage(formatDescription(), 352, 372);
        placeOnPage(formatError(), 372, 900);
        formatChip().focus();
        FakeResizeObserver.last!.callback();
        expect(scrolled).toHaveBeenCalledOnce();
        expect(label.getBoundingClientRect().top).toBe(parseFloat(padding));
      });
    }

    it('does not scroll up for a tall answer when the chip already sits above the line scroll-padding-top keeps clear', async () => {
      await render();
      setScrollPaddingTop('72px');
      placeOnPage(formatChip().closest('label')!, 40, 84);
      placeOnPage(formatDescription(), 92, 900);
      formatChip().focus();
      FakeResizeObserver.last!.callback();
      expect(scrolled).not.toHaveBeenCalled();
    });

    it('lifts a control in a fieldset that names only a description above it no more than its own field', async () => {
      await render();
      placeOnPage(limitsDescription(), 420, 450);
      placeOnPage(maximumTeams(), 480, 524);
      placeOnPage(rosterDescription(), 560, 700);
      maximumTeams().focus();
      FakeResizeObserver.last!.callback();
      expect(scrolled).not.toHaveBeenCalled();
    });

    it("lifts the own field's description of a control in a fieldset that names only a description above it", async () => {
      await render();
      placeOnPage(limitsDescription(), 420, 450);
      placeOnPage(maximumTeams(), 480, 524);
      placeOnPage(element.querySelector('#maximum-teams-description')!, 532, 600);
      maximumTeams().focus();
      FakeResizeObserver.last!.callback();
      expect(scrolled).toHaveBeenCalledOnce();
    });

    it('leaves the page alone for a radio in a fieldset with no aria-describedby', async () => {
      await render();
      placeOnPage(participant().closest('label')!, 480, 524);
      placeOnPage(participantHelp(), 532, 700);
      participant().focus();
      FakeResizeObserver.last!.callback();
      expect(scrolled).not.toHaveBeenCalled();
    });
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

  describe('a control the browser left above the viewport', () => {
    let frames: FrameRequestCallback[];

    async function focusAbove(top: number, bottom: number) {
      const fixture = await render();
      setScrollPaddingTop('72px');
      frames = [];
      vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
        frames.push(callback);
        return frames.length;
      });
      placeOnPage(field(), top, bottom);
      field().focus();
      return fixture;
    }

    const runFrames = () => frames.forEach((callback) => callback(0));

    it("scrolls up to html's scroll-padding-top, a frame after it took focus", async () => {
      await focusAbove(-243, -199);
      expect(scrolled).not.toHaveBeenCalled();
      runFrames();
      expect(scrolled).toHaveBeenCalledOnce();
      expect(field().getBoundingClientRect().top).toBe(72);
    });

    it('lands at or below scroll-padding-top when the distance is fractional', async () => {
      await focusAbove(-243.5, -199.5);
      runFrames();
      const { top } = field().getBoundingClientRect();
      expect(top).toBeGreaterThanOrEqual(72);
      expect(top).toBeLessThan(73);
    });

    it('leaves a control that only reaches under the top bar to the browser', async () => {
      await focusAbove(40, 84);
      runFrames();
      expect(scrolled).not.toHaveBeenCalled();
    });

    it('does not pull the page back when the form resizes while the user has scrolled past it', async () => {
      await focusAbove(-243, -199);
      FakeResizeObserver.last!.callback();
      expect(scrolled).not.toHaveBeenCalled();
    });

    it('does not pull the page back to a control the user scrolled past when the window regains focus', async () => {
      await focusAbove(-243, -199);
      runFrames();
      scrolled.mockClear();
      frames = [];
      placeOnPage(field(), -900, -856);
      window.dispatchEvent(new FocusEvent('blur'));
      window.dispatchEvent(new FocusEvent('focus'));
      field().dispatchEvent(new FocusEvent('focus'));
      runFrames();
      expect(scrolled).not.toHaveBeenCalled();
    });

    it('leaves the page alone when the footer is not sticky', async () => {
      const fixture = await focusAbove(-243, -199);
      host.position.set('static');
      await fixture.whenStable();
      runFrames();
      expect(scrolled).not.toHaveBeenCalled();
    });
  });

  describe('a press held in the form', () => {
    let frames: FrameRequestCallback[];

    async function renderWithFrames() {
      const fixture = await render();
      frames = [];
      vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
        frames.push(callback);
        return frames.length;
      });
      return fixture;
    }

    const runFrames = () => frames.splice(0).forEach((callback) => callback(0));
    const press = (target: Element, init: PointerEventInit = { button: 0 }) =>
      target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, ...init }));
    const release = (type: 'pointerup' | 'pointercancel' = 'pointerup') =>
      window.dispatchEvent(new PointerEvent(type));

    it('does not scroll for a focus during the press, and scrolls by the keyboard focus amount a frame after the release', async () => {
      await renderWithFrames();
      placeOnPage(field(), 572, 592);
      press(field());
      field().focus();
      runFrames();
      expect(scrolled).not.toHaveBeenCalled();
      release();
      expect(scrolled).not.toHaveBeenCalled();
      runFrames();
      expect(scrolled).toHaveBeenCalledOnce();
      expect(field().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
    });

    it('ends the hold on pointercancel the same way', async () => {
      await renderWithFrames();
      placeOnPage(field(), 572, 592);
      press(field());
      field().focus();
      runFrames();
      release('pointercancel');
      expect(scrolled).not.toHaveBeenCalled();
      runFrames();
      expect(scrolled).toHaveBeenCalledOnce();
      expect(field().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
    });

    it('ends the hold on a context menu, which no pointerup follows, so a later focus scrolls in the next frame', async () => {
      await renderWithFrames();
      placeOnPage(field(), 572, 592);
      press(field());
      window.dispatchEvent(new MouseEvent('contextmenu'));
      field().focus();
      runFrames();
      expect(scrolled).toHaveBeenCalledOnce();
      expect(field().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
    });

    it('holds a focus whose frame comes after the press began', async () => {
      await renderWithFrames();
      placeOnPage(field(), 572, 592);
      field().focus();
      press(field());
      runFrames();
      expect(scrolled).not.toHaveBeenCalled();
      release();
      runFrames();
      expect(scrolled).toHaveBeenCalledOnce();
    });

    it('waits for the release when the form resizes during the press', async () => {
      await renderWithFrames();
      placeOnPage(field(), 480, 524);
      field().focus();
      runFrames();
      press(field());
      placeOnPage(field(), 552, 596);
      FakeResizeObserver.last!.callback();
      expect(scrolled).not.toHaveBeenCalled();
      release();
      runFrames();
      expect(scrolled).toHaveBeenCalledOnce();
      expect(field().getBoundingClientRect().bottom).toBe(footerTop() - GAP_ABOVE_FOOTER_PX);
    });

    it('does not scroll a control above the top bar clearance back down on a release after a resize alone', async () => {
      await renderWithFrames();
      setScrollPaddingTop('72px');
      field().focus();
      frames.length = 0;
      placeOnPage(field(), -243, -199);
      press(field());
      FakeResizeObserver.last!.callback();
      release();
      runFrames();
      expect(scrolled).not.toHaveBeenCalled();
    });

    it('scrolls a control above the top bar clearance back down on a release after a focus', async () => {
      await renderWithFrames();
      setScrollPaddingTop('72px');
      placeOnPage(field(), -243, -199);
      press(field());
      field().focus();
      release();
      runFrames();
      expect(scrolled).toHaveBeenCalledOnce();
      expect(field().getBoundingClientRect().top).toBe(72);
    });

    it('scrolls nothing after a release when the press focused no control in the form', async () => {
      await renderWithFrames();
      field().focus();
      frames.length = 0;
      placeOnPage(field(), 572, 592);
      press(element.querySelector('form')!);
      release();
      runFrames();
      expect(scrolled).not.toHaveBeenCalled();
    });

    it('does not hold for a secondary-button press', async () => {
      await renderWithFrames();
      placeOnPage(field(), 572, 592);
      press(field(), { button: 2 });
      field().focus();
      runFrames();
      expect(scrolled).toHaveBeenCalledOnce();
    });

    it('lifts a focus in the next frame when no press is held, after an earlier press ended', async () => {
      await renderWithFrames();
      press(plain());
      release();
      placeOnPage(field(), 572, 592);
      field().focus();
      runFrames();
      expect(scrolled).toHaveBeenCalledOnce();
    });

    it('skips a focus the window-regained guard skips, after the release too', async () => {
      await renderWithFrames();
      placeOnPage(field(), 572, 592);
      press(field());
      window.dispatchEvent(new FocusEvent('focus'));
      field().focus();
      release();
      runFrames();
      expect(scrolled).not.toHaveBeenCalled();
    });

    it('stops listening for the end of a press when the form goes away', async () => {
      const fixture = await renderWithFrames();
      const removed = vi.spyOn(window, 'removeEventListener');
      host.shown.set(false);
      await fixture.whenStable();
      expect(removed.mock.calls.map(([type]) => type)).toEqual(
        expect.arrayContaining(['pointerup', 'pointercancel', 'contextmenu']),
      );
    });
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
