import { v, type Infer } from 'convex/values';

/** What a program is before it is archived, and again once it is restored. */
export const publicationValidator = v.union(v.literal('draft'), v.literal('published'));

export type Publication = Infer<typeof publicationValidator>;

export const leagueStatusValidator = v.union(
  ...publicationValidator.members,
  v.literal('archived'),
);

export type LeagueStatus = Infer<typeof leagueStatusValidator>;
