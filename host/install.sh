#!/bin/sh
# Registers the Word Miner native messaging host so "Send to vault" writes
# directly into your Obsidian vault (no Downloads file).
#
# The vault path lives in the EXTENSION's settings (Options -> "Vault
# mined.txt") and travels with each write, so this script needs no path.
#
# Usage:  ./host/install.sh                 # normal: path comes from settings
#         ./host/install.sh /abs/mined.txt  # optional hardcoded override
# Re-run any time. Uninstall: delete the manifest printed at the end.

set -e
DIR="$(cd "$(dirname "$0")" && pwd)"

NODE="$(command -v node || true)"
if [ -z "$NODE" ]; then
  echo "error: node not found in PATH" >&2
  exit 1
fi

# Optional hardcoded override; normally the extension setting supplies the path.
if [ -n "$1" ]; then
  printf '{\n  "file": "%s"\n}\n' "$1" > "$DIR/config.json"
else
  rm -f "$DIR/config.json"
fi

# Wrapper so Firefox launches the right node regardless of its PATH.
cat > "$DIR/run-host.sh" <<EOF
#!/bin/sh
exec "$NODE" "$DIR/word_miner_host.js"
EOF
chmod +x "$DIR/run-host.sh" "$DIR/word_miner_host.js"

# Native messaging manifest (Firefox, macOS location).
MANIFEST_DIR="$HOME/Library/Application Support/Mozilla/NativeMessagingHosts"
mkdir -p "$MANIFEST_DIR"
cat > "$MANIFEST_DIR/word_miner.json" <<EOF
{
  "name": "word_miner",
  "description": "Word Miner vault writer",
  "path": "$DIR/run-host.sh",
  "type": "stdio",
  "allowed_extensions": ["word-miner@yufeng"]
}
EOF

echo "Native host registered: $MANIFEST_DIR/word_miner.json"
echo "Set your vault's mined.txt path in the extension's Options, then reload"
echo "the extension in about:debugging."
