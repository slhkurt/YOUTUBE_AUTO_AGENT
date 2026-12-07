#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
SCRIPT="$HOME/YOUTUBE_AUTO_AGENT/scripts/android-runner.sh"
chmod 700 "$SCRIPT"
termux-job-scheduler --script "$SCRIPT" --period-ms 43200000 --network unmetered --charging true --battery-not-low true --storage-not-low true --persisted true --job-id 117
termux-job-scheduler --pending
