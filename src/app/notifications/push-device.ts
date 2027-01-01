import { DestroyRef, Injectable, InjectionToken, inject, signal, type Signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';

export type DevicePermission = NotificationPermission | 'unsupported';

export interface PushDevice {
  readonly hasPushApis: boolean;
  readonly needsHomeScreenInstall: boolean;
  readonly permission: Signal<DevicePermission>;
  readonly controlled: Signal<boolean>;
  subscription(): Promise<PushSubscription | null>;
  workerActivated(): Promise<boolean>;
  requestPermission(): Promise<NotificationPermission>;
}

export const PUSH_DEVICE = new InjectionToken<PushDevice>('PUSH_DEVICE', {
  factory: () => inject(BrowserPushDevice),
});

function isIosOrIpadOs(navigator: Navigator): boolean {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
  );
}

function isStandalone(window: Window): boolean {
  const legacy = (window.navigator as Navigator & { standalone?: boolean }).standalone;
  return legacy === true || window.matchMedia('(display-mode: standalone)').matches;
}

@Injectable({ providedIn: 'root' })
export class BrowserPushDevice implements PushDevice {
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly notification =
    this.window && 'Notification' in this.window ? this.window.Notification : null;
  private readonly container =
    this.window && 'serviceWorker' in this.window.navigator
      ? this.window.navigator.serviceWorker
      : null;

  readonly hasPushApis =
    this.notification !== null && this.container !== null && 'PushManager' in (this.window ?? {});
  readonly needsHomeScreenInstall =
    this.window !== null && isIosOrIpadOs(this.window.navigator) && !isStandalone(this.window);

  private readonly permissionState = signal<DevicePermission>(this.readPermission());
  private readonly controlledState = signal(this.container?.controller != null);
  readonly permission = this.permissionState.asReadonly();
  readonly controlled = this.controlledState.asReadonly();

  constructor() {
    const document = this.window?.document;
    const container = this.container;
    const onVisible = () => {
      if (document?.visibilityState === 'visible') this.permissionState.set(this.readPermission());
    };
    const onControllerChange = () => this.controlledState.set(container?.controller != null);
    document?.addEventListener('visibilitychange', onVisible);
    container?.addEventListener('controllerchange', onControllerChange);
    inject(DestroyRef).onDestroy(() => {
      document?.removeEventListener('visibilitychange', onVisible);
      container?.removeEventListener('controllerchange', onControllerChange);
    });
  }

  requestPermission(): Promise<NotificationPermission> {
    if (!this.notification) return Promise.resolve('denied');
    return this.notification.requestPermission().then((permission) => {
      this.permissionState.set(permission);
      return permission;
    });
  }

  async subscription(): Promise<PushSubscription | null> {
    try {
      const registration = await this.container?.getRegistration();
      return (await registration?.pushManager.getSubscription()) ?? null;
    } catch {
      return null;
    }
  }

  async workerActivated(): Promise<boolean> {
    try {
      const registration = await this.container?.getRegistration();
      return registration?.active?.state === 'activated';
    } catch {
      return false;
    }
  }

  private readPermission(): DevicePermission {
    return this.notification ? this.notification.permission : 'unsupported';
  }
}
