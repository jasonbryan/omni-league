import type { Params } from '@angular/router';

export const LIST_PAGE_SIZE = 5;

export function parseListPage(values: readonly string[]): number {
  if (values.length !== 1) return 1;
  const [value] = values;
  return /^[1-9][0-9]{0,2}$/.test(value) ? Number(value) : 1;
}

export function listPageQuery(page: number): Params {
  return page > 1 ? { page } : {};
}
