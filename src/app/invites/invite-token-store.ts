import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';

export const INVITE_TOKEN_KEY = 'omni.invite-token';
export const TEAM_INVITE_TOKEN_KEY = 'omni.team-invite-token';

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{1,128}$/;

export abstract class SessionTokenStore {
  protected abstract readonly key: string;
  protected accepts(raw: string): boolean {
    return TOKEN_SHAPE.test(raw);
  }
  private readonly inBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly saves = signal(0);

  readonly captured = this.saves.asReadonly();

  save(raw: string): boolean {
    this.saves.update((count) => count + 1);
    this.clear();
    if (!this.inBrowser || !this.accepts(raw)) return false;
    try {
      sessionStorage.setItem(this.key, raw);
      return true;
    } catch {
      return false;
    }
  }

  read(): string | null {
    if (!this.inBrowser) return null;
    try {
      const stored = sessionStorage.getItem(this.key);
      return stored !== null && this.accepts(stored) ? stored : null;
    } catch {
      return null;
    }
  }

  clear(): void {
    if (!this.inBrowser) return;
    try {
      sessionStorage.removeItem(this.key);
    } catch {}
  }
}

@Injectable({ providedIn: 'root' })
export class InviteTokenStore extends SessionTokenStore {
  protected readonly key = INVITE_TOKEN_KEY;
}

@Injectable({ providedIn: 'root' })
export class TeamInviteTokenStore extends SessionTokenStore {
  protected readonly key = TEAM_INVITE_TOKEN_KEY;
}
