/* global Image, document */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { chromium } from '@playwright/test';
import { format, resolveConfig } from 'prettier';
import { sha256 } from './png.mjs';

const ROOT = join(import.meta.dirname, '..');

export const SOURCE_DIR = 'design/demo-logos';
export const OUTPUT = 'convex/seedLogoData.ts';

const PIXELS = 192;
const QUALITY = 0.92;

export async function logoSources() {
  const files = (await readdir(join(ROOT, SOURCE_DIR))).filter((name) => name.endsWith('.svg'));
  return Promise.all(
    files.sort().map(async (name) => ({
      slug: basename(name, '.svg'),
      svg: await readFile(join(ROOT, SOURCE_DIR, name), 'utf8'),
    })),
  );
}

function toWebpBase64(page, svg) {
  return page.evaluate(
    async ({ svg, pixels, quality }) => {
      const image = new Image(pixels, pixels);
      image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = pixels;
      canvas.getContext('2d')?.drawImage(image, 0, 0, pixels, pixels);
      return canvas.toDataURL('image/webp', quality).split(',')[1];
    },
    { svg, pixels: PIXELS, quality: QUALITY },
  );
}

async function buildDemoLogos() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    let entries = '';
    for (const { slug, svg } of await logoSources()) {
      const webp = await toWebpBase64(page, svg);
      entries += `'${slug}': { sourceSha256: '${sha256(svg)}', webpBase64: '${webp}' },\n`;
    }
    const source = `export const DEMO_LOGOS: Readonly<Record<string, { sourceSha256: string; webpBase64: string }>> = {
${entries}};
`;
    const output = join(ROOT, OUTPUT);
    await writeFile(
      output,
      await format(source, { ...(await resolveConfig(output)), filepath: output }),
    );
    console.log(`build-demo-logos: wrote ${OUTPUT}`);
  } finally {
    await browser.close();
  }
}

if (import.meta.main) await buildDemoLogos();
