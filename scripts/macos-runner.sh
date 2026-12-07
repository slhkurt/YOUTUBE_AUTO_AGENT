#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [ ! -f .env.local ]; then
  echo ".env.local bulunamadı. Önce bash scripts/macos-install.sh komutunu çalıştırın."
  exit 1
fi
node --env-file=.env.local scripts/runner.mjs
