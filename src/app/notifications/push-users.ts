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
    } catch {}
  }
}
