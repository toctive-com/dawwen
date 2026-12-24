// SPDX-License-Identifier: AGPL-3.0-only
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_LIMITS, type ImageRequest } from '@dawwen/core';
import sharp from 'sharp';
import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import { IMAGE_OUTPUT, lockLoaders, reencodeImage, sniffImage } from './image.js';
import { Rejection } from './outcome.js';
import { jobDirectories } from './testing/media.js';

const request: ImageRequest = { op: 'image.reencode', limits: DEFAULT_LIMITS['image.reencode'] };
const directories: { remove(): void }[] = [];
/** Made before any test locks the loaders: two frames of 4×8. */
let animated: Buffer;
beforeAll(async () => {
  const frame = (color: string) =>
    sharp({ create: { width: 4, height: 8, channels: 3, background: color } })
      .png()
      .toBuffer();
  animated = await sharp([await frame('#ff0000'), await frame('#0000ff')], {
    join: { animated: true },
  })
    .gif({ loop: 0 })
    .toBuffer();
});
afterEach(() => {
  for (const directory of directories.splice(0)) directory.remove();
});

async function run(input: Buffer, limits: Partial<ImageRequest['limits']> = {}) {
  const paths = jobDirectories();
  directories.push(paths);
  writeFileSync(paths.input, input);
  try {
    const done = await reencodeImage(
      { ...request, limits: { ...request.limits, ...limits } },
      paths,
    );
    return { done, output: join(paths.outDir, IMAGE_OUTPUT) };
  } catch (error) {
    if (error instanceof Rejection) return { rejected: error.reason };
    throw error;
  }
}

const solid = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#336699' } });
const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><image href="http://127.0.0.1:9/x"/></svg>',
);

describe('the format comes from the first bytes', () => {
  test('of the allowed formats', async () => {
    expect(sniffImage(await solid(2, 2).jpeg().toBuffer())).toBe('jpeg');
    expect(sniffImage(await solid(2, 2).png().toBuffer())).toBe('png');
    expect(sniffImage(await solid(2, 2).webp().toBuffer())).toBe('webp');
    expect(sniffImage(await solid(2, 2).gif().toBuffer())).toBe('gif');
    expect(sniffImage(await solid(2, 2).avif().toBuffer())).toBe('avif');
  });

  test('and nothing else is decoded: SVG, TIFF, HEIC, PDF, a script', async () => {
    expect(sniffImage(SVG)).toBeNull();
    expect(sniffImage(await solid(2, 2).tiff().toBuffer())).toBeNull();
    expect(sniffImage(Buffer.from('\0\0\0\x18ftypheic\0\0\0\0'))).toBeNull();
    expect(sniffImage(Buffer.from('%PDF-1.7\n'))).toBeNull();
    expect(sniffImage(Buffer.from('#!/bin/sh\n'))).toBeNull();
    expect(sniffImage(new Uint8Array())).toBeNull();
  });
});

test('every image is written again as an upright JPEG without its metadata', async () => {
  const input = await solid(300, 200)
    .withMetadata({ orientation: 6, exif: { IFD0: { Copyright: 'made up', Artist: 'nobody' } } })
    .png()
    .toBuffer();
  const { done, output } = await run(input);
  expect(done?.outputs.map(({ name, type }) => ({ name, type }))).toEqual([
    { name: 'image.jpg', type: 'image/jpeg' },
  ]);
  // Orientation 6 turns it by 90°.
  expect(done?.meta).toEqual({ source_format: 'png', width: 200, height: 300 });
  const written = await sharp(output).metadata();
  expect(written.format).toBe('jpeg');
  expect(written.exif).toBeUndefined();
  expect(written.orientation).toBeUndefined();
});

test('a large image is made smaller, never larger', async () => {
  const { done } = await run(await solid(6000, 1000).jpeg().toBuffer());
  expect(done?.meta).toMatchObject({ width: 4096, height: 683 });
  const { done: small } = await run(await solid(20, 10).webp().toBuffer());
  expect(small?.meta).toMatchObject({ source_format: 'webp', width: 20, height: 10 });
});

test('an animation keeps its first frame only', async () => {
  const { done, output } = await run(animated);
  // Read from the file: once the loaders are locked, nothing is decoded from memory.
  const source = join(output ?? '', '../../input');
  expect((await sharp(source, { pages: -1 }).metadata()).pages).toBe(2);
  expect(done?.meta).toMatchObject({ source_format: 'gif', width: 4, height: 8 });
});

describe('[F0.6-AC10] refusals', () => {
  test('[F0.7-AC19] an image over 40 MP, however small the file', async () => {
    const bomb = await solid(8000, 6000).png({ compressionLevel: 9 }).toBuffer();
    expect(bomb.byteLength).toBeLessThan(1024 * 1024);
    expect(await run(bomb)).toEqual({ rejected: 'too_many_pixels' });
  });

  test('an image over the pixels the request allows', async () => {
    expect(await run(await solid(100, 100).png().toBuffer(), { pixels: 5000 })).toEqual({
      rejected: 'too_many_pixels',
    });
  });

  test('SVG, which could fetch or run something, is never decoded', async () => {
    expect(await run(SVG)).toEqual({ rejected: 'format_not_allowed' });
  });

  test('a file that starts like one format and is another', async () => {
    const tiff = await solid(10, 10).tiff().toBuffer();
    expect(await run(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), tiff]))).toEqual({
      rejected: 'decode_failed',
    });
  });

  test('a truncated image', async () => {
    const png = await solid(200, 200).png().toBuffer();
    expect(await run(png.subarray(0, 100))).toEqual({ rejected: 'decode_failed' });
  });

  test('an output over its cap', async () => {
    expect(await run(await solid(200, 200).png().toBuffer(), { output_bytes: 10 })).toEqual({
      rejected: 'output_too_large',
    });
  });

  test('libvips itself refuses the blocked loaders, and from memory any loader', async () => {
    const png = await solid(2, 2).png().toBuffer();
    const paths = jobDirectories();
    directories.push(paths);
    writeFileSync(paths.input, SVG);
    writeFileSync(join(paths.workDir, 'image'), png);
    lockLoaders();
    await expect(sharp(paths.input).metadata()).rejects.toThrow();
    await expect(sharp(SVG).metadata()).rejects.toThrow();
    await expect(sharp(png).metadata()).rejects.toThrow();
    await expect(sharp(join(paths.workDir, 'image')).metadata()).resolves.toMatchObject({
      format: 'png',
    });
  });
});
