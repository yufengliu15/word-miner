#!/bin/sh
# Double-clickable installer (macOS Finder). Same as install.sh, but no typing:
# double-click this file, approve, done. Closes when you press a key.
cd "$(dirname "$0")"
sh ./install.sh
echo ""
echo "Press return to close this window."
read _
