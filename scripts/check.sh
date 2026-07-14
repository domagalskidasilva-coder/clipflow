#!/usr/bin/env bash
set -euo pipefail

export PATH="/home/fxzin/.local/node-v24.18.0-linux-x64/bin:$PATH"
cd "$(dirname "$0")/.."
npm run lint
npm run test
npm run build
