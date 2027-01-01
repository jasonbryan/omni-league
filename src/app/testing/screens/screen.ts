import type { Screen } from '../../core/testing/browser/open-screen';

export interface NamedScreen extends Screen {
  name: string;
  stops: { phone: number; desktop: number };
}
