// Deterministic Chinese word segmenter: jieba's dictionary DAG + max-probability
// route algorithm (no HMM — out-of-vocabulary runs fall back to single chars).
// Same dict + same text => same segmentation, always. No model calls anywhere.
//
// Works as a plain browser global (WordMiner.Segmenter) and as a Node module.

(function (global) {
  "use strict";

  class Segmenter {
    constructor() {
      this.freq = new Map(); // word -> raw frequency
      this.prefixes = new Set(); // every proper prefix of every word
      this.logTotal = 0;
      this.ready = false;
    }

    // dictText: lines of "word freq"
    load(dictText) {
      let total = 0;
      const lines = dictText.split("\n");
      for (const line of lines) {
        if (!line) continue;
        const sp = line.indexOf(" ");
        if (sp < 1) continue;
        const word = line.slice(0, sp);
        const f = parseInt(line.slice(sp + 1), 10) || 1;
        this.freq.set(word, f);
        total += f;
        for (let k = 1; k < word.length; k++) {
          this.prefixes.add(word.slice(0, k));
        }
      }
      this.logTotal = Math.log(total);
      this.ready = true;
    }

    // Build the DAG: for each index i, the list of end indices j such that
    // text.slice(i, j) is a dictionary word (or the single-char fallback).
    _dag(text) {
      const n = text.length;
      const dag = new Array(n);
      for (let i = 0; i < n; i++) {
        const ends = [i + 1]; // single char always a node
        for (let j = i + 2; j <= n; j++) {
          const frag = text.slice(i, j);
          if (this.freq.has(frag)) ends.push(j);
          if (!this.prefixes.has(frag)) break;
        }
        dag[i] = ends;
      }
      return dag;
    }

    // Max-probability path, right to left.
    cut(text) {
      if (!this.ready) throw new Error("Segmenter dictionary not loaded");
      const n = text.length;
      if (n === 0) return [];
      const dag = this._dag(text);
      const route = new Array(n + 1);
      route[n] = { score: 0, next: -1 };
      for (let i = n - 1; i >= 0; i--) {
        let best = -Infinity;
        let bestJ = i + 1;
        for (const j of dag[i]) {
          const frag = text.slice(i, j);
          const f = this.freq.get(frag) || 1;
          const score = Math.log(f) - this.logTotal + route[j].score;
          if (score > best) {
            best = score;
            bestJ = j;
          }
        }
        route[i] = { score: best, next: bestJ };
      }
      const words = [];
      let i = 0;
      while (i < n) {
        const j = route[i].next;
        words.push(text.slice(i, j));
        i = j;
      }
      return words;
    }
  }

  // Han detection + numeral skip used by both background and tests.
  const HAN_RE = /[㐀-䶿一-鿿豈-﫿]/;
  const NUMERAL_RE = /^[0-9０-９〇零一二三四五六七八九十百千万亿兩两点·.,，]+$/;

  const api = { Segmenter, HAN_RE, NUMERAL_RE };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    global.WordMiner = Object.assign(global.WordMiner || {}, api);
  }
})(typeof self !== "undefined" ? self : this);
