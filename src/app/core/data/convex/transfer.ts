import { ApplicationRef, Injectable, inject } from '@angular/core';
import type { FunctionReference } from 'convex/server';
import { jsonToConvex, type JSONValue } from 'convex/values';
import { ConvexServerQueryError } from './errors';
import { getFunctionName } from './function-name';

export type TransferredQuery =
  { v: JSONValue } | { u: true } | { e: { name: string; message: string } };

export function transferKey(query: FunctionReference<'query'>, argsKey: string): string {
  return `cvx:${getFunctionName(query)}:${argsKey}`;
}

export function decodeTransferred(entry: TransferredQuery): { value?: unknown; error?: Error } {
  if ('e' in entry) return { error: new ConvexServerQueryError(entry.e.message) };
  if ('v' in entry) return { value: jsonToConvex(entry.v) };
  return { value: undefined };
}

@Injectable({ providedIn: 'root' })
export class ConvexHydrationWindow {
  private open = true;
  private readonly appRef = inject(ApplicationRef);

  get isOpen(): boolean {
    return this.open;
  }

  closeWhenStable(): void {
    void this.appRef.whenStable().then(() => {
      this.open = false;
    });
  }
}
