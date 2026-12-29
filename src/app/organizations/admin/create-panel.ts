import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  TemplateRef,
  afterNextRender,
  afterRenderEffect,
  computed,
  contentChild,
  effect,
  inject,
  input,
  linkedSignal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideMapPin, lucideMapPinOff } from '@ng-icons/lucide';
import { HlmSkeleton } from '../../ui/skeleton';
import { AdminAlert } from './admin-alert';
import { OUTLINE_BUTTON } from './button-classes';
import { CreateFormLanding } from './create-form-landing';
import { FormPanel } from '../../core/forms/form-panel';

const NAME_THEN_GO_TO_LOCATIONS_THEN_ALERT = ['#name', 'a[href]', '[data-slot="alert"]'];

export interface CreatedProgram {
  name: string;
  slug: string;
}

/**
 * The panel of a program's create form, which needs a location first. The content is the form's
 * template. It opens by `open`, and by itself for the create fragment or `requestedBy`.
 */
@Component({
  selector: 'app-create-panel',
  imports: [AdminAlert, FormPanel, HlmSkeleton, NgIcon, NgTemplateOutlet, RouterLink],
  providers: [provideIcons({ lucideMapPin, lucideMapPinOff })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-form-panel [panelId]="'create-' + kind()" [heading]="'Create a ' + noun()" [busy]="busy()">
      <ng-template>
        <div #body>
          @switch (state()) {
            @case ('form') {
              <ng-container [ngTemplateOutlet]="form()" />
            }
            @case ('none') {
              <div class="flex flex-col items-center px-6 py-10 text-center">
                <span
                  class="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground"
                  ><ng-icon name="lucideMapPinOff" class="text-xl" aria-hidden="true"
                /></span>
                <p class="mt-4 font-medium">Add a location first</p>
                <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
                  Every {{ noun() }} is held at one or more of your locations.
                </p>
                <div class="mt-5">
                  <a [routerLink]="locationsPath()" data-slot="button" [class]="outlineButton"
                    ><ng-icon name="lucideMapPin" data-icon="inline-start" aria-hidden="true" />Go
                    to Locations</a
                  >
                </div>
              </div>
            }
            @case ('failed') {
              <div class="px-4 py-4 md:px-5">
                <app-admin-alert
                  kind="error"
                  title="The locations could not be loaded."
                  description="Check your connection and try again."
                />
              </div>
            }
            @default {
              <p role="status" class="sr-only">{{ waitingFor() ?? 'Loading the locations.' }}</p>
              <div aria-hidden="true" class="px-4 py-4 md:px-5 md:py-5">
                <div class="flex flex-col gap-5">
                  @for (field of skeletonFields; track field) {
                    <div class="flex flex-col gap-2">
                      <div class="flex h-5 items-center">
                        <div hlmSkeleton class="rounded-md h-3.5 w-16"></div>
                      </div>
                      <div
                        hlmSkeleton
                        data-slot="skeleton-input"
                        class="h-9 w-full rounded-lg pointer-coarse:h-11"
                      ></div>
                    </div>
                  }
                </div>
              </div>
            }
          }
        </div>
      </ng-template>
    </app-form-panel>
  `,
})
export class CreatePanel {
  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  private readonly landing = inject(CreateFormLanding);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly kind = input.required<'league' | 'tournament' | 'camp' | 'training'>();
  readonly noun = input.required<string>();
  /** `undefined` until the query answers. */
  readonly locations = input.required<readonly unknown[] | undefined>();
  readonly locationsFailed = input.required<boolean>();
  readonly locationsPath = input.required<string>();
  /** The button that focus returns to on close. */
  readonly opener = input.required<HTMLElement>();
  readonly busy = input(false);
  /** The status message while the form waits for more than the locations. */
  readonly waitingFor = input<string | null>(null);
  /** A query of the address that asks for the panel. */
  readonly requestedBy = input('');

  protected readonly form = contentChild.required(TemplateRef);
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly skeletonFields = [1, 2, 3];
  protected readonly state = computed(() => {
    const locations = this.locations();
    if (locations === undefined) return this.locationsFailed() ? 'failed' : 'loading';
    if (locations.length === 0) return 'none';
    return this.waitingFor() === null ? 'form' : 'loading';
  });

  private readonly panel = viewChild.required(FormPanel);
  private readonly body = viewChild<ElementRef<HTMLElement>>('body');
  private readonly requested = linkedSignal(() => this.requestedBy() !== '');
  private shownState: string | null = null;

  constructor() {
    effect(() => {
      const wanted = this.landing.pending() || this.requested();
      if (!wanted || this.state() === 'loading') return;
      this.landing.settle();
      this.requested.set(false);
      afterNextRender(() => this.open(), { injector: this.injector });
    });
    // The panel places focus when it opens. An answer that changes its content afterwards would
    // leave focus on the Close button, or on nothing.
    afterRenderEffect(() => {
      const state = this.state();
      const body = this.body()?.nativeElement;
      const shown = this.shownState;
      this.shownState = body ? state : null;
      if (!body || shown === null || shown === state || state === 'loading') return;
      if (body.contains(this.document.activeElement)) return;
      for (const selector of NAME_THEN_GO_TO_LOCATIONS_THEN_ALERT) {
        const target = body.querySelector<HTMLElement>(selector);
        if (target) return target.focus();
      }
    });
  }

  open(): void {
    this.requested.set(false);
    this.panel().open(this.opener());
  }

  /** Closes after a create, whose fragment and query go, so Back never opens the finished form. */
  created(onClosed: () => void): void {
    this.panel().close({
      onClosed: () => {
        onClosed();
        if (/[?#]/.test(this.router.url)) {
          void this.router.navigate([], { relativeTo: this.route, replaceUrl: true });
        }
      },
    });
  }
}
