#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
version="${YT_DLP_VERSION:-2026.07.04}"
target=".clipflow-data/bin/yt-dlp"
temporary="${target}.part"

mkdir -p "$(dirname "$target")"
chmod 700 .clipflow-data .clipflow-data/bin
curl -L --fail --silent --show-error \
  "https://github.com/yt-dlp/yt-dlp/releases/download/${version}/yt-dlp" \
  -o "$temporary"
chmod 700 "$temporary"
mv "$temporary" "$target"
"$target" --version

