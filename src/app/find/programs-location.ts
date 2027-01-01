import type { ParamMap } from '@angular/router';
import { parseSearchQuery } from '../../../convex/lib/searchQuery';
import { parseListPage } from '../core/list-page';
import { findPath } from './find-path';
import { parseFindView } from './find-view';

export function programsLocation(params: ParamMap): string {
  const { sport, filters } = parseFindView(params);
  return findPath(parseSearchQuery(params.getAll('q')), {
    type: 'league',
    sport,
    filters,
    page: parseListPage(params.getAll('page')),
  });
}
