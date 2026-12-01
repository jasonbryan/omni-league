import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ProgramType } from '../../../../convex/lib/programs';
import type { Role } from '../../../../convex/lib/roles';
import { slotsOf } from '../../ui/testing/helm-slots';
import { ProgramBreadcrumb } from './program-breadcrumb';
import { text } from './testing/admin-harness';

const ORG = { name: 'Gulf Coast Beach Volleyball', slug: 'gulf-coast' };
const PROGRAM = { name: 'A very long program name that the trail shortens first', slug: 'the-one' };

const SECTIONS: readonly (readonly [ProgramType, string, string])[] = [
  ['league', 'Leagues', 'leagues'],
  ['tournament', 'Tournaments', 'tournaments'],
  ['camp', 'Camps', 'camps'],
  ['training', 'Training', 'training'],
];

function draw(programType: ProgramType, role: Role): HTMLElement {
  const fixture = TestBed.createComponent(ProgramBreadcrumb);
  fixture.componentRef.setInput('programType', programType);
  fixture.componentRef.setInput('role', role);
  fixture.componentRef.setInput('organizationName', ORG.name);
  fixture.componentRef.setInput('organizationSlug', ORG.slug);
  fixture.componentRef.setInput('name', PROGRAM.name);
  fixture.componentRef.setInput('slug', PROGRAM.slug);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const listItems = (host: HTMLElement) => [
  ...host.querySelectorAll<HTMLElement>('nav ol > li:not([aria-hidden])'),
];

describe('ProgramBreadcrumb', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

  for (const [programType, label, section] of SECTIONS) {
    describe(`for a ${programType}`, () => {
      it('reads the organization, the section, and the program for an org admin', () => {
        const items = listItems(draw(programType, 'orgAdmin')).map((li) => {
          const link = li.querySelector('a')!;
          return {
            text: text(li),
            href: link.getAttribute('href'),
            current: link.getAttribute('aria-current'),
          };
        });
        expect(items).toEqual([
          { text: ORG.name, href: `/app/organizations/${ORG.slug}`, current: null },
          { text: label, href: `/app/organizations/${ORG.slug}/${section}`, current: null },
          {
            text: PROGRAM.name,
            href: `/app/organizations/${ORG.slug}/${section}/${PROGRAM.slug}`,
            current: 'page',
          },
        ]);
      });

      it('reads Your organizations and the program for an organizer who is not an org admin', () => {
        const host = draw(programType, 'leagueOrganizer');
        const items = listItems(host).map((li) => {
          const link = li.querySelector('a')!;
          return [text(li), link.getAttribute('href'), link.getAttribute('aria-current')];
        });
        expect(items).toEqual([
          ['Your organizations', '/app', null],
          [PROGRAM.name, `/app/organizations/${ORG.slug}/${section}/${PROGRAM.slug}`, 'page'],
        ]);
        expect(host.textContent).not.toContain(ORG.name);
      });
    });
  }

  it('renders helm breadcrumb slots, ending with the current page as a link', () => {
    expect(slotsOf(draw('camp', 'orgAdmin').querySelector('nav'))).toEqual([
      'breadcrumb',
      'breadcrumb-list',
      'breadcrumb-item',
      'breadcrumb-link',
      'breadcrumb-separator',
      'breadcrumb-item',
      'breadcrumb-link',
      'breadcrumb-separator',
      'breadcrumb-item',
      'breadcrumb-page',
    ]);
  });

  it('labels the navigation Breadcrumb and hides the chevrons from a screen reader', () => {
    const host = draw('tournament', 'orgAdmin');
    expect(host.querySelector('nav')!.getAttribute('aria-label')).toBe('Breadcrumb');
    expect(host.querySelectorAll('nav ol > li[aria-hidden="true"]')).toHaveLength(2);
  });

  for (const role of ['orgAdmin', 'leagueOrganizer'] as const) {
    it(`keeps the trail on one line, shortens the name first, and gives each link a 44px touch target for ${role}`, () => {
      const host = draw('training', role);
      const list = host.querySelector('ol')!;
      expect(list.className).toContain('flex-nowrap');
      const items = listItems(host);
      const current = items.at(-1)!;
      expect(current.className).toContain('min-w-');
      expect(current.className).toContain('shrink-100');
      expect(current.querySelector('a > span')!.className).toContain('truncate');
      for (const link of host.querySelectorAll('a')) {
        expect(link.className).toContain('pointer-coarse:min-h-11');
      }
    });
  }

  it('lets the organization name shorten and never shortens the Leagues label', () => {
    const [organization, section] = listItems(draw('league', 'orgAdmin'));
    expect(organization.className).toContain('min-w-');
    expect(organization.className.split(' ')).not.toContain('shrink-0');
    expect(organization.querySelector('a > span')!.className).toContain('truncate');
    expect(section.className.split(' ')).toContain('shrink-0');
  });

  it('never shortens Your organizations', () => {
    const [yourOrganizations] = listItems(draw('league', 'leagueOrganizer'));
    expect(yourOrganizations.className.split(' ')).toContain('shrink-0');
  });
});
