#!/usr/bin/env bash
# Comprime un video de fondo (sin pérdida visible) y genera su poster.
# Uso: tools/add-bg-video.sh <video-entrada> <slug>
set -euo pipefail
if [ "$#" -lt 2 ]; then echo "Uso: $0 <video-entrada> <slug>"; exit 1; fi
IN="$1"; SLUG="$2"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUTDIR="$ROOT/assets/video"; mkdir -p "$OUTDIR"
OUT="$OUTDIR/$SLUG.mp4"; POSTER="$OUTDIR/$SLUG.jpg"

FILTER="scale='min(1920,iw)':-2"
ENC=(-i "$IN" -vf "$FILTER" -r 30 -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p -movflags +faststart -an "$OUT")

if [ -x "$HOME/seguridad/lowcpu" ]; then
  "$HOME/seguridad/lowcpu" ffmpeg -y "${ENC[@]}"
else
  ffmpeg -y "${ENC[@]}"
fi

ffmpeg -y -ss 1 -i "$OUT" -frames:v 1 -q:v 3 "$POSTER" 2>/dev/null \
  || ffmpeg -y -i "$OUT" -frames:v 1 -q:v 3 "$POSTER" 2>/dev/null

echo ""
echo "Listo:"
ls -lh "$OUT" "$POSTER"
echo ""
echo "Agregá esta línea dentro de BG_VIDEOS en src.html:"
echo "  {name:'$SLUG', src:'assets/video/$SLUG.mp4', poster:'assets/video/$SLUG.jpg'},"
