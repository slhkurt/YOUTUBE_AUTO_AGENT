#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
CONFIG="$HOME/.config/youtube-auto-agent/.env"
PROJECT="$HOME/YOUTUBE_AUTO_AGENT"
if [ ! -f "$CONFIG" ]; then echo "Eksik ayar dosyası: $CONFIG"; exit 2; fi
set -a
source "$CONFIG"
set +a
cd "$PROJECT"
termux-wake-lock || true
trap "termux-wake-unlock || true" EXIT
git pull --ff-only origin main
npm install --omit=dev
node scripts/runner.mjs >> "$HOME/youtube-auto-agent.log" 2>&1
