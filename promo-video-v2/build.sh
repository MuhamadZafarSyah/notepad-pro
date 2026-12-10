#!/bin/sh
# Rebuild the film: sh build.sh   (needs the Lemo-Opuscar library with core + voice tiers, ffmpeg 7+; frames of the real app are in cap2/, see capture/README.md)
set -e
LIB=${LIB:-/root/lemo-opuscar}
export LIB
HERE=$(cd "$(dirname "$0")" && pwd)
PY="$LIB/.venv/bin/python"
cd "$LIB"
"$PY" core/audio/sampler.py --need "$HERE/score.py"
"$PY" core/tts/tts.py "$HERE/lines.json" "$HERE/vo"                   # English voice-over (Kokoro am_michael, offline)
mkdir -p "$HERE/out"
"$PY" "$HERE/score.py"
node core/render/events.mjs "$HERE"
node core/render/readcheck.mjs "$HERE"
"$PY" "$HERE/mix.py"
node core/render/video.mjs "$HERE" --fps 24 --workers 3 --out "$HERE/out/video.mp4"
sh core/render/mux.sh "$HERE/out/video.mp4" "$HERE/out/mix.wav" "$HERE/notepad-pro-2.0-promo.mp4" 24 0
"$PY" core/render/srt.py "$HERE/out/srt.json" "$HERE/subtitles_en.srt"
