#!/usr/bin/env node
// Converts raw dictionaries into the compact assets the extension ships.
//   tools/jieba-dict-raw.txt -> data/jieba.txt   ("word freq" lines, Han-only words)
//   tools/cedict.txt         -> data/cedict.tsv  ("simp\ttrad\tpinyin\tproper\tgloss" lines)
// Run: node tools/build-dicts.js

const fs = require("fs");
const path = require("path");
const { toNumeric } = require("../pinyin.js");

const ROOT = path.join(__dirname, "..");
const HAN = /^[㐀-䶿一-鿿豈-﫿]+$/;

// --- jieba ---
const jiebaRaw = fs.readFileSync(path.join(__dirname, "jieba-dict-raw.txt"), "utf8");
const jiebaOut = [];
for (const line of jiebaRaw.split("\n")) {
  const parts = line.trim().split(/\s+/);
  if (parts.length < 2) continue;
  const [word, freq] = parts;
  if (!HAN.test(word)) continue; // latin/mixed entries are useless for Han segmentation
  jiebaOut.push(word + " " + freq);
}
fs.writeFileSync(path.join(ROOT, "data", "jieba.txt"), jiebaOut.join("\n") + "\n");
console.log(`jieba: ${jiebaOut.length} entries`);

// --- CC-CEDICT ---
// Line format: TRAD SIMP [pin1 yin1] /def/def/.../
// Proper noun signal: any capitalized pinyin syllable.
const cedictRaw = fs.readFileSync(path.join(__dirname, "cedict.txt"), "utf8");
const cedictOut = [];
const LINE = /^(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+\/(.+)\/\s*$/;
for (const line of cedictRaw.split("\n")) {
  if (!line || line.startsWith("#")) continue;
  const m = LINE.exec(line);
  if (!m) continue;
  const [, trad, simp, pinyin, defs] = m;
  const proper = /(^|\s)[A-Z]/.test(pinyin) ? 1 : 0;
  // sense count = how rich this reading is; used to pick the dominant reading
  // of a 多音字 (polyphone) deterministically, instead of CC-CEDICT file order.
  const senseList = defs.split("/").filter(Boolean);
  const senses = senseList.length;
  let gloss = senseList.slice(0, 3).join("; ").replace(/\t/g, " ");
  if (gloss.length > 160) gloss = gloss.slice(0, 157) + "...";
  cedictOut.push([simp, trad, pinyin, senses, proper, gloss].join("\t"));
}
fs.writeFileSync(path.join(ROOT, "data", "cedict.tsv"), cedictOut.join("\n") + "\n");
console.log(`cedict: ${cedictOut.length} entries`);

// --- authoritative readings (the dominant 多音字 reading, by usage not by
// dictionary richness) ---
// Single chars: Unihan kMandarin (the customary reading). Phrases: only the
// ones whose reading is NOT just the per-character default are kept, so the
// extension can compose the common case itself and the asset stays small.
const kmRaw = fs.readFileSync(path.join(__dirname, "kMandarin.txt"), "utf8");
const charReading = new Map(); // single Han char -> numeric pinyin
for (const line of kmRaw.split("\n")) {
  const m = line.match(/^U\+([0-9A-Fa-f]+):\s*(\S+)/);
  if (!m) continue;
  const ch = String.fromCodePoint(parseInt(m[1], 16));
  charReading.set(ch, toNumeric(m[2])); // m[2] = first (customary) reading
}

const lpRaw = fs.readFileSync(path.join(__dirname, "large_pinyin.txt"), "utf8");
let overrides = 0;
const readingsOut = [];
for (const [ch, num] of charReading) readingsOut.push(ch + "\t" + num);
for (const line of lpRaw.split("\n")) {
  if (!line || line.startsWith("#")) continue;
  const ci = line.indexOf(":");
  if (ci < 0) continue;
  const word = line.slice(0, ci).trim();
  if ([...word].length < 2) continue;
  const numeric = toNumeric(line.slice(ci + 1).trim());
  // naive per-character compose; keep the phrase only if it differs
  let naive = "";
  let composable = true;
  for (const c of word) {
    const r = charReading.get(c);
    if (!r) {
      composable = false;
      break;
    }
    naive += (naive ? " " : "") + r;
  }
  if (composable && naive === numeric) continue; // redundant with composition
  readingsOut.push(word + "\t" + numeric);
  overrides++;
}
fs.writeFileSync(path.join(ROOT, "data", "readings.tsv"), readingsOut.join("\n") + "\n");
console.log(`readings: ${charReading.size} chars + ${overrides} phrase overrides`);
