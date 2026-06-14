// Pinyin conversion between tone-number form (CC-CEDICT style: "shuo1",
// "lu:4", "le5") and tone-mark form ("shuō", "lǜ", "le"). Deterministic, no
// data — pure syllable rules. Used to (a) normalise readings so the
// authoritative reading can be matched against CC-CEDICT's gloss, and (b)
// display both forms in the card. ü is written "u:" in numeric form to match
// CC-CEDICT exactly.

(function (global) {
  "use strict";

  const MARKS = {
    a: "āáǎà",
    e: "ēéěè",
    i: "īíǐì",
    o: "ōóǒò",
    u: "ūúǔù",
    "ü": "ǖǘǚǜ",
  };
  // accented char -> [base, tone]
  const ACCENT = {};
  for (const base of Object.keys(MARKS)) {
    const row = MARKS[base];
    for (let t = 0; t < 4; t++) ACCENT[row[t]] = [base, t + 1];
  }

  // "shuō" -> "shuo1" · "lǜ" -> "lu:4" · "le" -> "le5" · "ér" -> "er2"
  function syllableToNumeric(syl) {
    syl = syl.toLowerCase();
    let tone = 5;
    let base = "";
    for (const ch of syl) {
      if (ACCENT[ch]) {
        const [b, t] = ACCENT[ch];
        tone = t;
        base += b;
      } else {
        base += ch;
      }
    }
    base = base.replace(/ü/g, "u:").replace(/v/g, "u:");
    return base + tone;
  }

  // "shuo1" -> "shuō" · "lu:4" -> "lǜ" · "le5"/"le" -> "le" · "lv4" -> "lǜ"
  function syllableToDiacritic(syl) {
    let s = syl.toLowerCase();
    const m = s.match(/^([a-z:]+?)([1-5])?$/);
    if (!m) return syl;
    let base = m[1].replace(/u:/g, "ü").replace(/v/g, "ü");
    const tone = m[2] ? parseInt(m[2], 10) : 5;
    if (tone === 5) return base;
    // tone placement: a, then e, then o-in-ou, else last vowel
    let idx = -1;
    if ((idx = base.indexOf("a")) >= 0) {
    } else if ((idx = base.indexOf("e")) >= 0) {
    } else if ((idx = base.indexOf("ou")) >= 0) {
      // mark the o
    } else {
      idx = -1;
      for (let i = 0; i < base.length; i++) {
        if ("aeiouü".includes(base[i])) idx = i;
      }
    }
    if (idx < 0) return base;
    const v = base[idx];
    const marked = MARKS[v] ? MARKS[v][tone - 1] : v;
    return base.slice(0, idx) + marked + base.slice(idx + 1);
  }

  function eachSyllable(pinyin, fn) {
    return pinyin
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map(fn)
      .join(" ");
  }

  const toNumeric = (p) => eachSyllable(p, syllableToNumeric);
  const toDiacritic = (p) => eachSyllable(p, syllableToDiacritic);

  const api = { toNumeric, toDiacritic, syllableToNumeric, syllableToDiacritic };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    global.WordMiner = Object.assign(global.WordMiner || {}, api);
  }
})(typeof self !== "undefined" ? self : this);
