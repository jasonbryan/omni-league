/** A season's name is only unique in its league. */
export const seasonLabel = ({ name, leagueName }: { name: string; leagueName: string }): string =>
  `${name} · ${leagueName}`;
