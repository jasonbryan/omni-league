import type { Screen } from '../../core/testing/browser/open-screen';

export interface NamedScreen extends Screen {
  name: string;
  /** How many Tab stops `main` has. */
  stops: { phone: number; desktop: number };
}
