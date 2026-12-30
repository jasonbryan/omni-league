import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { mayInOrganization, type ProgramRole } from '../../../../convex/lib/permissions';
import type { ProgramType } from '../../../../convex/lib/programs';
import type { Role } from '../../../../convex/lib/roles';
import { HlmBreadcrumbImports } from '../../ui/breadcrumb';
import { adminPath } from './admin-path';

export const CRUMB_LINK =
  'inline-flex max-w-full items-center rounded-md font-medium hover:underline pointer-coarse:min-h-11';
export const LEAGUE_CRUMB_LINK = `${CRUMB_LINK} underline underline-offset-4`;

export const NAME_CRUMB = 'flex min-w-11';
const FIXED_LABEL_CRUMB = 'flex shrink-0';

interface Section {
  label: string;
  path: string;
}

const SECTIONS: Record<ProgramType, Section> = {
  league: { label: 'Leagues', path: 'leagues' },
  tournament: { label: 'Tournaments', path: 'tournaments' },
  camp: { label: 'Camps', path: 'camps' },
  training: { label: 'Training', path: 'training' },
};

interface Crumb {
  label: string;
  path: string;
  /** A fixed label, unlike a name, is short and never needs shortening. */
  fixedLabel: boolean;
}

/**
 * A manager who is not an admin is sent to `/app`, because the admin area shows them the no-access view.
 * The trail stays on one line so its height is known before the program loads, which keeps the h1 where the skeleton drew it.
 */
@Component({
  selector: 'app-program-breadcrumb',
  imports: [HlmBreadcrumbImports],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <nav hlmBreadcrumb aria-label="Breadcrumb">
      <ol hlmBreadcrumbList class="flex-nowrap gap-x-1.5 whitespace-nowrap">
        @for (crumb of crumbs(); track crumb.path) {
          @if (!$first) {
            <li hlmBreadcrumbSeparator class="shrink-0"></li>
          }
          <li hlmBreadcrumbItem [class]="crumb.fixedLabel ? fixedLabelCrumb : nameCrumb">
            <a hlmBreadcrumbLink [link]="crumb.path" [class]="crumbLink"
              ><span class="truncate">{{ crumb.label }}</span></a
            >
          </li>
        }
        <li hlmBreadcrumbSeparator class="shrink-0"></li>
        <li hlmBreadcrumbItem class="flex min-w-16 shrink-100">
          <a hlmBreadcrumbPage [link]="currentPath()" [class]="crumbLink"
            ><span class="truncate">{{ name() }}</span></a
          >
        </li>
      </ol>
    </nav>
  `,
})
export class ProgramBreadcrumb {
  readonly programType = input.required<ProgramType>();
  readonly role = input.required<Role | ProgramRole>();
  readonly organizationName = input.required<string>();
  readonly organizationSlug = input.required<string>();
  readonly name = input.required<string>();
  readonly slug = input.required<string>();

  protected readonly crumbLink = CRUMB_LINK;
  protected readonly nameCrumb = NAME_CRUMB;
  protected readonly fixedLabelCrumb = FIXED_LABEL_CRUMB;

  protected readonly crumbs = computed<Crumb[]>(() => {
    if (!mayInOrganization(this.role(), 'manageOrganization')) {
      return [{ label: 'Your organizations', path: '/app', fixedLabel: true }];
    }
    const slug = this.organizationSlug();
    const section = SECTIONS[this.programType()];
    return [
      { label: this.organizationName(), path: adminPath(slug), fixedLabel: false },
      { label: section.label, path: adminPath(slug, section.path), fixedLabel: true },
    ];
  });

  protected readonly currentPath = computed(() =>
    adminPath(
      this.organizationSlug(),
      `${SECTIONS[this.programType()].path}/${encodeURIComponent(this.slug())}`,
    ),
  );
}
