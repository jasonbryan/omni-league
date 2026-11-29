import { computed, inject, type Signal } from '@angular/core';
import type { QueryRef } from '../../core/data/convex';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';
import { AdminContext } from './admin-context';
import { adminPath } from './admin-path';

export interface AdminTabOffline {
  readonly shown: Signal<boolean>;
  /** Built from the slug, never from the current URL, which can carry parameters the tab does not keep. */
  readonly retryHref: Signal<string>;
  /** The not-saved view brings its own padding, so the tab drops its own while the view shows. */
  readonly hostClass: Signal<string>;
}

const TAB_HOST_CLASS = 'block mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8';

export function injectAdminTabOffline(options: {
  readonly section: string;
  readonly queries: () => readonly Pick<QueryRef<unknown>, 'value' | 'error'>[];
  readonly queryString?: () => string;
}): AdminTabOffline {
  const context = inject(AdminContext);
  const shown = injectOfflineWithoutAnswer(options.queries);
  return {
    shown,
    retryHref: computed(() => {
      const queryString = options.queryString?.() ?? '';
      return `${adminPath(context.slug(), options.section)}${queryString && `?${queryString}`}`;
    }),
    hostClass: computed(() => (shown() ? 'block' : TAB_HOST_CLASS)),
  };
}
