# Media sandbox

Recordings, photos and mail come from outside, and the programs that open them (ffmpeg, an image decoder, a MIME
parser) have had many security holes. So they run only in `apps/sandbox`, in two containers without a network, without
secrets and without access to the database or the object store (02-architecture §8.1.2). A hole in a decoder then reaches
nothing but the file it was given and the spool of its lane, which holds no other file while it runs (below). The `worker` image contains none of these programs; the image check fails if one
appears there ([docs/images.md](images.md)).

| Service | Lane | Takes | Limits (production) |
|---|---|---|---|
| `sandbox` | short | voice notes up to 600 s, images, mail | 512 MB, 2 CPUs, 128 processes, `/work` 256 MB |
| `sandbox-long` | long | meetings and files over 600 s, up to 4 h, one window of 10 minutes per job | 768 MB, 1 CPU at the lowest weight and nice 15, 128 processes, `/work` 512 MB |

Both run the same image as user 65532 with `network_mode: none`, a read-only root, no capabilities and
`no-new-privileges`. Each mounts only the spool of its lane at `/spool`. Their only settings are `SANDBOX_LANE` and, for
tests, the paths and the poll interval of `apps/sandbox/src/env.ts`; `pnpm compose:lint` fails on any other variable,
on a second mount, on a network and on a missing CPU quota.

## The file spool

The worker and a sandbox share a directory per lane, `$DAWWEN_DATA_ROOT/media-spool/{short,long}` (the worker has both,
at `/spool/short` and `/spool/long`). The schemas are in `packages/core/src/media/spool.ts`.

1. The worker writes the file as `in/<job>.tmp/input` and the request as `in/<job>.tmp/request.json`, then renames the
   directory to `in/<job>/`. The sandbox never sees half a job.
2. The sandbox takes the oldest job, writes `in/<job>/claimed`, and checks the request: an operation
   (`audio.normalize`, `image.reencode` or `mime.parse`) and its limits, which can lower the caps below but never raise
   them. A request has no field for a path, a URL or an option.
3. It writes the outputs into `out/<job>/`, then `result.json` in one rename: `status: ok` with the outputs and their
   sizes, or `status: rejected`, `code: E_MEDIA_REJECTED` and a reason. Then it deletes `in/<job>/`, whatever the
   outcome.
4. The worker reads `result.json` and checks every output before it uploads anything: a name the operation may write,
   a regular file (not a link, FIFO or device; the descriptor it opened must be the path it expected), the size the
   result states, within the cap, and the first bytes of its type. Then it deletes `out/<job>/`.

A `claimed` marker found when a job starts means the file stopped the sandbox once: it is refused as `crashed` and not
opened again. A shutdown removes the marker of the running job, which then runs again after the start. The worker
withdraws a job that no sandbox started within 15 minutes, or that has no result by its deadline (probes, wall time,
kill and a margin); it deletes spool entries older than an hour every 15 minutes, since they hold people's recordings.

**A decoder taken over by its file.** The worker and the sandboxes run as the same user (65532), so code that runs in a
decoder can do in the spool what the sandbox can. Three rules keep that to its own job:

- The worker hands a lane one job at a time and holds the lane until the outputs are released (or 15 minutes pass), so
  no other person's file is in the spool while a decoder runs. One worker process does this in memory; a second worker
  replica needs a lock across processes first.
