#!/bin/sh
# usage: tools/shot.sh <hash> <out.png> [width] [height] [query]
# Renders the built page (served from dist on :8766) in headless Edge with SwiftShader WebGL.
H="$1"; OUT="$2"; W="${3:-1400}"; HH="${4:-850}"; Q="${5:-}"
ABS="$(cd "$(dirname "$OUT")" && pwd)/$(basename "$OUT")"
EDGE="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
"$EDGE" --headless=new --use-angle=swiftshader --enable-unsafe-swiftshader --hide-scrollbars \
  --window-size=$W,$HH --virtual-time-budget=60000 \
  --screenshot="$(cygpath -w "$ABS")" "http://127.0.0.1:8766/index.html$Q#$H" >/dev/null 2>&1
ls -la "$ABS" | awk '{print $5, $NF}'
