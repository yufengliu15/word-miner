// Word Miner background (event page).
// Owns the dictionaries (lazy-loaded), segmentation requests from content
// scripts, and the mine sweep: marked words -> minedLog -> mined.txt download.
//
// Storage model (browser.storage.local):
//   states   { word: { s: 2|3|4, u: sourceUrl, t: isoTimestamp } }
//            absence of a key = state 1 (unknown). s2 marked-to-mine,
//            s3 known, s4 ignore.
//   minedLog [ { w, p, u, t } ]   canonical mined.txt content, append-only.
//   settings { offerNames: bool, downloadPath: string }

"use strict";

const DEFAULT_SETTINGS = {
  offerNames: true,
  // On by default so the Obsidian plugin "just works" once installed — no
  // extra config. If the plugin isn't running, this fails fast and falls back.
  serverUrl: "http://127.0.0.1:27123", // Obsidian plugin receiver
  serverToken: "", // optional shared secret matching the plugin
  vaultFile: "", // absolute path to mined.txt; the native host writes here
  downloadPath: "word-miner/mined.txt", // Downloads-relative fallback path
};

const seg = new WordMiner.Segmenter();
const dict = new WordMiner.Cedict();
const readings = new WordMiner.Readings();
const { toNumeric, toDiacritic } = WordMiner;
let loading = null;

function ensureDicts() {
  if (seg.ready && dict.ready && readings.ready) return Promise.resolve();
  if (!loading) {
    const load = (file, target) =>
      fetch(browser.runtime.getURL(file))
        .then((r) => r.text())
        .then((t) => target.load(t));
    loading = Promise.all([
      load("data/jieba.txt", seg),
      load("data/cedict.tsv", dict),
      load("data/readings.tsv", readings),
    ]).finally(() => {
      loading = null;
    });
  }
  return loading;
}

// Normalise a CC-CEDICT reading ("Bei3 jing1") to compare against an
// authoritative numeric reading ("bei3 jing1").
function normNum(p) {
  return p.toLowerCase().trim();
}

// The dominant reading of a word as { num, dia, gloss }. Reading comes from the
// readings authority (usage-ranked); gloss from the CC-CEDICT entry that
// matches that reading; both fall back to CC-CEDICT's own richest entry.
function primaryReading(word) {
  const list = dict.entries.get(word);
  const domNum = readings.dominant(word);
  if (list) {
    let entry = null;
    if (domNum) entry = list.find((e) => normNum(e.pinyin) === domNum);
    if (!entry) {
      const pool = list.every((e) => e.proper)
        ? list
        : list.filter((e) => !e.proper);
      entry = pool
        .slice()
        .sort((a, b) => b.senses - a.senses || a.pinyin.localeCompare(b.pinyin))[0];
    }
    const num = domNum || normNum(entry.pinyin);
    return { num, dia: toDiacritic(num), gloss: entry ? entry.gloss : "" };
  }
  if (domNum) return { num: domNum, dia: toDiacritic(domNum), gloss: "" };
  return { num: "", dia: "", gloss: "" };
}

// An expression with no CC-CEDICT entry (e.g. 吃了饭) is broken into the
// longest dictionary sub-words, each shown with its own reading and gloss.
function decompose(word) {
  const chars = [...word];
  const parts = [];
  let i = 0;
  while (i < chars.length) {
    let matched = null;
    for (let j = Math.min(chars.length, i + 4); j > i; j--) {
      const sub = chars.slice(i, j).join("");
      if (dict.has(sub)) {
        matched = sub;
        i = j;
        break;
      }
    }
    if (!matched) {
      matched = chars[i];
      i++;
    }
    const pr = primaryReading(matched);
    parts.push({ w: matched, num: pr.num, pinyin: pr.dia, gloss: pr.gloss });
  }
  return parts;
}

