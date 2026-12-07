#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
pkg update -y
pkg install -y nodejs-lts git ffmpeg espeak-ng python
cd "$HOME"
if [ ! -d YOUTUBE_AUTO_AGENT ]; then git clone https://github.com/slhkurt/YOUTUBE_AUTO_AGENT.git; fi
cd "$HOME/YOUTUBE_AUTO_AGENT"
npm install
mkdir -p "$HOME/.config/youtube-auto-agent"
chmod 700 "$HOME/.config/youtube-auto-agent"
echo "Kurulum tamamlandı. Gizli ayar dosyası: $HOME/.config/youtube-auto-agent/.env"