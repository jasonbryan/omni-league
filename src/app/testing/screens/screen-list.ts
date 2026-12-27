import { ACCOUNT_SCREENS } from './account-screens';
import { ADMIN_SCREENS } from './admin-screens';
import { PUBLIC_SCREENS } from './public-screens';
import type { NamedScreen } from './screen';

export const SCREENS: NamedScreen[] = [...PUBLIC_SCREENS, ...ACCOUNT_SCREENS, ...ADMIN_SCREENS];

export function screenNamed(name: string): NamedScreen {
  const screen = SCREENS.find((candidate) => candidate.name === name);
  if (!screen) throw new Error(`no screen named "${name}"`);
  return screen;
}
