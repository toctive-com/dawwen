// SPDX-License-Identifier: AGPL-3.0-only
// image.reencode: every image is decoded and written again as a JPEG without metadata, first frame only, at most
// 40 MP in and 25 MB in (02-architecture §8.1.2 item 4). Only that copy is ever shown inline. SVG, HEIC, TIFF, PDF and
// anything else not listed here is never decoded: the worker stores it as an opaque `doc` attachment.
import { open, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { type ImageMeta, type ImageRequest, SANDBOX_CAPS } from '@dawwen/core';
import sharp, { type Metadata, type OutputInfo, type SharpOptions } from 'sharp';
import { type Done, type JobPaths, Rejection } from './outcome.js';

export const IMAGE_OUTPUT = 'image.jpg';

export type ImageFormat = ImageMeta['source_format'];

/** libvips loaders that may run; every other loader (SVG, PDF, TIFF, HEIC, vips, magick, …) is blocked. */
const LOADERS: Record<ImageFormat, string> = {
  jpeg: 'VipsForeignLoadJpegFile',
  png: 'VipsForeignLoadPngFile',
  webp: 'VipsForeignLoadWebpFile',
  gif: 'VipsForeignLoadNsgifFile',
  avif: 'VipsForeignLoadHeifFile',
};

let locked = false;
/** Blocks all libvips loaders but those of `LOADERS`, once per process, before the first image. */
export function lockLoaders(): void {
  if (locked) return;
  sharp.block({ operation: ['VipsForeignLoad'] });
  sharp.unblock({ operation: Object.values(LOADERS) });
  sharp.cache(false);
  sharp.concurrency(1);
  locked = true;
}

const ascii = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.subarray(start, end));

/** The format by its first bytes, never by a name or a declared type. */
export function sniffImage(head: Uint8Array): ImageFormat | null {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  if (ascii(head, 0, 8) === '\x89PNG\r\n\x1a\n') return 'png';
  if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP') return 'webp';
  if (ascii(head, 0, 6) === 'GIF87a' || ascii(head, 0, 6) === 'GIF89a') return 'gif';
  // An ISO-BMFF `ftyp` box whose major brand is AVIF. HEIC has other brands, and its decoder is not in the image.
  if (ascii(head, 4, 8) === 'ftyp' && ['avif', 'avis'].includes(ascii(head, 8, 12))) return 'avif';
  return null;
}

async function readHead(path: string): Promise<Uint8Array> {
  const file = await open(path, 'r');
  try {
    const head = new Uint8Array(32);
    const { bytesRead } = await file.read(head, 0, head.length, 0);
    return head.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

const isPixelLimit = (error: unknown) =>
  error instanceof Error && /exceeds pixel limit/i.test(error.message);

/** The options of every sharp call: the pixel cap, the first page only, and errors are errors. */
const inputOptions = (pixels: number): SharpOptions => ({
  limitInputPixels: pixels,
  failOn: 'error',
  sequentialRead: true,
  pages: 1,
  animated: false,
});

export async function reencodeImage(request: ImageRequest, paths: JobPaths): Promise<Done> {
  lockLoaders();
  const { pixels, output_bytes: outputBytes } = request.limits;
  const format = sniffImage(await readHead(paths.input));
  if (format === null) throw new Rejection('format_not_allowed');

  let header: Metadata;
  try {
    header = await sharp(paths.input, inputOptions(pixels)).metadata();
  } catch (error) {
    throw new Rejection(isPixelLimit(error) ? 'too_many_pixels' : 'decode_failed');
  }
  // The first bytes and libvips must agree; `heif` is how libvips names AVIF.
  if (header.format !== (format === 'avif' ? 'heif' : format)) {
    throw new Rejection('format_not_allowed');
  }
  const { width, height } = header;
  if (!width || !height) throw new Rejection('decode_failed');
  if (width * height > pixels) throw new Rejection('too_many_pixels');

  const output = join(paths.outDir, IMAGE_OUTPUT);
  let info: OutputInfo;
  try {
    info = await sharp(paths.input, inputOptions(pixels))
      // Turned upright by its EXIF orientation, which is then dropped with all other metadata.
      .rotate()
      .resize({
        width: SANDBOX_CAPS.image.edge,
        height: SANDBOX_CAPS.image.edge,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: 82, mozjpeg: true })
      .toFile(output);
  } catch (error) {
    throw new Rejection(isPixelLimit(error) ? 'too_many_pixels' : 'decode_failed');
  }
  const { size } = await stat(output);
  if (size > outputBytes) throw new Rejection('output_too_large');
  return {
    outputs: [{ name: IMAGE_OUTPUT, type: 'image/jpeg', bytes: size }],
    meta: { source_format: format, width: info.width, height: info.height },
  };
}
