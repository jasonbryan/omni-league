import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import type { Id } from '../../../convex/_generated/dataModel';

const PUSH_USERS_KEY = 'omni-league.push-users';
const MAX_PUSH_USERS = 10;

type UserId = Id<'users'>;
type Entry = readonly [user: string, on: boolean];

function isEntry(value: unknown): value is Entry {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'string' &&
    typeof value[1] === 'boolean'
  );
}

/**
 * Who last turned notifications on or off in this browser. It outlives sign-out, so that the same user gets them back at the next sign-in,
 * and it is read from storage each time, because another tab may have changed it.
 */
@Injectable({ providedIn: 'root' })
export class PushUsers {
  private readonly window = inject(DOCUMENT).defaultView;

  anyOn(): boolean {
    return this.read().some(([, on]) => on);
  }

  isOn(userId: UserId): boolean {
    return this.read().some(([user, on]) => user === userId && on);
  }

  record(userId: UserId, on: boolean): void {
    const others = this.read().filter(([user]) => user !== userId);
    this.write([...others, [userId, on]]);
  }

  /** For a device found on: a user who has since pressed Turn off in another tab keeps that choice. */
  recordOnIfUnknown(userId: UserId): void {
    if (!this.read().some(([user]) => user === userId)) this.record(userId, true);
  }

  private read(): Entry[] {
    try {
      const stored: unknown = JSON.parse(this.window?.localStorage.getItem(PUSH_USERS_KEY) ?? '[]');
      return Array.isArray(stored) ? stored.filter(isEntry) : [];
    } catch {
      return [];
    }
  }

  private write(entries: readonly Entry[]): void {
    try {
      this.window?.localStorage.setItem(
        PUSH_USERS_KEY,
        JSON.stringify(entries.slice(-MAX_PUSH_USERS)),
      );
    } catch {
      // Blocked or full storage: the user turns notifications on again after the next sign-in.
    }
  }
}
