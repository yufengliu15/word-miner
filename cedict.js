// CC-CEDICT lookup: headword check, pinyin hint, short gloss, proper-noun flag.
// Lookup only — segmentation boundaries come from segmenter.js (jieba dict).
// Indexed by both simplified and traditional forms.

(function (global) {
  "use strict";

  class Cedict {
    constructor() {
      this.entries = new Map(); // form -> [{pinyin, gloss, senses, proper}]
      this.ready = false;
    }

    // tsvText: lines of "simp\ttrad\tpinyin\tsenses\tproper\tgloss"
    load(tsvText) {
      for (const line of tsvText.split("\n")) {
        if (!line) continue;
        const [simp, trad, pinyin, senses, proper, gloss] = line.split("\t");
        const entry = {
          pinyin,
          gloss: gloss || "",
          senses: parseInt(senses, 10) || 1,
          proper: proper === "1",
        };
        this._add(simp, entry);
        if (trad !== simp) this._add(trad, entry);
      }
      this.ready = true;
    }

    _add(form, entry) {
      const list = this.entries.get(form);
      if (list) list.push(entry);
      else this.entries.set(form, [entry]);
    }

    has(word) {
      return this.entries.has(word);
    }

    // Aggregate view of a word.
    //   properOnly — every CC-CEDICT reading is a proper noun (the "Offer names" gate)
    //   pinyin/gloss — the DOMINANT reading, chosen deterministically: among the
    //     common (non-proper) readings, the one with the most senses. For a
    //     多音字 like 说 (shuì "persuade" vs shuō "speak; talk; ..."), the richer
    //     reading shuō wins, instead of whichever happened to come first in the
    //     dictionary file. Tie-break on pinyin so the result is stable.
    //   readings — every distinct reading, dominant first, for display so a
    //     polyphone is never silently reduced to one reading.
    get(word) {
      const list = this.entries.get(word);
      if (!list) return null;
      const properOnly = list.every((e) => e.proper);
      const pool = properOnly ? list : list.filter((e) => !e.proper);
      const ordered = pool
        .slice()
        .sort((a, b) => b.senses - a.senses || a.pinyin.localeCompare(b.pinyin));
      const seen = new Set();
      const readings = [];
      for (const e of ordered) {
        if (seen.has(e.pinyin)) continue; // collapse identical readings
        seen.add(e.pinyin);
        readings.push({ pinyin: e.pinyin, gloss: e.gloss });
      }
      return {
        pinyin: readings[0].pinyin,
        gloss: readings[0].gloss,
        properOnly,
        readings,
      };
    }
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { Cedict };
  } else {
    global.WordMiner = Object.assign(global.WordMiner || {}, { Cedict });
  }
})(typeof self !== "undefined" ? self : this);
