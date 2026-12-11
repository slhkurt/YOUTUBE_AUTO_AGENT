#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

echo "YouTube Auto Agent - Android / Termux kurulumu"
pkg update -y
pkg install -y nodejs-lts git ffmpeg python termux-api openssl-tool

NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "Node.js 22 veya üzeri gerekli. Mevcut: $(node --version)"
  exit 1
fi

cd "$HOME"
if [ ! -d YOUTUBE_AUTO_AGENT ]; then
  git clone https://github.com/slhkurt/YOUTUBE_AUTO_AGENT.git
else
  cd "$HOME/YOUTUBE_AUTO_AGENT"
  git pull --ff-only origin main
fi
cd "$HOME/YOUTUBE_AUTO_AGENT"
npm install --omit=dev
python -m pip install --upgrade edge-tts

CONFIG_DIR="$HOME/.config/youtube-auto-agent"
CONFIG="$CONFIG_DIR/.env"
mkdir -p "$CONFIG_DIR"
chmod 700 "$CONFIG_DIR"

if [ ! -f "$CONFIG" ]; then
  printf "Uygulama adresi [https://youtube-auto-agent-slhkurt.vercel.app]: "
  read -r APP_URL
  APP_URL="${APP_URL:-https://youtube-auto-agent-slhkurt.vercel.app}"
  printf "Vercel AUTOMATION_SECRET değerini girin (giriş gizlidir): "
  read -r -s AUTOMATION_SECRET
  echo
  if [ -z "$AUTOMATION_SECRET" ]; then
    echo "AUTOMATION_SECRET boş olamaz."
    exit 1
  fi
  {
    printf 'APP_BASE_URL="%s"\n' "$APP_URL"
    printf 'AUTOMATION_SECRET="%s"\n' "$AUTOMATION_SECRET"
    printf 'FONT_PATH="/system/fonts/Roboto-Bold.ttf"\n'
  } > "$CONFIG"
  chmod 600 "$CONFIG"
  unset AUTOMATION_SECRET
else
  echo "Mevcut gizli ayar dosyası korundu: $CONFIG"
fi

chmod 700 scripts/android-runner.sh scripts/android-schedule.sh
echo
echo "Kurulum tamamlandı."
echo "Node: $(node --version)"
echo "FFmpeg: $(ffmpeg -version | head -n 1)"
python -m edge_tts --version
echo
echo "İlk test için şu komutu çalıştır:"
echo "bash ~/YOUTUBE_AUTO_AGENT/scripts/android-runner.sh"
echo "Zamanlanmış çalıştırmayı henüz açmadık; önce tek seferlik testi doğrulayacağız."
