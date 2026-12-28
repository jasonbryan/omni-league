import { TestBed } from '@angular/core/testing';
import { FieldNoteText } from './field-note';
import { WebAddressStatus } from './web-address-status';

const NOTE_CLASSES = 'text-foreground text-sm font-normal flex items-start gap-1.5';
const tokens = (value: string) => value.split(/\s+/).filter(Boolean).sort();

describe('the field note and the web address status', () => {
  // TestBed removes only roots whose id starts with `root`, and the status host replaces that id.
  afterEach(() => document.querySelector('#slug-availability')?.remove());

  it('draws the field note paragraph with the note class set and its text', () => {
    const fixture = TestBed.createComponent(FieldNoteText);
    fixture.componentRef.setInput('id', 'name-note');
    fixture.componentRef.setInput('note', { kind: 'changed', value: 'Bay Rec' });
    fixture.detectChanges();

    const note = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[data-slot="field-note"]',
    )!;
    expect(note.id).toBe('name-note');
    expect(tokens(note.className)).toEqual(tokens(NOTE_CLASSES));
    expect(note.textContent).toContain('Someone else changed this to "Bay Rec".');
  });

  it('draws the web address status as an empty polite status, and says Available when it is', () => {
    const fixture = TestBed.createComponent(WebAddressStatus);
    fixture.componentRef.setInput('available', false);
    fixture.detectChanges();

    const status = fixture.nativeElement as HTMLElement;
    expect(status.getAttribute('role')).toBe('status');
    expect(status.id).toBe('slug-availability');
    expect(status.getAttribute('data-slot')).toBe('field-status');
    expect(status.textContent.trim()).toBe('');

    fixture.componentRef.setInput('available', true);
    fixture.detectChanges();
    expect(status.textContent).toContain('Available');
  });

  it('leaves no web address status in the page for the spec files after it', () => {
    expect(document.querySelector('#slug-availability')).toBeNull();
  });
});