- After each job, before `result.json`, the sandbox kills every other process of its user (`kill(-1)`, which leaves out
  itself and Compose's init). A process that left its group to outlive the wall clock is gone before the worker reads an
  output or writes the next job.
- The worker writes jobs with exclusive creates, refuses `in/` or `out/` that are links, and opens outputs without
  following links.

The spool has no quota of its own yet: until the host gives `media-spool` its own file system or quota (with the
encrypted volume, T0.6-19), a decoder could fill the data volume of Postgres while it runs.

`apps/worker/src/sandbox/spool-client.ts` is the worker's side: `SpoolClient.run()` returns either the checked outputs
or a `MediaRejectedError` (`code: 'E_MEDIA_REJECTED'`, with the reason). The capture pipeline of M1 calls it from
`normalize` and `extract.image`; `captureFailure()` says what a refusal does to the capture: `failed` with
`E_MEDIA_REJECTED`, the original kept, Retry offered (F0.6 AC 10).

## Operations and caps

**`audio.normalize`** (02 §8.1.2 item 3). ffprobe first; the container must be one of m4a/mp4/mov/3gp, webm/matroska,
ogg, wav, mp3, aac, flac or amr, and the first audio stream one of the codecs in `apps/sandbox/src/audio.ts`. The probed
duration must be known and at most 600 s on the short lane, 4 h on the long one, where a job converts one window of at
most 600 s. ffmpeg then gets fixed arguments only: `-nostdin -protocol_whitelist file`, the first audio stream, no
video, subtitles, data or metadata, 16 kHz mono Opus at 24 kbit/s in Ogg, `-t` the planned span (even if the header
lied), `-fs` the output cap, `-threads 2`, and `-timelimit` (ffmpeg sets `RLIMIT_CPU` itself, the `ulimit -t` of the
plan) at twice the wall time. The wall time is max(60 s, half the span), at most 300 s; then SIGTERM, and SIGKILL 5 s
later, to the program's whole process group. Voice activity and chunking are M1 (03-ai §3.3).

**`image.reencode`** (item 4). The first bytes decide the format: JPEG, PNG, WebP, GIF or AVIF. SVG, HEIC, TIFF, PDF and
everything else is refused and stays an opaque download. libvips may run only the loaders of those five formats, and only
from a file (`sharp.block`). At most 25 MB and 40 MP, checked from the header before decoding and by libvips while it
decodes; the first frame only. The output is an upright JPEG without any metadata, at most 4096 px on its longer edge.

**`mime.parse`** (item 5). At most 25 MB, 50 parts, 10 levels of nesting and 256 KB of headers (postal-mime). HTML is
reduced to plain text in the sandbox, in one pass without a backtracking expression; nothing is fetched. The output is
`message.json` (subject, sender, recipients, date, message id, text, and a list of attachments with the name and type the
mail declares, for display only) and the attachments as opaque files `attachment-1` … `attachment-50`.

Images and mail run in a child process (`dist/child.js`) with its own heap limit, so the wall clock can kill them like
ffmpeg. They run on the short lane only.

**Memory, measured for T0.6-18** (cgroup peak of the container, `sharp.concurrency(1)`, sequential read): the idle
service takes about 25 MiB; a voice note of 590 s at 48 kHz stereo peaks at about 31 MiB; re-encoding a photo of 24 or
40 MP peaks at about 116 MiB, whatever the pixel count, because libvips keeps its strip buffers and node with sharp
already holds about 40 MiB. Production (512 MB) has room for both. The staging limits (64 MB and 48 MB, the 112 MB the
1.5 GB cap leaves) fit audio but not a photo: the kernel then kills the image child, the service stays up and the job
ends `decode_failed`. A photo on staging needs about 128 MB for `sandbox`, which the staging budget does not have.

## ffmpeg

The image does not use a distribution's ffmpeg, which can open URLs and hundreds of formats. `infra/sandbox/build-ffmpeg.sh`
builds ffmpeg 9.1 and Opus 1.6.1 from their release archives (checked against a SHA-256 in `infra/docker/Dockerfile`) as
static programs with:

- the `file` protocol only and `--disable-network`: no `http`, `tcp`, `concat`, `subfile`, `data` or `pipe`, so a playlist
  or list that names a URL fails to open instead of being refused by a flag;
- the demuxers of the allowed containers only: no HLS, DASH, concat lists, SDP or image sequences;
- audio decoders only, the Opus encoder and the Ogg muxer.

It is LGPL-2.1-or-later: no GPL or non-free parts. Opus is BSD-3-Clause. The image carries their licences and a
`SOURCE` file with the download addresses and the configuration in `/usr/share/licenses/{ffmpeg,opus}`. A unit test
compares the lists of the script with the allow-lists of the code.

To update: change the version and its `--checksum` in the Dockerfile (the checksum of the release archive, from the
project's own site), run `pnpm test:integration` in `apps/sandbox` and `pnpm images sandbox`. Renovate does not see
these versions, and the image scan does not either: a binary built from source has no package entry, so syft lists no
ffmpeg or Opus and grype cannot match their security problems. Follow <https://ffmpeg.org/security.html> and the Opus
releases by hand until a tool covers them.

## Tests

```sh
pnpm --filter @dawwen/sandbox test               # allow-lists, caps, spool, refusals; ffmpeg replaced by scripts
pnpm --filter @dawwen/sandbox test:integration   # builds the ffmpeg stage; crafted files, a listener for connections
pnpm --filter @dawwen/worker test                # the worker's checks against a compromised sandbox
pnpm images sandbox worker                       # the images as Compose runs them, and what they contain
```

The integration test feeds the real ffmpeg HLS playlists and concat lists that name `http://`, `concat:`, `subfile:` and
`file:///etc/passwd`, an SDP file, a container outside the list, a recording of 601 s, a 48 MP image and a mail nested 12
levels deep, while a listener on the computer counts connections: there must be none, and every file ends
`E_MEDIA_REJECTED`. `pnpm images` runs the image with `--network=none` and the production rights: Node cannot reach the
network, ffmpeg lists only the file protocol, a recording goes through the spool and a playlist is refused.

Not yet: the test of the download headers of `s3.` (T0.7-32) waits for the download route (T0.6-05).
