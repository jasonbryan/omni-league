import {
  expectEveryControlInTabOrder,
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../../core/testing/browser/accessible';
import { openScreen } from '../../core/testing/browser/open-screen';
import { DESKTOP, PHONE, setScreen, useTouch } from '../../core/testing/browser/screen';
import { SCREENS } from './screen-list';

// `$name` would cut a long name short, and two screens would share a title.
describe.each(SCREENS.map((screen) => [screen.name, screen] as const))('%s', (_name, screen) => {
  it('passes axe, the Tab order, 44px targets, and reflow on a phone', async () => {
    await setScreen(PHONE);
    await useTouch();
    const root = await openScreen(screen);
    await expectNoAxeViolations(root);
    expectTouchTargets(root);
    await expectEveryControlInTabOrder(root, screen.stops.phone);
    await expectReflow();
  });

  it('passes axe and the Tab order on a desktop', async () => {
    await setScreen(DESKTOP);
    const root = await openScreen(screen);
    await expectNoAxeViolations(root);
    await expectEveryControlInTabOrder(root, screen.stops.desktop);
  });
});
