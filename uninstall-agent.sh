#!/bin/bash
set -euo pipefail

PLIST="$HOME/Library/LaunchAgents/com.local.hooli-search.plist"
launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true
rm -f "$PLIST"
echo "Stopped and removed Hooli Search LaunchAgent."
