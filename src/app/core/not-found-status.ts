import { APP_BASE_HREF, PlatformLocation } from '@angular/common';
import { REQUEST, RESPONSE_INIT, inject } from '@angular/core';
import { UrlSerializer } from '@angular/router';

export function setNotFoundStatus(): void {
  const responseInit = inject(RESPONSE_INIT, { optional: true });
  if (!responseInit) return;
  if (!willRedirect()) responseInit.status = 404;
}

export function willRedirect(): boolean {
  const request = inject(REQUEST, { optional: true });
  if (!request) return false;
  const serializer = inject(UrlSerializer);
  const location = inject(PlatformLocation);
  const prefix =
    inject(APP_BASE_HREF, { optional: true }) ?? request.headers.get('X-Forwarded-Prefix');
  const requested = new URL(request.url);
  if (requested.pathname.endsWith('/index.html')) {
    requested.pathname = requested.pathname.slice(0, -'index.html'.length - 1);
  }
  return (
    serializedUrl(serializer, requested, prefix) !== serializedUrl(serializer, location, prefix)
  );
}

type UrlParts = Pick<URL, 'pathname' | 'search' | 'hash'>;

function serializedUrl(serializer: UrlSerializer, url: UrlParts, prefix: string | null): string {
  const { pathname, search, hash } = url;
  const path =
    prefix && !withTrailingSlash(pathname).startsWith(withTrailingSlash(prefix))
      ? joinUrlParts(prefix, pathname)
      : withoutTrailingSlash(pathname);
  let tree;
  try {
    tree = serializer.parse(path + search + hash);
  } catch {
    tree = serializer.parse('/');
  }
  return serializer.serialize(tree);
}

function withTrailingSlash(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}

function withoutTrailingSlash(url: string): string {
  return url.length > 1 && url.endsWith('/') ? url.slice(0, -1) : url;
}

function joinUrlParts(...parts: string[]): string {
  const inner = parts.map((part) => part.replace(/^\/+|\/+$/g, '')).filter(Boolean);
  return `/${inner.join('/')}`;
}
