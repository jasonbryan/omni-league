import { NgTemplateOutlet, isPlatformServer } from '@angular/common';
import {
  ApplicationRef,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  EnvironmentInjector,
  InjectionToken,
  Injector,
  PLATFORM_ID,
  TemplateRef,
  computed,
  contentChild,
  createComponent,
  inject,
  input,
  inputBinding,
  signal,
  viewChild,
  type ComponentRef,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideMenu } from '@ng-icons/lucide';
import { filter, map } from 'rxjs';
import { injectOnline } from '../core/data/convex';
import { isChunkLoadFailure } from '../core/navigation-failure';
import { PageTitle } from '../core/page-title';
import { MainFocusRecord } from '../core/replaced-focus';
import { SKELETON_CLASSES } from '../ui/skeleton';
import { AccountRow } from './account-row';
import { HomeSidebar } from './home-sidebar';
import { NavLoadAlert } from './nav-load-alert';
import { OfflineNote } from './offline-note';
import type { ShellSheet } from './shell-sheet';
import { ShellSidebar } from './shell-sidebar';
import { isPlainPrimaryPress, keepSkipLinkFocused, skipLinkHref } from './skip-link';

export const LOAD_SHELL_SHEET = new InjectionToken<() => Promise<typeof import('./shell-sheet')>>(
  'LOAD_SHELL_SHEET',
  { factory: () => () => import('./shell-sheet') },
);

@Component({
  selector: 'app-shell',
  imports: [AccountRow, HomeSidebar, NavLoadAlert, NgIcon, NgTemplateOutlet, OfflineNote],
  providers: [provideIcons({ lucideMenu })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'dropPendingOpen()' },
  template: `
    <a
      [href]="skipHref()"
      (mousedown)="keepSkipLinkFocused($event)"
      (click)="skipToMain($event)"
      class="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >Skip to main content</a
    >
    <div class="min-h-dvh bg-background lg:flex lg:[--top-bar-h:0px]">
      <div class="hidden w-64 shrink-0 border-e border-sidebar-border bg-sidebar lg:block">
        <div class="sticky top-0 flex h-dvh flex-col px-3 py-4">
          <ng-container [ngTemplateOutlet]="sidebarBody" />
        </div>
      </div>
      <div class="flex min-h-dvh min-w-0 flex-1 flex-col">
        <header
          class="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-sidebar-border bg-sidebar px-3 text-sidebar-foreground md:px-4 lg:hidden [&,&_*]:scroll-mt-[calc(-4.5rem-var(--offline-note-h,0px))]"
        >
          <button
            #menuButton
            type="button"
            data-slot="button"
            class="data-[matches-spartan-invalid=true]:ring-destructive/20 dark:data-[matches-spartan-invalid=true]:ring-destructive/40 data-[matches-spartan-invalid=true]:border-destructive dark:data-[matches-spartan-invalid=true]:border-destructive/50 rounded-lg border border-transparent bg-clip-padding text-sm font-medium active:not-aria-[haspopup]:translate-y-px data-[matches-spartan-invalid=true]:ring-3 [&_ng-icon:not([class*='text-'])]:text-[length:--spacing(4)] group/button inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-all select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_ng-icon]:pointer-events-none [&_ng-icon]:shrink-0 hover:bg-muted hover:text-foreground dark:hover:bg-muted/50 aria-expanded:bg-muted aria-expanded:text-foreground size-9 -ms-1.5"
            aria-label="Open navigation"
            aria-haspopup="dialog"
            [attr.aria-expanded]="sheetOpen()"
            [attr.aria-controls]="sheetOpen() ? sheet()?.dialogId() : null"
            (click)="openSheet()"
          >
            <ng-icon name="lucideMenu" class="text-xl" aria-hidden="true" />
          </button>
          <p class="min-w-0 flex-1 truncate text-sm font-semibold">{{ title() }}</p>
          <app-account-row variant="slimBar" />
        </header>
        <app-offline-note />
        @if (loadFailed()) {
          <app-nav-load-alert [pending]="pressWaiting()" (retry)="openSheet()" />
        }
        <main #main id="main" tabindex="-1" class="min-w-0 flex-1 focus:outline-none">
          <ng-content />
        </main>
      </div>
    </div>

    <ng-template #sidebarBody>
      <div class="min-h-0 flex-1 overflow-y-auto">
        @if (sidebar(); as sidebar) {
          <ng-container [ngTemplateOutlet]="sidebar.template" />
        } @else if (showSkeleton()) {
          <p role="status" class="sr-only">Loading navigation.</p>
          <div aria-hidden="true" class="flex flex-col gap-4">
            <div data-slot="sidebar-head-skeleton" class="flex min-h-11 items-center gap-3 p-2">
              <div
                data-slot="sidebar-mark-skeleton"
                class="${SKELETON_CLASSES} size-9 shrink-0 rounded-lg"
              ></div>
              <div class="flex min-w-0 flex-1 flex-col gap-2">
                <div
                  data-slot="sidebar-text-skeleton"
                  class="${SKELETON_CLASSES} h-3.5 w-36 rounded-md"
                ></div>
                <div
                  data-slot="sidebar-text-skeleton"
                  class="${SKELETON_CLASSES} h-3 w-20 rounded-md"
                ></div>
              </div>
            </div>
            <div class="flex flex-col gap-0.5">
              @for (width of rowWidths; track $index) {
                <div
                  data-slot="sidebar-row-skeleton"
                  class="flex min-h-9 items-center px-3 pointer-coarse:min-h-11"
                >
                  <div
                    data-slot="skeleton"
                    class="${SKELETON_CLASSES} h-5 rounded-md"
                    [class]="width"
                  ></div>
                </div>
              }
            </div>
          </div>
        } @else {
          <app-home-sidebar />
        }
      </div>
      <div class="shrink-0 border-t border-sidebar-border pt-3">
        <app-account-row />
      </div>
    </ng-template>
  `,
})
export class Shell {
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly loadShellSheet = inject(LOAD_SHELL_SHEET);
  private readonly appRef = inject(ApplicationRef);
  private readonly environmentInjector = inject(EnvironmentInjector);
  private readonly injector = inject(Injector);
  private readonly changeDetectorRef = inject(ChangeDetectorRef);

