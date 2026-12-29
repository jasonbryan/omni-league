import assert from 'node:assert/strict';
import { it } from 'node:test';
import { DEMO_LOGOS } from '../convex/seedLogoData.ts';
import { logoSources } from './build-demo-logos.mjs';
import { sha256 } from './png.mjs';

it('the demo logos are exported from the committed SVGs (re-run `npm run demo-logos` after editing one)', async () => {
  const hashes = (await logoSources()).map(({ slug, svg }) => [slug, sha256(svg)]);
  assert.deepEqual(
    Object.entries(DEMO_LOGOS).map(([slug, { sourceSha256 }]) => [slug, sourceSha256]),
    hashes,
  );
});
