#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-only
# Builds the ffmpeg and ffprobe of the `sandbox` image (02-architecture §8.1.2 item 3, docs/sandbox.md), in the stage
# `ffmpeg` of infra/docker/Dockerfile. Static, LGPL-2.1-or-later (without its GPL and non-free parts), and with
# nothing but what the allow-lists of apps/sandbox/src/audio.ts need:
#
# - the file protocol only: no http, tcp, tls, concat, subfile, data, crypto, pipe; no network code at all;
# - the demuxers of the allowed containers only: no HLS, DASH, concat lists, image sequences or anything else that can
#   name another file;
# - audio decoders only, and only the Opus encoder and the Ogg muxer for the output.
#
# A unit test (apps/sandbox/src/audio.test.ts) checks these lists against the allow-lists of the code.
set -eu

# The versions and the checksums of their sources are ARGs of the Dockerfile, which downloads them.
: "${OPUS_VERSION:?}" "${FFMPEG_VERSION:?}"

DEMUXERS=mov,matroska,ogg,wav,mp3,aac,flac,amr
DECODERS=aac,mp3float,opus,vorbis,flac,alac,amrnb,amrwb,pcm_s16le,pcm_s16be,pcm_s24le,pcm_s32le,pcm_f32le,pcm_f64le,pcm_u8,pcm_alaw,pcm_mulaw
PARSERS=aac,mpegaudio,flac,opus,vorbis
FILTERS=abuffer,abuffersink,aformat,anull,aresample,atrim,asetpts

cd /src
tar -xzf "opus-$OPUS_VERSION.tar.gz"
(
  cd "opus-$OPUS_VERSION"
  ./configure --prefix=/opt/opus --disable-shared --enable-static --disable-doc --disable-extra-programs
  make -j"$(nproc)" install
)

tar -xJf "ffmpeg-$FFMPEG_VERSION.tar.xz"
cd "ffmpeg-$FFMPEG_VERSION"
PKG_CONFIG_PATH=/opt/opus/lib/pkgconfig ./configure \
  --prefix=/opt/ffmpeg \
  --pkg-config-flags=--static \
  --extra-ldflags=-static \
  --toolchain=hardened \
  --disable-everything \
  --disable-autodetect \
  --disable-network \
  --disable-doc \
  --disable-debug \
  --disable-ffplay \
  --disable-avdevice \
  --disable-swscale \
  --enable-protocol=file \
  --enable-demuxer="$DEMUXERS" \
  --enable-decoder="$DECODERS" \
  --enable-parser="$PARSERS" \
  --enable-filter="$FILTERS" \
  --enable-libopus \
  --enable-encoder=libopus \
  --enable-muxer=ogg
make -j"$(nproc)"
make install

# What the image must hand on with the programs: the licences, and where the exact source is.
install -D -m 644 COPYING.LGPLv2.1 /opt/licenses/ffmpeg/COPYING.LGPLv2.1
install -D -m 644 LICENSE.md /opt/licenses/ffmpeg/LICENSE.md
install -D -m 644 "../opus-$OPUS_VERSION/COPYING" /opt/licenses/opus/COPYING
{
  echo "ffmpeg $FFMPEG_VERSION: https://ffmpeg.org/releases/ffmpeg-$FFMPEG_VERSION.tar.xz"
  echo "opus $OPUS_VERSION: https://downloads.xiph.org/releases/opus/opus-$OPUS_VERSION.tar.gz"
  echo "Unchanged; built by infra/sandbox/build-ffmpeg.sh of https://github.com/toctive-com/dawwen with:"
  /opt/ffmpeg/bin/ffmpeg -hide_banner -buildconf
} > /opt/licenses/ffmpeg/SOURCE
# The build must not have grown a protocol or a GPL part.
if /opt/ffmpeg/bin/ffmpeg -hide_banner -protocols | tr -d ' ' | grep -Evx 'Supportedfileprotocols:|Input:|Output:|file|'; then
  echo 'ffmpeg has a protocol other than file' >&2
  exit 1
fi
/opt/ffmpeg/bin/ffmpeg -hide_banner -L | grep -q 'GNU Lesser General Public' || {
  echo 'ffmpeg is not LGPL' >&2
  exit 1
}
echo "ffmpeg $FFMPEG_VERSION built"
