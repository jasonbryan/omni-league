import { HlmPagination } from './hlm-pagination';
import { HlmPaginationContent } from './hlm-pagination-content';
import { HlmPaginationEllipsis } from './hlm-pagination-ellipsis';
import { HlmPaginationItem } from './hlm-pagination-item';
import { HlmPaginationLink } from './hlm-pagination-link';

export * from './hlm-pagination';
export * from './hlm-pagination-content';
export * from './hlm-pagination-ellipsis';
export * from './hlm-pagination-item';
export * from './hlm-pagination-link';

export const HlmPaginationImports = [
  HlmPagination,
  HlmPaginationContent,
  HlmPaginationEllipsis,
  HlmPaginationItem,
  HlmPaginationLink,
] as const;
