#!/usr/bin/env bash
set -euo pipefail

FFMPEG="${FFMPEG:-/opt/freebuff/ffmpeg/bin/ffmpeg}"
if ! command -v "$FFMPEG" >/dev/null 2>&1; then
  FFMPEG="$(command -v ffmpeg || true)"
fi
if [[ -z "$FFMPEG" ]]; then
  echo "ffmpeg not found. Set FFMPEG=/path/to/ffmpeg." >&2
  exit 1
fi

SRC_DIR="${1:-public/audio/weapons}"
OUT_DIR="${2:-public/audio/weapons}"
mkdir -p "$OUT_DIR"

shopt -s nullglob
files=("$SRC_DIR"/*.wav)
if [[ ${#files[@]} -eq 0 ]]; then
  echo "No .wav files found in $SRC_DIR"
  exit 0
fi

for wav in "${files[@]}"; do
  base="$(basename "$wav" .wav)"
  "$FFMPEG" -y -hide_banner -loglevel error -i "$wav" \
    -c:a libopus -b:a 32k -vbr on -ac 1 -ar 48000 \
    "$OUT_DIR/${base}.webm"
  "$FFMPEG" -y -hide_banner -loglevel error -i "$wav" \
    -c:a libmp3lame -b:a 48k -ac 1 -ar 44100 \
    "$OUT_DIR/${base}.mp3"
  echo "Converted $base -> .webm + .mp3"
done
