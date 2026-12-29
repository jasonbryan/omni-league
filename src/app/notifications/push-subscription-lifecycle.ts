import { DestroyRef, Injectable, inject } from '@angular/core';
import { SwPush } from '@angular/service-worker';
import type { FunctionArgs, FunctionReference, FunctionReturnType } from 'convex/server';
import {
  isAllowedPushEndpoint,
  unpaddedBase64UrlBytesOrNull,
} from '../../../convex/lib/pushSubscription';
import { AuthService } from '../core/auth/auth.service';
import { CONVEX_CLIENT, api, injectMutation, type ConvexClientLike } from '../core/data/convex';
import type { Id } from '../../../convex/_generated/dataModel';
import { PUSH_DEVICE } from './push-device';
import { PushUsers } from './push-users';

/** Offline, the running check's query pauses rather than fails, so sign-out waits for it only this long. */
export const SIGN_OUT_CHECK_WAIT_MS = 3_000;

function settledWithin(task: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    void task.finally(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function queryOnce<Q extends FunctionReference<'query'>>(
  client: ConvexClientLike,
  query: Q,
  args: FunctionArgs<Q>,
): Promise<FunctionReturnType<Q>> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const handle: { stop?: () => void } = {};
    const settle = (finish: () => void) => {
      if (settled) return;
      settled = true;
      handle.stop?.();
      finish();
    };
    handle.stop = client.onUpdate(
      query,
      args,
      (value) => settle(() => resolve(value)),
      (error) => settle(() => reject(error)),
    );
    if (settled) handle.stop();
  });
}

function sameBytes(a: ArrayBuffer, b: Uint8Array): boolean {
  const bytes = new Uint8Array(a);
  return bytes.length === b.length && bytes.every((byte, i) => byte === b[i]);
}

function needsNewSubscription(
  subscription: PushSubscription,
  vapidPublicKey: string | null,
): boolean {
  const { expirationTime } = subscription;
  if (expirationTime != null && expirationTime <= Date.now()) return true;
  const current = vapidPublicKey === null ? null : unpaddedBase64UrlBytesOrNull(vapidPublicKey);
  const subscribedWith = subscription.options?.applicationServerKey;
  return !!current && !!subscribedWith && !sameBytes(subscribedWith, current);
}

function subscriptionArgs(subscription: PushSubscription) {
  const { keys } = subscription.toJSON();
  return {
    endpoint: subscription.endpoint,
    expirationTime: subscription.expirationTime,
    keys: { p256dh: keys?.['p256dh'] ?? '', auth: keys?.['auth'] ?? '' },
  };
}

/**
 * Keeps this browser's push subscription with the signed-in user only, so a shared device never shows another user's notifications.
 */
@Injectable({ providedIn: 'root' })
export class PushSubscriptionLifecycle {
  private readonly swPush = inject(SwPush, { optional: true });
  private readonly client = inject(CONVEX_CLIENT, { optional: true }) ?? null;
  private readonly auth = inject(AuthService);
  private readonly device = inject(PUSH_DEVICE);
  private readonly users = inject(PushUsers);
  private readonly save = injectMutation(api.push.subscribe);
  private readonly remove = injectMutation(api.push.unsubscribe);
  private queue: Promise<void> = Promise.resolve();
  /** Raised by sign-out; a task queued before it subscribes and saves nothing more. */
  private generation = 0;
  /** From the start of sign-out until the session has ended, a queued task does nothing. */
  private signingOut = false;

  constructor() {
    const changes = this.enabledSwPush()?.pushSubscriptionChanges.subscribe(
      ({ oldSubscription }) => {
        const endpoint = oldSubscription?.endpoint;
        if (endpoint) {
          void this.enqueue((run) => this.checkEndpoint(run, endpoint, { replace: true }));
        }
      },
    );
    inject(DestroyRef).onDestroy(() => changes?.unsubscribe());
  }

  /** On start and after each sign-in, once the Convex client is authenticated. */
  check(): Promise<void> {
    return this.enqueue(async (run) => {
      const subscription = await this.browserSubscription();
      if (subscription) await this.checkEndpoint(run, subscription.endpoint, { replace: false });
      else await this.restore(run);
    });
  }

  /** Removes this device's row and browser subscription, then ends the session; never rejects, so sign-out always completes. */
  async signOut(endSession: () => Promise<void>): Promise<void> {
    this.signingOut = true;
    this.generation += 1;
    try {
      await this.forget();
      await endSession();
      // Another tab can have turned them back on until the stored session was gone.
      if (await this.browserSubscription()) await this.unsubscribeBrowser();
    } finally {
      this.signingOut = false;
    }
  }

  private async forget(): Promise<void> {
    await settledWithin(this.queue, SIGN_OUT_CHECK_WAIT_MS);
    const subscription = await this.browserSubscription();
    if (!subscription) return;
    await this.removeRow(subscription.endpoint);
    await this.unsubscribeBrowser();
  }

  private enqueue(task: (run: number) => Promise<void>): Promise<void> {
    const run = this.signingOut ? -1 : this.generation;
    this.queue = this.queue.then(() => task(run)).catch(() => undefined);
    return this.queue;
  }

  private signingOutSince(run: number): boolean {
    return run !== this.generation;
  }

  private enabledSwPush(): SwPush | null {
    return this.swPush?.isEnabled ? this.swPush : null;
  }

  private browserSubscription(): Promise<PushSubscription | null> {
    return this.device.subscription().catch(() => null);
  }

