import type { PublicProgramType } from './public-program-names';
import { publicProgramPath } from './public-program-path';

const SEGMENTS: [PublicProgramType, string][] = [
  ['tournament', 'tournaments'],
  ['camp', 'camps'],
  ['training', 'training'],
];

describe.each(SEGMENTS)('publicProgramPath for a %s', (type, segment) => {
  it('builds the path from the slugs', () => {
    expect(publicProgramPath(type, 'gulf-coast', 'the-program')).toBe(
      `/organizations/gulf-coast/${segment}/the-program`,
    );
  });

  it('encodes a slug that is not path-safe, never copying the current URL', () => {
    expect(publicProgramPath(type, 'acme', 'a/b?c#d')).toBe(
      `/organizations/acme/${segment}/a%2Fb%3Fc%23d`,
    );
  });
});
