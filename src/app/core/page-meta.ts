import { DOCUMENT } from '@angular/common';
import { DestroyRef, REQUEST, effect, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';

export interface PageMeta {
  readonly title: string;
  readonly ogTitle: string;
  readonly ogDescription: string;
  readonly ogType: 'website';
  readonly path: string;
  readonly noindex?: boolean;
}

const OG_PROPERTIES = ['og:title', 'og:description', 'og:type', 'og:url'] as const;

export function bindPageMeta(meta: () => PageMeta | null): void {
  const title = inject(Title);
  const tags = inject(Meta);
  const document = inject(DOCUMENT);
  const request = inject(REQUEST, { optional: true });
  const origin = request ? new URL(request.url).origin : document.location.origin;

  const clear = (): void => {
    for (const property of OG_PROPERTIES) tags.removeTag(`property="${property}"`);
    tags.removeTag('name="description"');
    tags.removeTag('name="robots"');
    document.head.querySelector('link[rel="canonical"]')?.remove();
  };

  effect(() => {
    const current = meta();
    if (!current) {
      clear();
      return;
    }
    const url = `${origin}${current.path}`;
    title.setTitle(current.title);
    const content: Record<(typeof OG_PROPERTIES)[number], string> = {
      'og:title': current.ogTitle,
      'og:description': current.ogDescription,
      'og:type': current.ogType,
      'og:url': url,
    };
    for (const property of OG_PROPERTIES) {
      tags.updateTag({ property, content: content[property] });
    }
    tags.updateTag({ name: 'description', content: current.ogDescription });
    if (current.noindex) tags.updateTag({ name: 'robots', content: 'noindex' });
    else tags.removeTag('name="robots"');
    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.setAttribute('rel', 'canonical');
      document.head.appendChild(link);
    }
    link.setAttribute('href', url);
  });

  inject(DestroyRef).onDestroy(clear);
}