// Split a string into alternating non-Han / Han runs and tokenize.
// Token: { v: text, w: true|false (mineable word vs plain), pr }
// Spans only need the proper-noun flag to render the "Offer names" gate; the
// rich card data (readings, gloss, frequency) is fetched on demand via lookup,
// so it is always correct regardless of when the page was scanned.
function tokenize(text) {
  const tokens = [];
  const HAN_RUN = /[㐀-䶿一-鿿豈-﫿]+/g;
  let last = 0;
  let m;
  while ((m = HAN_RUN.exec(text)) !== null) {
    if (m.index > last) tokens.push({ v: text.slice(last, m.index), w: false });
    for (const word of seg.cut(m[0])) {
      if (WordMiner.NUMERAL_RE.test(word)) {
        tokens.push({ v: word, w: false }); // numbers: the only hard skip
        continue;
      }
      const entry = dict.get(word);
      tokens.push({ v: word, w: true, pr: entry ? entry.properOnly : false });
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) tokens.push({ v: text.slice(last), w: false });
  return tokens;
}

// Commonness band from jieba frequency. The raw count is meaningless on its
// own (higher = more frequent, but the scale is opaque), so it is reported as
// a percentile band: where this word sits among all ~349k dictionary words.
let sortedFreqs = null;
function buildRanks() {
  if (sortedFreqs) return;
  const arr = [];
  for (const f of seg.freq.values()) if (f > 0) arr.push(f);
  arr.sort((a, b) => a - b);
  sortedFreqs = arr;
}
function freqInfo(f) {
  if (!f || f <= 0) return { band: "rare", topPct: null }; // not in jieba list
  buildRanks();
  // number of dictionary words with frequency <= f (upper bound, ties included)
  let lo = 0;
  let hi = sortedFreqs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedFreqs[mid] <= f) lo = mid + 1;
    else hi = mid;
  }
  const n = sortedFreqs.length;
  const topPct = Math.max(0.01, ((n - lo) / n) * 100);
  let band;
  if (topPct <= 1) band = "very common";
  else if (topPct <= 5) band = "common";
  else if (topPct <= 20) band = "uncommon";
  else band = "rare";
  return { band, topPct: +topPct.toFixed(topPct < 1 ? 2 : 1) };
}

// Full card payload for one word:
//   p/pnum  dominant reading, diacritic + tone-number form
//   g       its gloss ("" for a decomposed expression)
//   readings  every reading (dominant first) as { pinyin, num, gloss }
//   parts   for an expression with no entry: per-sub-word breakdown, else null
//   pr      proper noun · band/topPct  commonness
function wordData(word) {
  const fi = freqInfo(seg.freq.get(word) || 0);
  const list = dict.entries.get(word);
  if (!list) {
    // no CC-CEDICT entry — treat as an expression and break it down
    const parts = decompose(word);
    const pnum = parts
      .map((p) => p.num)
      .filter(Boolean)
      .join(" ");
    return {
      p: pnum ? toDiacritic(pnum) : "",
      pnum,
      g: "",
      pr: false,
      readings: [],
      parts: parts.length > 1 ? parts : null,
      band: fi.band,
      topPct: fi.topPct,
    };
  }
  const properOnly = list.every((e) => e.proper);
  const prim = primaryReading(word);
  const seen = new Set([prim.num]);
  const readingList = [{ pinyin: prim.dia, num: prim.num, gloss: prim.gloss }];
  const pool = properOnly ? list : list.filter((e) => !e.proper);
  for (const e of pool.slice().sort((a, b) => b.senses - a.senses)) {
    const num = normNum(e.pinyin);
    if (seen.has(num)) continue;
    seen.add(num);
    readingList.push({ pinyin: toDiacritic(num), num, gloss: e.gloss });
  }
  return {
    p: prim.dia,
    pnum: prim.num,
    g: prim.gloss,
    pr: properOnly,
    readings: readingList,
    parts: null,
    band: fi.band,
    topPct: fi.topPct,
  };
}

async function getSettings() {
  const { settings } = await browser.storage.local.get("settings");
  return Object.assign({}, DEFAULT_SETTINGS, settings);
}

// mined.txt is the AnkiGen handoff. A header row, then one word per line,
// tab-separated: word, pronunciation, definition. No provenance (url/timestamp)
// — AnkiGen needs the exact sense, not where the word came from, so the
// definition (identical to the card) travels with the word and removes any
// polyphone ambiguity.
const MINED_HEADER = ["word", "pronunciation", "definition"].join("\t");
function minedFileText(minedLog) {
  const rows = minedLog.map((e) => [e.w, e.p || "", e.g || ""].join("\t"));
  return [MINED_HEADER, ...rows].join("\n") + "\n";
}

