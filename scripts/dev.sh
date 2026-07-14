#!/usr/bin/env bash
set -euo pipefail

export PATH="/home/fxzin/.local/node-v24.18.0-linux-x64/bin:$PATH"
cd "$(dirname "$0")/.."

NODE_OPTIONS="${NODE_OPTIONS:-} --conditions=react-server" npm run worker &
worker_pid=$!

cleanup() {
  kill "$worker_pid" 2>/dev/null || true
  wait "$worker_pid" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

npm run dev -- --hostname 127.0.0.1
