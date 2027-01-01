import { DOCUMENT } from '@angular/common';
import { Injectable, InjectionToken, inject } from '@angular/core';
import { NavigationError, Router, UrlTree } from '@angular/router';

export const LOAD_PAGE = new InjectionToken<(url: string) => void>('LOAD_PAGE', {
  factory: () => {
    const document = inject(DOCUMENT);
    return (url) => {
      document.location.assign(url);
    };
  },
});

function decodeFragment(fragment: string): string {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}

export function isPlainClick(event: MouseEvent): boolean {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

@Injectable({ providedIn: 'root' })
export class FollowLink {
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly loadPage = inject(LOAD_PAGE);

  clicked(event: MouseEvent): void {
    if (!isPlainClick(event)) return;
    const link = event.currentTarget as HTMLAnchorElement | null;
    if (!link?.href) return;
    const url = new URL(link.href);
    if (!this.isCurrentPath(url)) return;
    event.preventDefault();
    this.follow(url.href);
  }

  follow(href: string): void {
    const url = new URL(href);
    if (url.origin !== this.document.location.origin) {
      this.loadPage(url.href);
      return;
    }
    const fragment = decodeFragment(url.hash.slice(1));
    let failed = false;
    const failures = this.router.events.subscribe((event) => {
      if (event instanceof NavigationError) failed = true;
    });
    void this.router
      .navigateByUrl(this.target(url))
      .catch(() => (failed = true))
      .then(() => {
        failures.unsubscribe();
        if (failed) this.loadPage(url.href);
        else if (fragment) this.document.getElementById(fragment)?.scrollIntoView();
      });
  }

  private isCurrentPath(url: URL): boolean {
    return (
      url.origin === this.document.location.origin &&
      this.pathOf(this.router.parseUrl(this.router.url)) ===
        this.pathOf(this.router.parseUrl(url.pathname + url.search))
    );
  }

  private target(url: URL): string {
    const here = this.router.parseUrl(this.router.url);
    const there = this.router.parseUrl(url.pathname + url.search + url.hash);
    if (this.pathOf(here) !== this.pathOf(there)) return url.pathname + url.search + url.hash;
    here.fragment = there.fragment;
    return this.router.serializeUrl(here);
  }

  private pathOf(tree: UrlTree): string {
    return this.router.serializeUrl(new UrlTree(tree.root, {}, null));
  }
}
