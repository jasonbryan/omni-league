import { TestBed } from '@angular/core/testing';
import {
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../../core/testing/browser/accessible';
import { markedOfflineText } from '../../payments/mark-offline-text';
import {
  DESKTOP,
  PHONE,
  setScreen,
  settleLayout,
  useTouch,
} from '../../core/testing/browser/screen';
import { RegistrantsList, type RegistrantRow } from './registrants-list';

const registeredAt = Date.UTC(2027, 5, 1, 18);
const guardian = { name: 'Demo Guardian', email: 'guardian@example.test' };

const ROWS: RegistrantRow[] = [
  { registrationId: 'r1', name: 'Ana R.', kind: 'class', payment: { state: 'due' } },
  { registrationId: 'r2', name: 'Ben R.', kind: 'class', payment: { state: 'processing' } },
  {
    registrationId: 'r3',
    name: 'Maya R.',
    kind: 'class',
    guardian,
    payment: { state: 'paid', adjustments: ['Partly refunded ($1,045.00) · Dispute lost'] },
  },
  { registrationId: 'r4', name: 'Pat Player', kind: 'series' },
  {
    registrationId: 'r5',
    name: 'Zed Zimmer',
    kind: 'class',
    payment: { state: 'paid', paidOffline: true },
  },
].map((row) => ({ ...row, registeredAt }) as RegistrantRow);

const FREE_ROWS = ROWS.map(({ registrationId, name, kind }) => ({
  ...{ registrationId, name, kind: kind!, registeredAt },
}));

function render(inputs: { showPayment: boolean }) {
  const fixture = TestBed.createComponent(RegistrantsList);
  const set = (values: Record<string, unknown>) => {
    for (const [name, value] of Object.entries(values)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
  };
  set({
    ...{ rows: undefined, failed: false, subject: 'Week 1', retryHref: '/app' },
    ...{ registeredCount: ROWS.length, showKind: true, unpricedKind: 'series', ...inputs },
  });
  const root = fixture.nativeElement as HTMLElement;
  const rowBoxes = () =>
    [...root.querySelectorAll('tr')].map((row) => {
      const { top, height } = row.getBoundingClientRect();
      return { top, height };
    });
  return { root, set, rowBoxes };
}

const LISTS = [
  { name: 'with a Payment column', showPayment: true, rows: ROWS },
  { name: 'with no Payment column', showPayment: false, rows: FREE_ROWS },
];

const SCREENS = [
  { screen: 'a phone', size: PHONE, touch: false },
  { screen: 'a touch phone', size: PHONE, touch: true },
  { screen: 'a desktop', size: DESKTOP, touch: false },
];

describe('a mark in the registrants list in a browser', () => {
  it.each(SCREENS)('moves no other row and keeps the row’s height on $screen', async (on) => {
    await setScreen(on.size);
    if (on.touch) await useTouch();
    const { root, set, rowBoxes } = render({ showPayment: true });
    set({ rows: ROWS });
    await settleLayout();
    const before = rowBoxes();
    expect(root.querySelectorAll('button')).toHaveLength(1);

    set({
      rows: [{ ...ROWS[0], payment: { state: 'paid', paidOffline: true } }, ...ROWS.slice(1)],
    });
    await settleLayout();
    expect(root.querySelector('button')).toBeNull();
    expect(rowBoxes()).toEqual(before);
  });

  it.each(SCREENS)('says so in a status that passes axe on $screen', async (on) => {
    await setScreen(on.size);
    if (on.touch) await useTouch();
    const { root, set } = render({ showPayment: true });
    set({ rows: ROWS, marked: markedOfflineText('Zed Zimmer', 750) });
    await settleLayout();
    await expectNoAxeViolations(root);
    await expectReflow();
  });
});

describe.each(LISTS)('the registrants list $name in a browser', ({ showPayment, rows }) => {
  it.each(SCREENS)('keeps every row where its skeleton was on $screen', async ({ size, touch }) => {
    await setScreen(size);
    if (touch) await useTouch();
    const { root, set, rowBoxes } = render({ showPayment });
    await settleLayout();
    const skeleton = rowBoxes();
    const { height } = root.getBoundingClientRect();
    expect(skeleton).toHaveLength(ROWS.length + 1);

    set({ rows });
    await settleLayout();
    expect(root.querySelector('[data-slot="skeleton"]')).toBeNull();
    expect(rowBoxes()).toEqual(skeleton);
    expect(root.getBoundingClientRect().height).toBe(height);
  });

  it.each(SCREENS)(
    'has no accessibility violation, loading or loaded, and scrolls inside itself on $screen',
    async ({ size, touch }) => {
      await setScreen(size);
      if (touch) await useTouch();
      const { root, set } = render({ showPayment });
      const pageScrolls = () =>
        document.documentElement.scrollWidth > document.documentElement.clientWidth;
      await settleLayout();
      await expectNoAxeViolations(root);
      expect(pageScrolls()).toBe(false);
      await expectReflow();

      await setScreen(size);
      set({ rows });
      await settleLayout();
      await expectNoAxeViolations(root);
      if (touch) expectTouchTargets(root);
      expect(pageScrolls()).toBe(false);
      await expectReflow();
    },
  );
});
