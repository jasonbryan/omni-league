import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { isPlainClick } from '../../shell/follow-link';

/** Takes the organizer to the Teams section of the same page. */
@Component({
  selector: 'app-team-list-link',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline' },
  // A bare #teams would resolve against <base href="/"> to the home page.
  template: `<a [href]="href()" [class]="link" (click)="jump($event)">See the team list</a>`,
})
export class TeamListLink {
  readonly pageHref = input.required<string>();

  private readonly document = inject(DOCUMENT);

  protected readonly link =
    'underline underline-offset-4 hover:text-foreground pointer-coarse:-my-3 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center';
  protected readonly href = computed(() => `${this.pageHref()}#teams`);

  protected jump(event: MouseEvent): void {
    const teams = this.document.getElementById('teams');
    if (!teams || !isPlainClick(event)) return;
    event.preventDefault();
    teams.scrollIntoView();
    this.document.getElementById('teams-heading')?.focus({ preventScroll: true });
  }
}
