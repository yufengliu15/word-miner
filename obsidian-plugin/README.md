# Word Miner Receiver (Obsidian plugin)

Lets the Word Miner browser extension write mined words **straight into your
vault**, with no native messaging host and no terminal. The plugin runs a tiny
`127.0.0.1` HTTP endpoint inside Obsidian; the extension POSTs the full
`mined.txt` to it and the plugin writes it through Obsidian's own API.

Trade-off vs the native host: **Obsidian must be running** when you mine (the
endpoint only exists while the app is open). In exchange you get a terminal-free,
OS-agnostic install.

## Install

No build step — it's plain `main.js`.

1. Copy this folder into your vault as
   `<vault>/.obsidian/plugins/word-miner-receiver/`
   (it must contain `manifest.json` and `main.js`). Or symlink it:

   ```sh
   ln -s "$PWD" "<vault>/.obsidian/plugins/word-miner-receiver"
   ```

2. In Obsidian: **Settings → Community plugins**, turn off Restricted mode if
   needed, then enable **Word Miner Receiver**.

3. In the plugin's settings, confirm the **port** (default `27123`), the
   **target file** (`_wiki/mining/mined.txt`), and optionally set a **token**.

4. In the browser extension's **Options**, set **Obsidian plugin URL** to
   `http://127.0.0.1:27123` (and the same token if you set one). Save, reload
   the extension.

Now **Send to vault** writes through the plugin. The extension falls back to the
native host, then a download, if the plugin isn't reachable.

## Security

- The server binds to `127.0.0.1` only (not reachable off-machine).
- The write path is fixed by the plugin's settings, never by the request, so a
  stray localhost POST can only overwrite that one file — no path traversal.
- Set a **token** if you want to require a shared secret on every write.

## How it writes

`app.vault.adapter.write(targetFile, text)` — the vault-aware API, so Obsidian's
file watchers see the change. Parent folders are created if missing. The
extension always sends the full file, so writes are idempotent and dedup-safe.