  readonly sidebarPending = input(false);
  private readonly online = injectOnline();
  protected readonly showSkeleton = computed(() => this.sidebarPending() && this.online());

  protected readonly sidebar = contentChild(ShellSidebar);
  protected readonly title = inject(PageTitle).barText;
  protected readonly rowWidths = ['w-28', 'w-24', 'w-24', 'w-20'];
  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');
  private readonly menuButton = viewChild<ElementRef<HTMLButtonElement>>('menuButton');
  private readonly loadAlert = viewChild(NavLoadAlert);
  private readonly sidebarBodyTemplate = viewChild.required<TemplateRef<unknown>>('sidebarBody');

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );
  private readonly onServer = isPlatformServer(inject(PLATFORM_ID));
  protected readonly keepSkipLinkFocused = keepSkipLinkFocused;
  protected readonly skipHref = computed(() =>
    skipLinkHref(this.router, this.url(), !this.onServer),
  );

  protected readonly sheet = signal<ShellSheet | null>(null);
  protected readonly sheetOpen = computed(() => this.sheet()?.isOpen() ?? false);
  private sheetLoad: Promise<ShellSheet | null> | null = null;
  protected readonly pressWaiting = signal(false);
  protected readonly loadFailed = signal(false);
  private sheetRef: ComponentRef<ShellSheet> | null = null;

  constructor() {
    inject(MainFocusRecord).listen();
    this.destroyRef.onDestroy(() => {
      this.sheetRef?.destroy();
      this.sheetRef = null;
    });
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationStart),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.dropPendingOpen();
        this.loadFailed.set(false);
      });
  }

  protected dropPendingOpen(): void {
    this.pressWaiting.set(false);
  }

  protected skipToMain(event: MouseEvent): void {
    if (!isPlainPrimaryPress(event)) return;
    event.preventDefault();
    this.main().nativeElement.focus();
  }

  protected async openSheet(): Promise<void> {
    this.pressWaiting.set(true);
    this.sheetLoad ??= this.loadSheet().catch((error: unknown) => {
      this.sheetLoad = null;
      throw error;
    });
    let sheet: ShellSheet | null;
    try {
      sheet = await this.sheetLoad;
    } catch (error) {
      this.showLoadFailure();
      if (isChunkLoadFailure(error)) return;
      throw error;
    }
    if (sheet) this.hideLoadFailure();
    if (!this.pressWaiting()) return;
    this.pressWaiting.set(false);
    if (!sheet || this.destroyRef.destroyed || this.router.currentNavigation()) return;
    sheet.open();
  }

  private showLoadFailure(): void {
    const stillWaiting = this.pressWaiting();
    this.pressWaiting.set(false);
    if (!stillWaiting || this.destroyRef.destroyed || this.router.currentNavigation()) return;
    this.loadFailed.set(true);
    this.changeDetectorRef.detectChanges();
    this.loadAlert()?.focus();
  }

  private hideLoadFailure(): void {
    if (this.destroyRef.destroyed) return;
    if (this.loadAlert()?.holdsFocus()) this.menuButton()?.nativeElement.focus();
    this.loadFailed.set(false);
  }

  private async loadSheet(): Promise<ShellSheet | null> {
    const { ShellSheet } = await this.loadShellSheet();
    if (this.destroyRef.destroyed) return null;
    const menuButton = this.menuButton()?.nativeElement;
    if (!menuButton) throw new Error('app-shell: no menu button for the sheet');
    const ref = createComponent(ShellSheet, {
      environmentInjector: this.environmentInjector,
      elementInjector: this.injector,
      bindings: [
        inputBinding('sidebar', this.sidebarBodyTemplate),
        inputBinding('returnFocus', () => menuButton),
      ],
    });
    this.sheetRef = ref;
    this.appRef.attachView(ref.hostView);
    try {
      ref.changeDetectorRef.detectChanges();
    } catch (error) {
      ref.destroy();
      this.sheetRef = null;
      throw error;
    }
    this.sheet.set(ref.instance);
    return ref.instance;
  }
}
