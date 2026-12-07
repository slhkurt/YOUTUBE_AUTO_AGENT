#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v brew >/dev/null 2>&1; then
  echo "Homebrew bulunamadı. Önce https://brew.sh adresindeki kurulum yönergelerini izleyin."
  exit 1
fi

echo "Gerekli Mac araçları kuruluyor..."
brew list node >/dev/null 2>&1 || brew install node
brew list ffmpeg >/dev/null 2>&1 || brew install ffmpeg
brew list espeak-ng >/dev/null 2>&1 || brew install espeak-ng

echo "Node: $(node --version)"
echo "FFmpeg: $(ffmpeg -version | head -n 1)"
echo "eSpeak NG: $(espeak-ng --version | head -n 1)"

if [ ! -f .env.local ]; then
  printf "Uygulama adresi [https://youtube-auto-agent-slhkurt.vercel.app]: "
  read -r APP_URL
  APP_URL="${APP_URL:-https://youtube-auto-agent-slhkurt.vercel.app}"
  printf "Vercel'deki AUTOMATION_SECRET değerini girin (ekranda görünmez): "
  read -r -s AUTOMATION_SECRET
  echo
  if [ -z "$AUTOMATION_SECRET" ]; then
    echo "AUTOMATION_SECRET boş bırakılamaz."
    exit 1
  fi
  printf 'APP_BASE_URL="%s"\nAUTOMATION_SECRET="%s"\nFONT_PATH="/System/Library/Fonts/Supplemental/Arial Bold.ttf"\n' "$APP_URL" "$AUTOMATION_SECRET" > .env.local
  chmod 600 .env.local
  unset AUTOMATION_SECRET
else
  echo ".env.local zaten mevcut; üzerine yazılmadı."
fi

npm ci
echo
echo "Kurulum tamamlandı. İlk deneme için: npm run mac:run"
