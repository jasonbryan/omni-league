import type { Router } from '@angular/router';
import { isReplayedEvent } from '../core/replayed-event';

export function skipLinkHref(router: Router, url: string, withQuery = true): string {
  const tree = router.parseUrl(url);
  tree.fragment = 'main';
  if (!withQuery) tree.queryParams = {};
  return router.serializeUrl(tree).replace(/^[/\\]+/, '/');
}

export function isPlainPrimaryPress(event: MouseEvent): boolean {
  return event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
}

export function keepSkipLinkFocused(event: MouseEvent): void {
  if (isReplayedEvent(event) || !isPlainPrimaryPress(event)) return;
  event.preventDefault();
}
