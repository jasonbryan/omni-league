import { TestBed } from '@angular/core/testing';
import { OfflineLine } from './offline-line';

function create(text = "The pending invites show when you're connected.") {
  const fixture = TestBed.createComponent(OfflineLine);
  fixture.componentRef.setInput('text', text);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('OfflineLine', () => {
  it('renders its text in one muted small paragraph, as the offline line slot', () => {
    const host = create();
    const line = host.querySelector('p[data-slot="offline-line"]');
    expect(host.children).toHaveLength(1);
    expect(line?.className).toBe('flex items-start gap-1.5 text-sm text-muted-foreground');
    expect(line?.textContent?.trim()).toBe("The pending invites show when you're connected.");
  });

  it('draws the wifi-off icon before the text, hidden from assistive technology', () => {
    const line = create().querySelector('p[data-slot="offline-line"]')!;
    const icon = line.querySelector('ng-icon');
    expect(icon?.getAttribute('name')).toBe('lucideWifiOff');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.className).toBe('mt-0.5 shrink-0 text-base');
    expect(line.firstElementChild).toBe(icon);
  });

  it('has no role and no live region, because the shell already announces the connection', () => {
    const host = create();
    const line = host.querySelector('p')!;
    for (const element of [host, line]) {
      expect(element.hasAttribute('role')).toBe(false);
      expect(element.hasAttribute('aria-live')).toBe(false);
    }
    expect(host.querySelector('[aria-live], [role="status"], [role="alert"]')).toBeNull();
  });

  it('shows the text it is given', () => {
    const host = create("The teams in this season show when you're connected.");
    expect(host.querySelector('[data-slot="offline-line"]')?.textContent?.trim()).toBe(
      "The teams in this season show when you're connected.",
    );
  });
});
