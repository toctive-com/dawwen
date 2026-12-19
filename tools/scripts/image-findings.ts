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
    /** Why it cannot harm us, or why it cannot be fixed yet. */
    reason: z.string().min(20),
    until: z.iso.date(),
  }),
);

type Scan = z.infer<typeof scanSchema>;
type Waiver = z.infer<typeof waiversSchema>[number];

const SERIOUS = ['High', 'Critical'];

export interface Findings {
  /** Serious, and a newer version fixes it: the image may not be published. */
  blocking: string[];
  waived: string[];
  /** Serious, but nobody has published a fix. Only counted: there is nothing to install. */
  withoutFix: number;
}

/** `today` as `2026-12-19`. A waiver still counts on its last day. */
export function findingsOf(scan: Scan, waivers: readonly Waiver[], today: string): Findings {
  const valid = new Set(waivers.filter(({ until }) => until >= today).map(({ id }) => id));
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
    blocking: lines(fixable.filter(({ vulnerability }) => !valid.has(vulnerability.id))),
    waived: lines(fixable.filter(({ vulnerability }) => valid.has(vulnerability.id))),
    withoutFix: new Set(
      serious
        .filter(({ vulnerability }) => vulnerability.fix.state !== 'fixed')
        .map(({ vulnerability }) => vulnerability.id),
    ).size,
  };
}

/** Programs that open files from outside. Only the sandbox may have them (02-architecture §8.1.2). */
const DECODERS =
  /ffmpeg|^libav|^libsw(scale|resample)|^(@img\/)?sharp|vips|magick|^lib(jpeg|png|webp|tiff|heif)|^(jimp|canvas|pngjs|jpeg-js)$|^(postal-mime|mailparser|libmime|mimetext)$/i;

export const decodersIn = (sbom: z.infer<typeof sbomSchema>): string[] => [
  ...new Set(sbom.artifacts.map(({ name }) => name).filter((name) => DECODERS.test(name))),
];
