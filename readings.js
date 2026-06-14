// Authoritative dominant reading for a word, in CC-CEDICT numeric form.
//   - single chars and phrase overrides come straight from data/readings.tsv
//     (Unihan kMandarin + phrase-pinyin-data)
//   - any other multi-char word is composed from its single-character readings
// This is the "by usage" dominant reading, which is what fixes 了 -> le (the
// common particle) instead of liǎo (the richer-but-rarer dictionary entry).

(function (global) {
  "use strict";

  class Readings {
    constructor() {
      this.map = new Map(); // word -> numeric pinyin
      this.ready = false;
    }

    load(tsvText) {
      for (const line of tsvText.split("\n")) {
        if (!line) continue;
        const tab = line.indexOf("\t");
        if (tab < 1) continue;
        this.map.set(line.slice(0, tab), line.slice(tab + 1));
      }
      this.ready = true;
    }

    // Numeric dominant reading, or null if it can't be determined.
    dominant(word) {
      const direct = this.map.get(word);
      if (direct) return direct;
      const chars = [...word];
      if (chars.length < 2) return null;
      const parts = [];
      for (const c of chars) {
        const r = this.map.get(c);
        if (!r) return null; // non-Han or unknown char — give up, let CC-CEDICT decide
        parts.push(r);
      }
      return parts.join(" ");
    }
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { Readings };
  } else {
    global.WordMiner = Object.assign(global.WordMiner || {}, { Readings });
  }
})(typeof self !== "undefined" ? self : this);
