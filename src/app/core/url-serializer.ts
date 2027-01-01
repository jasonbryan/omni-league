import { DefaultUrlSerializer, type UrlTree } from '@angular/router';

const serializer = new DefaultUrlSerializer();

export function hasUndecodableQuery(search: string): boolean {
  if (search === '' || search === '?') return false;
  try {
    serializer.parse(`/${search}`);
    return false;
  } catch (error) {
    return error instanceof URIError;
  }
}

export class QueryTolerantUrlSerializer extends DefaultUrlSerializer {
  override parse(url: string): UrlTree {
    try {
      return super.parse(url);
    } catch (error) {
      if (!(error instanceof URIError)) throw error;
      const { path, search, fragment } = splitUrl(url);
      const dropQuery = hasUndecodableQuery(search);
      const dropFragment = hasUndecodableFragment(fragment);
      if (!dropQuery && !dropFragment) throw error;
      return super.parse(path + (dropQuery ? '' : search) + (dropFragment ? '' : fragment));
    }
  }
}

function hasUndecodableFragment(fragment: string): boolean {
  if (fragment === '') return false;
  try {
    decodeURIComponent(fragment.slice(1));
    return false;
  } catch (error) {
    return error instanceof URIError;
  }
}

function splitUrl(url: string): { path: string; search: string; fragment: string } {
  const hash = url.indexOf('#');
  const query = url.indexOf('?');
  const fragment = hash === -1 ? '' : url.slice(hash);
  const beforeHash = hash === -1 ? url : url.slice(0, hash);
  if (query === -1 || (hash !== -1 && hash < query)) {
    return { path: beforeHash, search: '', fragment };
  }
  return { path: url.slice(0, query), search: url.slice(query, beforeHash.length), fragment };
}
