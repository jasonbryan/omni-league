import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  afterRenderEffect,
  computed,
  linkedSignal,
  resource,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { SwPush } from '@angular/service-worker';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideArrowLeft,
  lucideBell,
  lucideBellOff,
  lucideShare,
  lucideSmartphone,
  lucideSquarePlus,
} from '@ng-icons/lucide';
import { RouterLink } from '@angular/router';
import { EMPTY } from 'rxjs';
import { isAllowedPushEndpoint } from '../../../convex/lib/pushSubscription';
import { AuthService } from '../core/auth/auth.service';
import {
  ConvexOfflineError,
  api,
  injectMutation,
  injectOnline,
  injectQuery,
  skipToken,
} from '../core/data/convex';
import { RELOAD_PAGE } from '../core/service-worker/app-updates';
import { AdminAlert } from '../organizations/admin/admin-alert';
import { AdminOfflineAlert } from '../organizations/admin/admin-offline-alert';
import { HlmBadge } from '../ui/badge';
import { Shell } from '../shell';
import { BACK_LINK, OUTLINE_BUTTON, PRIMARY_BUTTON } from '../ui/button/button-classes';
import { HlmCard } from '../ui/card';
import { HlmSpinner } from '../ui/spinner';
import type { Id } from '../../../convex/_generated/dataModel';
import { PUSH_DEVICE } from './push-device';
import { PushUsers } from './push-users';
import { TestNotification } from './test-notification';
import { HlmSkeleton } from '../ui/skeleton';

export { PushSubscriptionLifecycle } from './push-subscription-lifecycle';

export type DeviceState = 'checking' | 'not-available' | 'install-first' | 'blocked' | 'off' | 'on';
type Busy = 'idle' | 'turning-on' | 'turning-off';
type Change = 'on' | 'off';
interface RegistrationRead {
  subscription: PushSubscription | null;
  activated: boolean;
}
type Alert = { kind: 'offline' | 'failed'; change: Change } | null;

const STEP_NUMBER =
  'flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground';

