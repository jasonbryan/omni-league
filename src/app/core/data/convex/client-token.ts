import { InjectionToken } from '@angular/core';
import type { ConvexClient } from 'convex/browser';

export interface ConvexClientLike {
  onUpdate: ConvexClient['onUpdate'];
  mutation: ConvexClient['mutation'];
  action: ConvexClient['action'];
  setAuth: ConvexClient['setAuth'];
  clearAuth(): void;
  close(): Promise<void>;
  connectionState: ConvexClient['connectionState'];
  subscribeToConnectionState: ConvexClient['subscribeToConnectionState'];
}

export const CONVEX_CLIENT = new InjectionToken<ConvexClientLike | null>('CONVEX_CLIENT');