  private async checkEndpoint(
    run: number,
    endpoint: string,
    { replace }: { replace: boolean },
  ): Promise<void> {
    const client = this.client;
    if (!client || !this.auth.convexAuthenticated() || this.signingOutSince(run)) return;
    let owned: boolean;
    try {
      owned = await queryOnce(client, api.push.getMyDeviceStatus, { endpoint });
    } catch {
      // Unauthenticated during the token fetch, or offline: a guess here could unsubscribe the owner's own device.
      return;
    }
    // A late answer after sign-out may be about the next user, whose subscription this would remove.
    if (this.signingOutSince(run)) return;
    if (!owned) {
      // Another user's row, or none: the next user gets nothing without having turned notifications on here.
      await this.unsubscribeBrowser(run);
      await this.restore(run);
      return;
    }
    const vapidPublicKey = await queryOnce(client, api.push.getConfig, {}).then(
      (config) => config.vapidPublicKey,
      () => null,
    );
    if (replace) {
      await this.replace(run, endpoint, vapidPublicKey);
      return;
    }
    const current = await this.browserSubscription();
    // Only the endpoint the status query confirmed: subscribe takes over another user's row.
    if (current?.endpoint !== endpoint || this.signingOutSince(run)) return;
    if (needsNewSubscription(current, vapidPublicKey)) {
      await this.replace(run, endpoint, vapidPublicKey);
      return;
    }
    await this.saveOwned(current, endpoint);
  }

  private async saveOwned(subscription: PushSubscription, whileOwning: string): Promise<void> {
    await this.save.run({ ...subscriptionArgs(subscription), whileOwning }).then(
      (userId) => this.users.recordOnIfUnknown(userId),
      () => undefined,
    );
  }

  /** Turns notifications back on for a user who had them on in this browser when they last signed out. */
  private async restore(run: number): Promise<void> {
    const client = this.client;
    const swPush = this.enabledSwPush();
    if (!client || !swPush || !this.device.controlled() || !this.users.anyOn()) return;
    if (this.device.permission() !== 'granted') return;
    if (!this.auth.convexAuthenticated() || this.signingOutSince(run)) return;
    let userId: Id<'users'>;
    let serverPublicKey: string | null;
    try {
      [userId, { vapidPublicKey: serverPublicKey }] = await Promise.all([
        queryOnce(client, api.push.getMyUserId, {}),
        queryOnce(client, api.push.getConfig, {}),
      ]);
    } catch {
      return;
    }
    if (!serverPublicKey || !(await this.mayRestore(run, userId))) return;
    let next: PushSubscription;
    try {
      // No user gesture here, so Safari may refuse it; the page then shows off.
      next = await swPush.requestSubscription({ serverPublicKey });
    } catch {
      return;
    }
    if (!isAllowedPushEndpoint(next.endpoint) || !(await this.mayRestore(run, userId))) {
      await this.unsubscribeBrowser();
      return;
    }
    try {
      await this.save.run({ ...subscriptionArgs(next), onlyFor: userId });
    } catch {
      await this.unsubscribeBrowser();
      return;
    }
    if (this.users.isOn(userId)) return;
    await this.removeRow(next.endpoint);
    await this.unsubscribeBrowser();
  }

  private async mayRestore(run: number, userId: Id<'users'>): Promise<boolean> {
    const sameSession = await this.auth.tokenSessionIsStored();
    return (
      sameSession &&
      this.auth.convexAuthenticated() &&
      !this.signingOutSince(run) &&
      this.users.isOn(userId)
    );
  }

  private async replace(
    run: number,
    oldEndpoint: string,
    vapidPublicKey: string | null,
  ): Promise<void> {
    const swPush = this.enabledSwPush();
    // requestSubscription never settles on an uncontrolled page; the next controlled load's check replaces it.
    if (!swPush || !vapidPublicKey || !this.device.controlled() || this.signingOutSince(run))
      return;
    await this.unsubscribeBrowser(run);
    if (this.signingOutSince(run)) {
      await this.removeRow(oldEndpoint);
      return;
    }
    let next: PushSubscription;
    try {
      // No user gesture here, so Safari may refuse it; the page then shows off and the user turns them on again.
      next = await swPush.requestSubscription({ serverPublicKey: vapidPublicKey });
    } catch {
      await this.removeRow(oldEndpoint);
      return;
    }
    const sameSession = await this.auth.tokenSessionIsStored();
    if (!isAllowedPushEndpoint(next.endpoint) || !sameSession || this.signingOutSince(run)) {
      await this.unsubscribeBrowser();
      await this.removeRow(oldEndpoint);
      return;
    }
    await this.saveOwned(next, oldEndpoint);
    if (next.endpoint !== oldEndpoint) await this.removeRow(oldEndpoint);
  }

  private async removeRow(endpoint: string): Promise<void> {
    await this.remove.run({ endpoint }).catch(() => undefined);
  }

  // Only SwPush.unsubscribe() emits null for an open notifications page, and it never settles on an uncontrolled page.
  private async unsubscribeBrowser(run?: number): Promise<void> {
    const swPush = this.enabledSwPush();
    if (swPush && this.device.controlled()) {
      await swPush.unsubscribe().catch(() => undefined);
      return;
    }
    const subscription = await this.browserSubscription();
    if (run !== undefined && this.signingOutSince(run)) return;
    await subscription?.unsubscribe().catch(() => undefined);
  }
}
