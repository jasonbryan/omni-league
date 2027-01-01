import { v, type Infer } from 'convex/values';

export const publicationValidator = v.union(v.literal('draft'), v.literal('published'));

export type Publication = Infer<typeof publicationValidator>;

export const leagueStatusValidator = v.union(
  ...publicationValidator.members,
  v.literal('archived'),
);

export type LeagueStatus = Infer<typeof leagueStatusValidator>;