// The definition string exactly as the card shows it: the dominant gloss, or
// for a decomposed expression the per-part breakdown.
function definitionFor(d) {
  if (d.g) return d.g;
  if (d.parts) return d.parts.map((p) => `${p.w} ${p.gloss}`).join(" + ");
  return "";
}

// Write the full mined.txt to the vault. Prefers the native messaging host
// (direct vault write, no Downloads); falls back to the downloads API if the
// host isn't installed. Returns { via, error }.
async function writeBridge(minedLog) {
  const text = minedFileText(minedLog);
  const settings = await getSettings();

  // 1. Obsidian plugin receiver (localhost HTTP). No install, OS-agnostic, but
  // needs Obsidian running. Preferred when configured.
  let pluginNote = "";
  if (settings.serverUrl) {
    try {
      const r = await fetch(settings.serverUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, token: settings.serverToken || "" }),
      });
      if (r.ok) {
        const j = await r.json().catch(() => ({ ok: true }));
        if (j.ok !== false) return { via: "plugin", error: "", note: "" };
        // reachable but refused (e.g. bad token) — surface it, don't hide it
        return { via: "plugin", error: j.error || "plugin refused", note: "" };
      }
      pluginNote = "Obsidian plugin error " + r.status;
    } catch (e) {
      // not running / not installed / Obsidian closed — note it so the fallback
      // can explain why it downloaded instead of writing the vault
      pluginNote = "Obsidian plugin not reachable";
    }
  }

  // 2. native messaging host. Standalone (Obsidian need not be open).
  let nativeErr = null; // null = host not installed (silent, expected)
  try {
    // the vault path lives in the extension settings and rides along, so the
    // native host needs no per-user configuration
    const msg = settings.vaultFile
      ? { text, path: settings.vaultFile }
      : { text };
    const resp = await browser.runtime.sendNativeMessage("word_miner", msg);
    if (resp && resp.ok) return { via: "native", error: "" };
    nativeErr = (resp && resp.error) || "native host error"; // host failed
  } catch (e) {
    nativeErr = null;
  }
  // 3. download fallback (Downloads-folder file, symlinked into the vault)
  try {
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    await browser.downloads.download({
      url: URL.createObjectURL(blob),
      filename: settings.downloadPath,
      conflictAction: "overwrite",
      saveAs: false,
    });
    return { via: "download", error: nativeErr || "", note: pluginNote };
  } catch (e) {
    return { via: "none", error: nativeErr || e.message, note: pluginNote };
  }
}

// Per-word mining ("send to vault" in the info card): the word lands in
// minedLog (deduped) with its reading and definition, the word is set to the
// Learning state (2) — same as pressing 2, no separate "in vault" state — and
// the full mined.txt is rewritten to the vault immediately.
async function mineWord(word) {
  await ensureDicts();
  const store = await browser.storage.local.get(["states", "minedLog"]);
  const states = store.states || {};
  const minedLog = store.minedLog || [];

  if (!minedLog.some((e) => e.w === word)) {
    const d = wordData(word);
    minedLog.push({ w: word, p: d.p, g: definitionFor(d) });
  }
  states[word] = { s: 2, t: new Date().toISOString() }; // Learning
  await browser.storage.local.set({ states, minedLog });

  const res = await writeBridge(minedLog);
  return { total: minedLog.length, via: res.via, error: res.error, note: res.note };
}

browser.runtime.onMessage.addListener((msg) => {
  if (msg.type === "segment") {
    return ensureDicts().then(() => ({
      results: msg.texts.map(tokenize),
    }));
  }
  if (msg.type === "mineWord") {
    return mineWord(msg.word);
  }
  if (msg.type === "lookup") {
    // Full card data for a word (dominant reading, all readings, commonness).
    return ensureDicts().then(() => {
      const data = {};
      for (const word of msg.words) data[word] = wordData(word);
      return { data };
    });
  }
  if (msg.type === "minedText") {
    return browser.storage.local
      .get("minedLog")
      .then(({ minedLog }) => ({ text: minedFileText(minedLog || []) }));
  }
  return false;
});
