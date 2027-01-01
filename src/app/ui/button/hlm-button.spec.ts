import { buttonVariants, type ButtonVariants } from './hlm-button';

const VARIANTS: NonNullable<ButtonVariants['variant']>[] = [
  'default',
  'outline',
  'secondary',
  'ghost',
  'destructive',
  'link',
];

const REMOVED = ['outline-none', 'focus-visible:border-ring', 'focus-visible:ring-ring/50'];

describe('buttonVariants', () => {
  for (const variant of VARIANTS) {
    it(`${variant}: keeps the base layer's focus outline and has no focus halo`, () => {
      const classes = buttonVariants({ variant }).split(/\s+/);
      for (const removed of REMOVED) expect(classes).not.toContain(removed);
      expect(classes).not.toContain('focus-visible:ring-3');
    });
  }

  it('default: hovers a link-styled button to primary at 90%, not 80%', () => {
    const classes = buttonVariants({ variant: 'default' }).split(/\s+/);
    expect(classes).toContain('[a]:hover:bg-primary/90');
    expect(classes).not.toContain('[a]:hover:bg-primary/80');
    expect(classes.filter((name) => name.endsWith('/80'))).toEqual([]);
  });

  it('md: is 36px tall, with the padding of the approved mockups', () => {
    const classes = buttonVariants({ size: 'md' }).split(/\s+/);
    expect(classes).toEqual(
      expect.arrayContaining([
        'h-9',
        'gap-1.5',
        'px-2.5',
        'has-data-[icon=inline-end]:pe-3',
        'has-data-[icon=inline-start]:ps-3',
      ]),
    );
  });

  it('lg: is 44px tall at every width, with no other height at any breakpoint or pointer', () => {
    const classes = buttonVariants({ size: 'lg' }).split(/\s+/);
    expect(classes).toContain('h-11');
    expect(classes.filter((name) => /(^|:)(h|min-h|max-h|size)-/.test(name))).toEqual(['h-11']);
  });

  it('lg: keeps the padding of the approved mockups', () => {
    const classes = buttonVariants({ size: 'lg' }).split(/\s+/);
    expect(classes).toEqual(
      expect.arrayContaining([
        'gap-2',
        'px-5',
        'has-data-[icon=inline-end]:pe-4',
        'has-data-[icon=inline-start]:ps-4',
      ]),
    );
  });
});