@Component({
  selector: 'app-notifications-page',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    HlmBadge,
    HlmCard,
    HlmSkeleton,
    HlmSpinner,
    NgIcon,
    RouterLink,
    Shell,
    TestNotification,
  ],
  providers: [
    provideIcons({
      lucideArrowLeft,
      lucideBell,
      lucideBellOff,
      lucideShare,
      lucideSmartphone,
      lucideSquarePlus,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-shell>
      <div class="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8">
        <a routerLink="/app" [class]="backLink"
          ><ng-icon name="lucideArrowLeft" class="text-base" aria-hidden="true" />Home</a
        >
        <h1 class="mt-3 text-2xl font-semibold tracking-tight md:text-3xl">Notifications</h1>
        <p class="mt-1 max-w-xl text-sm text-muted-foreground">
          Game reminders, schedule changes, and score updates, on the phones and computers you
          choose.
        </p>
        <section
          hlmCard
          size="bare"
          aria-labelledby="device-heading"
          class="mt-6 max-w-xl overflow-hidden"
        >
          <div
            class="flex items-center justify-between gap-3 border-b border-border px-4 py-3 md:px-5"
          >
            <h2 id="device-heading" class="font-semibold">This device</h2>
            @switch (state()) {
              @case ('checking') {
                <span hlmSkeleton aria-hidden="true" class="h-5 w-14 rounded-4xl"></span>
              }
              @case ('on') {
                <span hlmBadge variant="secondary"
                  ><ng-icon name="lucideBell" data-icon="inline-start" aria-hidden="true" />On</span
                >
              }
              @case ('blocked') {
                <span hlmBadge variant="destructive"
                  ><ng-icon
                    name="lucideBellOff"
                    data-icon="inline-start"
                    aria-hidden="true"
                  />Blocked</span
                >
              }
              @case ('not-available') {
                <span hlmBadge variant="secondary">Not available</span>
              }
              @case ('install-first') {
                <span hlmBadge variant="secondary"
                  ><ng-icon
                    name="lucideSmartphone"
                    data-icon="inline-start"
                    aria-hidden="true"
                  />Install first</span
                >
              }
              @default {
                <span hlmBadge variant="outline-muted"
                  ><ng-icon
                    name="lucideBellOff"
                    data-icon="inline-start"
                    aria-hidden="true"
                  />Off</span
                >
              }
            }
          </div>
          <div class="flex flex-col items-start gap-4 px-4 py-4 md:px-5">
            @if (alert(); as alert) {
              @if (alert.kind === 'offline') {
                <app-admin-offline-alert
                  #offlineAlert
                  class="w-full"
                  [description]="refusedDescription(alert.change)"
                />
              } @else {
                <app-admin-alert
                  #failedAlert
                  class="w-full"
                  kind="error"
                  [title]="'Notifications could not be turned ' + alert.change + '.'"
                  description="Check your connection and try again."
                />
              }
            }
            @switch (state()) {
              @case ('checking') {
                <div aria-hidden="true" class="w-full space-y-3">
                  <div hlmSkeleton class="h-4 w-full rounded-md"></div>
                  <div hlmSkeleton class="h-4 w-3/4 rounded-md"></div>
                  <div hlmSkeleton class="h-9 w-52 rounded-lg"></div>
                </div>
                <p role="status" class="sr-only">Checking notifications on this device.</p>
              }
              @case ('not-available') {
                @if (siteHasNoPushKey()) {
                  <p class="text-sm">Notifications aren't set up on this site yet.</p>
                } @else {
                  <p class="text-sm">This browser can't show notifications from Omni League.</p>
                  <p class="text-sm text-muted-foreground">
                    Try a current version of Chrome, Edge, Firefox, or Safari. On an iPhone or iPad,
                    you need iOS 16.4 or later.
                  </p>
                }
              }
              @case ('install-first') {
                <p class="text-sm">
                  On iPhone and iPad, notifications work only in the Omni League app on your Home
                  Screen.
                </p>
                <ol role="list" class="space-y-3 text-sm">
                  <li class="flex gap-3">
                    <span aria-hidden="true" [class]="stepNumber">1</span
                    ><span class="pt-0.5"
                      >In Safari, tap Share
                      <ng-icon
                        name="lucideShare"
                        class="translate-y-0.5 text-base"
                        aria-hidden="true"
                      />
                      in the toolbar.</span
                    >
                  </li>
                  <li class="flex gap-3">
                    <span aria-hidden="true" [class]="stepNumber">2</span
                    ><span class="pt-0.5"
                      >Tap Add to Home Screen
                      <ng-icon
                        name="lucideSquarePlus"
                        class="translate-y-0.5 text-base"
                        aria-hidden="true"
                      />, then Add.</span
                    >
                  </li>
                  <li class="flex gap-3">
                    <span aria-hidden="true" [class]="stepNumber">3</span
                    ><span class="pt-0.5"
                      >Open Omni League from your Home Screen, sign in, and come back to this
                      page.</span
                    >
                  </li>
                </ol>
                <p class="text-sm text-muted-foreground">
                  The Home Screen app keeps its own sign-in, separate from Safari, so you sign in
                  once more there. Needs iOS 16.4 or later.
                </p>
              }
              @case ('blocked') {
                <p class="text-sm">
                  Notifications for Omni League are blocked in this browser's settings, so they
                  can't be turned on from here.
                </p>
                <div>
                  <p class="text-sm font-medium">To allow them</p>
                  <ol role="list" class="mt-2 list-decimal space-y-1 ps-5 text-sm">
                    <li>
                      Open your browser's settings for this site. In most browsers, select the icon
                      at the start of the address bar.
                    </li>
                    <li>Set Notifications to Allow.</li>
                    <li>Come back to this page. It updates on its own.</li>
                  </ol>
                </div>
                <p class="text-sm text-muted-foreground">
                  On an iPhone or iPad: open Settings, then Notifications, then Omni League.
                </p>
              }
              @case ('on') {
                <p class="text-sm">
                  This device gets game reminders, schedule changes, and score updates.
                </p>
                <button
                  #deviceButton
                  type="button"
                  data-slot="button"
                  [class]="turnOffClasses()"
                  [attr.aria-disabled]="busy() !== 'idle' || !turnOffReady() ? 'true' : null"
                  [attr.aria-describedby]="turnOffReady() ? null : 'device-help'"
                  (click)="turnOff()"
                >
                  @if (busy() === 'turning-off') {
                    <hlm-spinner data-icon="inline-start" />Turning off…
                  } @else {
                    <ng-icon name="lucideBellOff" data-icon="inline-start" aria-hidden="true" />Turn
                    off
                  }
                </button>
                @if (busy() === 'turning-off') {
                  <p role="status" class="sr-only">Turning off notifications.</p>
                } @else if (!turnOffReady()) {
                  <p id="device-help" class="text-sm text-muted-foreground">
                    {{ waitingHelp() }}
                  </p>
                }
                <app-test-notification class="w-full" />
              }
              @default {
                <p class="text-sm">
                  Get a notification on this device when a game is coming up, the schedule changes,
                  or a score is confirmed.
                </p>
                <button
                  #deviceButton
                  type="button"
                  data-slot="button"
                  [class]="turnOnClasses()"
                  [disabled]="!controlled() && !needsReload()"
                  [attr.aria-disabled]="turnOnAriaDisabled()"
                  [attr.aria-describedby]="controlled() && turnOnReady() ? null : 'device-help'"
                  (click)="turnOn()"
                >
                  @if (busy() === 'turning-on') {
                    <hlm-spinner data-icon="inline-start" />Turning on…
                  } @else {
                    <ng-icon name="lucideBell" data-icon="inline-start" aria-hidden="true" />Turn on
                    notifications
                  }
                </button>
                @if (needsReload()) {
                  <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <p id="device-help" class="text-sm text-muted-foreground">
                      {{
                        online()
                          ? 'Reload this page to turn notifications on.'
                          : 'Connect to the internet to change this.'
                      }}
                    </p>
                    <button
                      type="button"
                      data-slot="button"
                      [class]="offlineAware(outlineButton)"
                      [attr.aria-disabled]="online() ? null : 'true'"
                      [attr.aria-describedby]="online() ? null : 'device-help'"
                      (click)="reload()"
                    >
                      Reload page
                    </button>
                  </div>
                } @else if (!controlled()) {
                  <p
                    id="device-help"
                    role="status"
                    class="flex items-center gap-1.5 text-sm text-muted-foreground"
                  >
                    <hlm-spinner />Getting this device ready. This takes a few seconds the first
                    time.
                  </p>
                } @else if (busy() === 'turning-on') {
                  <p role="status" class="text-sm text-muted-foreground">
                    Choose Allow in your browser's prompt.
                  </p>
                } @else if (!turnOnReady()) {
                  <p id="device-help" class="text-sm text-muted-foreground">
                    {{ waitingHelp() }}
                  </p>
                } @else if (!alert()) {
                  <p class="text-sm text-muted-foreground">Your browser will ask for permission.</p>
                }
              }
            }
          </div>
          <p role="status" class="sr-only">{{ changedText(changed()) }}</p>
        </section>
        <p class="mt-4 max-w-xl text-sm text-muted-foreground">
          This setting is for this device only. Turn notifications on in each browser or installed
          app where you want them. Signing out turns them off here until you sign in again.
        </p>
      </div>
    </app-shell>
  `,
})
export class NotificationsPage {
  private readonly auth = inject(AuthService);
  private readonly swPush = inject(SwPush);
  private readonly device = inject(PUSH_DEVICE);
  private readonly users = inject(PushUsers);
  private readonly injector = inject(Injector);
  private readonly reloadPage = inject(RELOAD_PAGE);

  private readonly config = injectQuery(api.push.getConfig, () => ({}));
  // SwPush emits nothing until a worker controls the page, so an uncontrolled page reads its subscription from the registration.
  private readonly swSubscription = toSignal(
    this.swPush.isEnabled ? this.swPush.subscription : EMPTY,
  );
  // Decided once: a controllerchange must not idle the resource and bring the skeleton back.
  private readonly readsRegistration =
    this.swPush.isEnabled && this.device.hasPushApis && !this.device.controlled();
  private readonly registrationRead = resource({
    params: () => (this.readsRegistration ? {} : undefined),
    loader: async (): Promise<RegistrationRead> => {
      const [subscription, activated] = await Promise.all([
        this.device.subscription(),
        this.device.workerActivated(),
      ]);
      return { subscription, activated };
    },
  });
  // SwPush is the only source that sees requestSubscription and SwPush.unsubscribe(), so it wins once it has emitted.
  private readonly subscription = computed(() => {
    const swSubscription = this.swSubscription();
    if (swSubscription !== undefined) return swSubscription;
    return this.registrationRead.value()?.subscription;
  });
  private readonly endpoint = computed(() => this.subscription()?.endpoint ?? null);
  private readonly status = injectQuery(api.push.getMyDeviceStatus, () => {
    const endpoint = this.endpoint();
    return endpoint && this.auth.convexAuthenticated() ? { endpoint } : skipToken;
  });
  private readonly userId = injectQuery(api.push.getMyUserId, () =>
    this.auth.convexAuthenticated() ? {} : skipToken,
  );
  private readonly save = injectMutation(api.push.subscribe);
  private readonly remove = injectMutation(api.push.unsubscribe);

  private readonly offlineAlert = viewChild(AdminOfflineAlert);
  private readonly failedAlert = viewChild(AdminAlert);
  private readonly deviceButton = viewChild<ElementRef<HTMLButtonElement>>('deviceButton');
  /** The pressed button is replaced by the other one, so focus follows to it once the new state renders. */
  private readonly focusButtonIn = signal<'on' | 'off' | null>(null);

  /** The status query answers after the save; until then the endpoint just saved counts as on. */
  private readonly savedEndpoint = signal<string | null>(null);
  private readonly unlistedPushService = signal(false);

  protected readonly online = injectOnline();
  protected readonly controlled = this.device.controlled;
  // Turning on needs SwPush, which waits for a controller, and a worker claims a page only when it first activates.
  protected readonly needsReload = computed(
    () => !this.controlled() && this.registrationRead.value()?.activated === true,
  );
  private readonly userIdAnswered = computed(
    () => this.userId.value() !== undefined || this.userId.error() !== undefined,
  );
  /** True from an offline open until the answers it waited for arrive, so the card does not fall back to the skeleton in between. */
  private readonly openedOffline = linkedSignal<'unanswered' | 'answered' | 'waiting', boolean>({
    source: () => {
      if (!this.online() && this.config.value() === undefined) return 'unanswered';
      const statusAsked = this.endpoint() !== null;
      const statusAnswered = this.status.value() !== undefined || this.status.error() !== undefined;
      return this.config.value() !== undefined &&
        this.userIdAnswered() &&
        (!statusAsked || statusAnswered)
        ? 'answered'
        : 'waiting';
    },
    computation: (phase, previous) =>
      phase === 'waiting' ? (previous?.value ?? false) : phase === 'unanswered',
  });
  protected readonly busy = signal<Busy>('idle');
  protected readonly alert = signal<Alert>(null);
  protected readonly changed = signal<Change | null>(null);

  constructor() {
    afterRenderEffect(() => {
      const wanted = this.focusButtonIn();
      const button = this.deviceButton();
      if (!wanted || wanted !== this.state() || !button) return;
      button.nativeElement.focus();
      untracked(() => this.focusButtonIn.set(null));
    });
  }

  protected readonly siteHasNoPushKey = computed(
    () => this.config.value()?.vapidPublicKey === null,
  );

  protected readonly state = computed<DeviceState>(() => {
    // Read first, so a linkedSignal that is only read after the connection returns has already seen the offline spell.
    const openedOffline = this.openedOffline();
    const config = this.config.value();
    if (config === undefined) {
      if (this.config.error()) return 'not-available';
      // No answer comes offline, and none has yet when the connection returns: show what this browser holds until the answers correct it.
      if (this.online() && !openedOffline) return 'checking';
    } else if (this.siteHasNoPushKey()) {
      return 'not-available';
    }
    if (this.device.needsHomeScreenInstall) return 'install-first';
    if (!this.device.hasPushApis || !this.swPush.isEnabled || this.unlistedPushService()) {
      return 'not-available';
    }
    if (this.device.permission() === 'denied') return 'blocked';
    if (!this.userIdAnswered() && this.online() && !openedOffline) return 'checking';
    if (!this.controlled()) {
      const read = this.registrationRead.value();
      if (read === undefined) return 'checking';
      if (!read.activated) return 'off';
    }
    const subscription = this.subscription();
    if (subscription === undefined) return 'checking';
    if (subscription === null) return 'off';
    if (this.savedEndpoint() === subscription.endpoint || this.status.value() === true) return 'on';
    if (this.status.value() === undefined && this.status.error() === undefined) {
      return this.online() && !openedOffline ? 'checking' : 'on';
    }
    return 'off';
  });

  protected readonly waitingHelp = computed(() => {
    if (!this.online()) return 'Connect to the internet to change this.';
    return this.userId.error()
      ? 'Reload this page to change this.'
      : 'Reconnecting. This takes a few seconds.';
  });
  /** The server's key answers some time after the connection returns, and turning on needs it. */
  protected readonly turnOnReady = computed(
    () => this.online() && this.config.value() !== undefined && this.userId.value() !== undefined,
  );
  /** On a kept session the status waits for the sign-in, so Turn off waits for its answer, or for a save this page made. */
  protected readonly turnOffReady = computed(() => {
    if (!this.online() || this.userId.value() === undefined) return false;
    const saved = this.savedEndpoint();
    return this.status.value() === true || (saved !== null && saved === this.endpoint());
  });
  protected readonly turnOffClasses = computed(() =>
    this.turnOffReady() ? this.outlineButton : `${this.outlineButton} opacity-50`,
  );
  protected readonly turnOnClasses = computed(() => {
    if (this.needsReload()) return `${this.primaryButton} opacity-50`;
    return (
      (this.turnOnReady() ? this.primaryButton : `${this.primaryButton} opacity-50`) +
      (this.controlled() ? '' : ' disabled:opacity-50')
    );
  });
  protected readonly turnOnAriaDisabled = computed(() =>
    this.busy() !== 'idle' || !this.turnOnReady() || this.needsReload() ? 'true' : null,
  );

  protected readonly backLink = BACK_LINK;
  protected readonly stepNumber = STEP_NUMBER;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;

  protected refusedDescription(change: Change): string {
    return `Notifications are still ${change === 'on' ? 'off' : 'on'}. Try again when you're connected.`;
  }

  protected changedText(change: Change | null): string {
    return change ? `Notifications are ${change} for this device.` : '';
  }

  protected offlineAware(classes: string): string {
    return this.online() ? classes : `${classes} opacity-50`;
  }

  protected reload(): void {
    if (this.online()) this.reloadPage();
  }

  protected turnOn(): void {
    if (this.busy() !== 'idle' || this.state() !== 'off' || !this.controlled()) return;
    if (!this.online()) {
      this.showAlert({ kind: 'offline', change: 'on' });
      return;
    }
    const key = this.config.value()?.vapidPublicKey;
    const userId = this.userId.value();
    if (!key || !userId) return;
    // Before any await: Safari shows the prompt only from the user's own action.
    const permission = this.device.requestPermission();
    this.busy.set('turning-on');
    this.alert.set(null);
    this.changed.set(null);
    void this.finishTurningOn(permission, key, userId);
  }

  protected turnOff(): void {
    const endpoint = this.endpoint();
    if (this.busy() !== 'idle' || this.state() !== 'on' || !endpoint) return;
    if (!this.online()) {
      this.showAlert({ kind: 'offline', change: 'off' });
      return;
    }
    const userId = this.userId.value();
    if (!this.turnOffReady() || !userId) return;
    this.busy.set('turning-off');
    this.alert.set(null);
    this.changed.set(null);
    void this.finishTurningOff(endpoint, userId);
  }

  private async finishTurningOn(
    permission: Promise<NotificationPermission>,
    serverPublicKey: string,
    userId: Id<'users'>,
  ): Promise<void> {
    try {
      if ((await permission) !== 'granted') return;
      let subscription: PushSubscription;
      try {
        subscription = await this.swPush.requestSubscription({ serverPublicKey });
      } catch {
        this.showAlert({ kind: 'failed', change: 'on' });
        return;
      }
      if (!isAllowedPushEndpoint(subscription.endpoint)) {
        await this.forgetBrowserSubscription();
        this.unlistedPushService.set(true);
        return;
      }
      if (!(await this.auth.tokenSessionIsStored())) {
        await this.forgetBrowserSubscription();
        this.showAlert({ kind: 'failed', change: 'on' });
        return;
      }
      const { keys } = subscription.toJSON();
      try {
        await this.save.run({
          endpoint: subscription.endpoint,
          expirationTime: subscription.expirationTime,
          keys: { p256dh: keys?.['p256dh'] ?? '', auth: keys?.['auth'] ?? '' },
          onlyFor: userId,
        });
        this.users.record(userId, true);
        this.savedEndpoint.set(subscription.endpoint);
        this.announceChange('on');
      } catch (error) {
        // No row was saved, so a browser subscription left behind would show On after a reload.
        await this.forgetBrowserSubscription();
        this.showAlert({
          kind: error instanceof ConvexOfflineError ? 'offline' : 'failed',
          change: 'on',
        });
      }
    } finally {
      this.busy.set('idle');
    }
  }

  private async finishTurningOff(endpoint: string, userId: Id<'users'>): Promise<void> {
    // Before the call: a reply that never arrives must not bring them back at the next sign-in.
    this.users.record(userId, false);
    try {
      await this.remove.run({ endpoint });
    } catch (error) {
      this.users.record(userId, true);
      this.busy.set('idle');
      this.showAlert({
        kind: error instanceof ConvexOfflineError ? 'offline' : 'failed',
        change: 'off',
      });
      return;
    }
    this.savedEndpoint.set(null);
    this.announceChange('off');
    // The row is gone, so nothing is sent here even if the browser keeps its subscription.
    await this.forgetBrowserSubscription();
    this.busy.set('idle');
  }

  private async forgetBrowserSubscription(): Promise<void> {
    try {
      if (this.controlled()) {
        await this.swPush.unsubscribe();
      } else {
        await this.registrationRead.value()?.subscription?.unsubscribe();
      }
    } catch {
      // Nothing to undo: the page shows what the server holds.
    }
    if (!this.controlled()) this.forgetRegistrationSubscription();
  }

  private forgetRegistrationSubscription(): void {
    this.registrationRead.update((read) => read && { ...read, subscription: null });
  }

  private announceChange(change: Change): void {
    this.changed.set(change);
    this.focusButtonIn.set(change);
  }

  private showAlert(alert: NonNullable<Alert>): void {
    this.alert.set(alert);
    afterNextRender(
      () => (alert.kind === 'offline' ? this.offlineAlert() : this.failedAlert())?.focus(),
      { injector: this.injector },
    );
  }
}
