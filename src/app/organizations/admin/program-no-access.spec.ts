import { Title } from '@angular/platform-browser';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ProgramType } from '../../../../convex/lib/programs';
import { PRIMARY_BUTTON } from './button-classes';
import { ProgramNoAccess } from './program-no-access';
import { text } from './testing/admin-harness';

const tokens = (value: string) => value.split(/\s+/).filter(Boolean).sort();

const NOUNS: readonly (readonly [ProgramType, string, string])[] = [
  ['league', 'league', 'managers'],
  ['tournament', 'tournament', 'managers'],
  ['camp', 'camp', 'managers and coaches'],
  ['training', 'training program', 'managers and coaches'],
];

function draw(programType: ProgramType): HTMLElement {
  const fixture = TestBed.createComponent(ProgramNoAccess);
  fixture.componentRef.setInput('programType', programType);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('ProgramNoAccess', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

  for (const [programType, noun, assigned] of NOUNS) {
    it(`tells a caller who cannot manage the ${programType} so, and sends them to their organizations`, () => {
      const host = draw(programType);
      expect(text(host.querySelector('h1'))).toBe(`You can’t manage this ${noun}`);
      expect(text(host.querySelector('h1 + p'))).toBe(
        `Only owners, admins, and the ${assigned} assigned to it can open it. If you should have access, ask an owner or admin to assign it to you.`,
      );
      const link = host.querySelector<HTMLAnchorElement>('a[data-slot="button"]')!;
      expect([text(link), link.getAttribute('href')]).toEqual(['Go to your organizations', '/app']);
      expect(tokens(link.className)).toEqual(tokens(`${PRIMARY_BUTTON} mt-8`));
      expect(link.querySelector('ng-icon[data-icon="inline-start"]')).not.toBeNull();
      expect(host.querySelector('ng-icon[name="lucideLock"]')).not.toBeNull();
      expect(host.querySelector('[data-slot="card"]')).not.toBeNull();
    });
  }

  it('sets the tab title to No access', () => {
    draw('camp');
    expect(TestBed.inject(Title).getTitle()).toBe('No access | Omni League');
  });
});
