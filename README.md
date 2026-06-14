# Word Miner 挖

Firefox extension that segments the Chinese text on any page, tracks which
words you know, and mines the ones you don't into `mined.txt` in your Obsidian
vault, where AnkiGen builds the deck.

Everything in the loop is deterministic: jieba's dictionary (frozen, bundled)
does segmentation, CC-CEDICT (frozen, bundled) does headword/pinyin lookup.
No LLM anywhere — the LLM only enters downstream when AnkiGen builds cards.

Wiki page: `Imagineer/_wiki/projects/word-miner/word-miner.md`.

## Install (Firefox, temporary add-on)

1. Open `about:debugging#/runtime/this-firefox`
2. "Load Temporary Add-on…" → pick `manifest.json` in this directory
3. Pin the Word Miner toolbar button

Temporary add-ons unload when Firefox quits; reload after restart.
(`browser.storage.local` state survives restarts because the manifest pins
the add-on id.)

## Use

1. Open a Chinese page, click the toolbar button → **Scan page for Chinese**
2. Words render by state:
   - **unknown** — red highlight (default)
   - **learning** — yellow (the words you're studying)
   - **known** — plain text
   - **ignore** — plain, slightly faded
3. Hover a word (it gets a blue ring — that's the active word), then press a
   number key to set its state:
   - `1` — unknown
   - `2` — learning
   - `3` — known
   - `4` — ignore
4. Press `shift` while hovering — or just `click` the word — for the info
   card: pinyin (tone marks + tone numbers), CC-CEDICT definition, commonness
   band, name/place flag, current state. For a 多音字 the dominant reading is
   shown with the other readings listed under "also read"; an expression with
   no dictionary entry is broken into its sub-words with per-part readings.
5. The info card's **Send to vault** button writes that word to `mined.txt`
   and sets it to **learning** (same state as pressing `2`) — there's no
   separate "in vault" state. `esc`, `shift` again, clicking elsewhere, or
   scrolling closes the card. The popup summarizes counts as **Unknown Words**
   (your learning pile) and **Known Words**.

## The bridge (how mined.txt reaches the vault)

A browser extension cannot write to an arbitrary path (Obsidian Web Clipper has
the same limit — it hands content to the Obsidian *app* via `obsidian://`, which
steals focus on every save). Word Miner offers a direct write instead, with a
zero-install fallback. Every "Send to vault" rewrites the *full* file (no append
API, so a full rewrite, which is also what makes it dedup-safe). The write is
tried in this order: **Obsidian plugin → native host → download.** Set up
whichever one you want; configure none and it just downloads.

- **Obsidian plugin (no terminal, any OS).** The `obsidian-plugin/` folder is a
  small Obsidian plugin that runs a `127.0.0.1` endpoint and writes the vault
  directly. Install it inside Obsidian (no terminal, no native host). The
  extension's **Obsidian plugin URL** defaults to `http://127.0.0.1:27123`, so
  once the plugin is enabled it just works — use the **Test** button in Options
  to confirm it's reachable. Obsidian must be running when you mine. If it
  isn't, the card says "Downloaded (Obsidian plugin not reachable)" so you know
  why it fell back. See `obsidian-plugin/README.md`. The most distributable
  path — a non-technical user never opens a terminal.

- **Native host (direct write, Obsidian-independent).** A tiny local program the
  extension talks to; it writes straight into the vault, silently, no Downloads
  file, Obsidian need not be open. Two one-time steps:

  1. Set **Vault mined.txt** (absolute path) in the extension's Options.
  2. Register the host, then reload the extension. Either run the script, or
     double-click `host/install.command` in Finder (no terminal typing):

     ```sh
     ./host/install.sh
     ```

  The vault path lives in the extension settings and rides along with every
  write, so `install.sh` takes no path — it just registers a Firefox native
  messaging host under `~/Library/Application Support/Mozilla/NativeMessagingHosts/`
  and resolves your `node` into a launcher. (`./host/install.sh /abs/mined.txt`
  hardcodes a path instead, if you prefer.) Uninstall by deleting
  `word_miner.json` there. See `host/word_miner_host.js`.

- **Download fallback (zero install).** If the host isn't installed, the write
  falls back to `~/Downloads/word-miner/mined.txt`. Symlink it into the vault
  once so AnkiGen sees it:

  ```sh
  ln -s ~/Downloads/word-miner/mined.txt \
        ~/Obsidian/Imagineer/_wiki/mining/mined.txt
  ```

  Disable Firefox's "Always ask where to save files" or it prompts each time.

- **Clipboard (last resort).** Popup → **Copy full mined.txt**, paste over the
  file in Obsidian.

## mined.txt format (the AnkiGen handoff)

One word per line, tab-separated:

```
hanzi<TAB>pinyin<TAB>definition
```

The definition is exactly what the card shows (the dominant reading's gloss, or
for an expression the per-part breakdown), so AnkiGen builds the card for the
sense you actually saw, with no 多音字 ambiguity. No provenance (url/timestamp):
AnkiGen doesn't need where the word came from. Pinyin is the tone-mark form of
the dominant reading; AnkiGen's Mandarin schema stays authoritative.

## Settings

- **Offer names** (default ON) — proper nouns (CC-CEDICT capitalized-pinyin
  entries) are offered for mining; OFF auto-ignores them. Numbers are always
  skipped.
- **Vault mined.txt** (absolute path) — where the native host writes, straight
  into the vault. The path travels with each write, so the host needs no config.
- **Fallback path** — Downloads-relative file used only when the host isn't
  installed.

## Development

```sh
node tools/build-dicts.js     # rebuild data/ from tools/ raw dictionaries
node test/segmenter.test.js   # segmentation + lookup guard tests
node test/pinyin.test.js      # tone-number <-> tone-mark conversion
node test/readings.test.js    # 22 polyphone dominant readings + expressions
```

`test/sample.html` is a local page covering the premortem's failure cases:
compound splits (科学家/摄影师/图书馆), particle welding (的/了), flexbox
layout survival, links, traditional characters, numerals.

### How a reading is chosen (deterministic, no LLM)

A 多音字 has several readings; the card shows the dominant one and lists the
rest. Dominant is decided by *usage*, not dictionary richness:

- single characters → Unihan `kMandarin` (the customary reading), e.g. 了 → le
- multi-character words → a phrase dictionary when the reading differs from the
  per-character default (银行 → yín háng, 了解 → liǎo jiě), otherwise composed
  from the single-character readings
- the gloss is the CC-CEDICT entry whose reading matches the dominant one

True per-sentence disambiguation needs context (an LLM) and is out of scope;
segmentation already supplies most of it (the rarer reading usually lives in a
compound the segmenter keeps whole), and showing every reading covers the rest.

Raw dictionaries (re-downloadable):
- jieba: https://raw.githubusercontent.com/fxsjy/jieba/master/jieba/dict.txt
- CC-CEDICT: https://www.mdbg.net/chinese/export/cedict/ (CC BY-SA 4.0)
- Unihan kMandarin: https://github.com/mozillazg/pinyin-data (`kMandarin.txt`)
- phrase pinyin: https://github.com/mozillazg/phrase-pinyin-data (`large_pinyin.txt`)
