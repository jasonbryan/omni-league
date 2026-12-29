/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { internal } from './_generated/api';
import { detectLogoType, LOGO_MAX_BYTES } from './lib/logoFile';
import { PREVIEW_ORIGIN_PATTERN } from './lib/previewOrigin';
import schema from './schema';
import { DEMO } from './seed';
import { DEMO_LOGO_SLUGS, DEMO_LOGO_TYPE, demoLogoBytes } from './seedAssets';
import { modules } from './test.setup';

const GULF_COAST = 'gulf-coast-sport-social';

function setup() {
  return convexTest(schema, modules);
}

type T = ReturnType<typeof setup>;

beforeEach(() => {
  vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const logos = (t: T) =>
  t.run(async (ctx) => {
    const rows = await ctx.db.query('organizations').collect();
    return Object.fromEntries(rows.map((row) => [row.slug, row.logoStorageId ?? null]));
  });

const fileCount = (t: T) =>
  t.run(async (ctx) => (await ctx.db.system.query('_storage').collect()).length);

const ownLogo = (t: T) =>
  t.run(async (ctx) => {
    const id = await ctx.storage.store(
      new Blob([demoLogoBytes(GULF_COAST).slice()], { type: DEMO_LOGO_TYPE }),
    );
    const organization = await ctx.db
      .query('organizations')
      .withIndex('by_slug', (q) => q.eq('slug', GULF_COAST))
      .unique();
    await ctx.db.patch('organizations', organization!._id, { logoStorageId: id });
    return id;
  });

describe('the demo logo assets', () => {
  test('are one image for each demo organization, each different', () => {
    const slugs = DEMO.map(({ organization }) => organization.slug);
    expect([...DEMO_LOGO_SLUGS].sort()).toEqual([...slugs].sort());
    const images = new Set(slugs.map((slug) => String(demoLogoBytes(slug))));
    expect(images.size).toBe(slugs.length);
  });

  test.each(DEMO_LOGO_SLUGS)('%s is a WebP under 20 KB, inside the logo size limit', (slug) => {
    const bytes = demoLogoBytes(slug);
    expect(detectLogoType(bytes)).toBe(DEMO_LOGO_TYPE);
    expect(bytes.length).toBeLessThan(20 * 1024);
    expect(bytes.length).toBeLessThan(LOGO_MAX_BYTES);
  });
});

describe('seed:demo logos', () => {
  test('stores a logo of its own for every demo organization, and counts them', async () => {
    const t = setup();
    const result = await t.action(internal.seed.demo, {});
    expect(result.logos).toBe(DEMO.length);
    const stored = Object.values(await logos(t));
    expect(stored).toHaveLength(DEMO.length);
    expect(stored).not.toContain(null);
    expect(new Set(stored).size).toBe(DEMO.length);
    expect(await fileCount(t)).toBe(DEMO.length);
    expect(await t.query(internal.seed.demoLogosNeeded, {})).toEqual([]);
  });

  test('a second run stores no second file and changes nothing', async () => {
    const t = setup();
    await t.action(internal.seed.demo, {});
    const before = await logos(t);
    const second = await t.action(internal.seed.demo, {});
    expect(second.logos).toBe(0);
    expect(await logos(t)).toEqual(before);
    expect(await fileCount(t)).toBe(DEMO.length);
  });

  test('keeps a logo an organization already has', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const own = await ownLogo(t);
    const result = await t.action(internal.seed.demo, {});
    expect(result.logos).toBe(DEMO.length - 1);
    expect((await logos(t))[GULF_COAST]).toBe(own);
  });

  test('deletes the file it stored when the organization gained a logo in the meantime', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const held = await ownLogo(t);
    const late = await t.run(async (ctx) =>
      ctx.storage.store(new Blob([demoLogoBytes(GULF_COAST).slice()], { type: DEMO_LOGO_TYPE })),
    );
    await expect(
      t.mutation(internal.seed.setDemoLogo, { slug: GULF_COAST, storageId: late }),
    ).resolves.toBe(0);
    expect((await logos(t))[GULF_COAST]).toBe(held);
    expect(await t.run(async (ctx) => ctx.db.system.get('_storage', late))).toBeNull();
  });

  test('is refused on a deployment that is not a preview', async () => {
    const t = setup();
    vi.stubEnv('PREVIEW_ORIGIN_PATTERN', 'something else');
    await expect(t.query(internal.seed.demoLogosNeeded, {})).rejects.toThrow(/seed:demo refused/);
  });
});
