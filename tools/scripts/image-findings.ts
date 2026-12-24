// SPDX-License-Identifier: AGPL-3.0-only
// Decides whether a server image may be published (docs/images.md).
import { z } from 'zod';

/** The parts of the JSON of Syft that are used. */
export const sbomSchema = z.object({ artifacts: z.array(z.object({ name: z.string() })) });

/** The parts of the JSON of Grype that are used. */
export const scanSchema = z.object({
  matches: z.array(
    z.object({
      vulnerability: z.object({
        id: z.string(),
        severity: z.string(),
        fix: z.object({ state: z.string(), versions: z.array(z.string()).default([]) }),
      }),
      artifact: z.object({ name: z.string(), version: z.string() }),
    }),
  ),
});

export const waiversSchema = z.array(
  z.strictObject({
    id: z.string(),
    package: z.string(),
    /** Why it cannot harm us, or why it cannot be fixed yet. */
    reason: z.string().min(20),
    until: z.iso.date(),
  }),
);

type Scan = z.infer<typeof scanSchema>;
type Waiver = z.infer<typeof waiversSchema>[number];

/** A problem that nobody has rated yet can be serious too. */
const SERIOUS = ['High', 'Critical', 'Unknown'];
const LONGEST_WAIVER_DAYS = 90;

export interface Findings {
  /** Serious, and a newer version fixes it: the image may not be published. */
  blocking: string[];
  waived: string[];
  /** Serious, but nobody has published a fix. Only counted: there is nothing to install. */
  withoutFix: number;
}

/** `today` as `2026-12-19`. A waiver still counts on its last day, and only when that is not too far away. */
export function findingsOf(scan: Scan, waivers: readonly Waiver[], today: string): Findings {
  const latest = new Date(Date.parse(today) + LONGEST_WAIVER_DAYS * 86_400_000).toISOString();
  const isWaived = ({ vulnerability, artifact }: Scan['matches'][number]) =>
    waivers.some(
      (waiver) =>
        waiver.id === vulnerability.id &&
        waiver.package === artifact.name &&
        waiver.until >= today &&
        waiver.until <= latest.slice(0, 10),
    );
  const serious = scan.matches.filter(({ vulnerability }) =>
    SERIOUS.includes(vulnerability.severity),
  );
  const fixable = serious.filter(({ vulnerability }) => vulnerability.fix.state === 'fixed');
  const lines = (matches: Scan['matches']) => [
    ...new Set(
      matches.map(
        ({ vulnerability: { id, severity, fix }, artifact }) =>
          `${id} ${severity}: ${artifact.name} ${artifact.version}, fixed in ${fix.versions.join(', ')}`,
      ),
    ),
  ];
  return {
    blocking: lines(fixable.filter((match) => !isWaived(match))),
    waived: lines(fixable.filter(isWaived)),
    withoutFix: new Set(
      serious
        .filter(({ vulnerability }) => vulnerability.fix.state !== 'fixed')
        .map(({ vulnerability }) => vulnerability.id),
    ).size,
  };
}

/**
 * Programs that open files from outside. Only the sandbox may have them (02-architecture §8.1.2). The names of packages
 * are all there is to see: a program without a package is found in review only.
 */
const DECODERS = [
  /ff(mpeg|probe)|^libav|^libsw(scale|resample)|gstreamer/,
  // libgd, not libgdbm (a key-value store of Perl, in Postgres).
  /sharp|vips|magick|canvas|jimp|^lib(jpeg|png|webp|tiff|heif|gd(?!bm)|gif|raw|openjp2)|^(heic|jpeg|png|upng)/,
  /^(postal-mime|mailparser|mailsplit|libmime|mimetext)$/,
];

/**
 * The same programs found by their files, for what no package list names: our own static ffmpeg, the libraries of an npm
 * package, a binary copied in by hand.
 */
const DECODER_FILES = [
  /(^|\/)(ffmpeg|ffprobe|avconv|gst-launch-[^/]*)$/,
  /(^|\/)lib(avcodec|avformat|avfilter|swresample|vips|heif|magick|jpeg|png16|webp|tiff|gif)[^/]*\.(so|a)(\.[\d.]+)?$/,
  /(^|\/)node_modules\/(sharp|@img|jimp|canvas|postal-mime|mailparser|mailsplit|libmime)\//,
];

export const decoderFilesIn = (files: readonly string[]): string[] =>
  files.filter((file) => DECODER_FILES.some((pattern) => pattern.test(file)));

export const decodersIn = (sbom: z.infer<typeof sbomSchema>): string[] => [
  ...new Set(
    sbom.artifacts
      .map(({ name }) => name)
      .filter((name) => DECODERS.some((pattern) => pattern.test(name.toLowerCase()))),
  ),
];

/** A list without these packages is incomplete, and a scan of it proves nothing. */
const EXPECTED: Record<string, string[]> = {
  api: ['libc6', '@nestjs/core', 'zod'],
  worker: ['libc6', '@nestjs/core', 'pg-boss'],
  sandbox: ['libc6', 'sharp', 'zod'],
  web: ['stdlib', 'github.com/caddyserver/caddy/v2', 'golang.org/x/net'],
  postgres: ['libc6', 'postgresql-17', 'pgbackrest'],
};

export function missingIn(image: string, sbom: z.infer<typeof sbomSchema>): string[] {
  const names = new Set(sbom.artifacts.map(({ name }) => name));
  return (EXPECTED[image] ?? ['an entry in EXPECTED']).filter((name) => !names.has(name));
}
