import { PRIMARY_OUTLET, type UrlSegmentGroup } from '@angular/router';
import { QueryTolerantUrlSerializer } from './app/core/url-serializer';

const serializer = new QueryTolerantUrlSerializer();

function hasNamedOutlet(group: UrlSegmentGroup): boolean {
  return Object.entries(group.children).some(
    ([outlet, child]) => outlet !== PRIMARY_OUTLET || hasNamedOutlet(child),
  );
}

export function isUnroutablePath(pathname: string, search = ''): boolean {
  return [pathname, pathname.replace(/\/$/, '')].some((path) => isUnroutable(path, search));
}

function isUnroutable(path: string, search: string): boolean {
  let tree;
  try {
    tree = serializer.parse(path + search);
  } catch {
    return true;
  }
  const serialized = serializer.serialize(tree);
  return /^[/\\]{2}/.test(serialized) || hasNamedOutlet(tree.root) || readsAsRoot(path, serialized);
}

function readsAsRoot(path: string, serialized: string): boolean {
  return path !== '' && path !== '/' && serialized.split(/[?#]/, 1)[0] === '/';
}
