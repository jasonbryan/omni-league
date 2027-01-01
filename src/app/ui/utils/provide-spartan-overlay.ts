import { Overlay, OVERLAY_DEFAULT_CONFIG } from '@angular/cdk/overlay';
import type { Provider, Type } from '@angular/core';

export function provideSpartanOverlay(...openers: Type<unknown>[]): Provider[] {
  return [
    { provide: OVERLAY_DEFAULT_CONFIG, useValue: { usePopover: false } },
    Overlay,
    ...openers,
  ];
}
