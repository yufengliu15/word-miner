#!/usr/bin/env node
// Segmenter guard tests. The premortem's deck-poisoning failure mode is
// exactly these cases: 2+1 compound splits, particle welding, nondeterminism.
// Run: node test/segmenter.test.js

const fs = require("fs");
const path = require("path");
const { Segmenter, NUMERAL_RE } = require("../segmenter.js");
const { Cedict } = require("../cedict.js");

const seg = new Segmenter();
seg.load(fs.readFileSync(path.join(__dirname, "../data/jieba.txt"), "utf8"));
const dict = new Cedict();
dict.load(fs.readFileSync(path.join(__dirname, "../data/cedict.tsv"), "utf8"));

let failures = 0;
function check(name, cond, detail) {
  if (cond) {
    console.log(`  ok   ${name}`);
  } else {
    failures++;
    console.log(`  FAIL ${name} ${detail ? "-> " + detail : ""}`);
  }
}

function cutStr(text) {
  return seg.cut(text).join("/");
}

console.log("compound integrity (the 2+1 split failure):");
check("科学家 stays whole", seg.cut("科学家发现了新的行星").includes("科学家"), cutStr("科学家发现了新的行星"));
check("摄影师 stays whole", seg.cut("他是一名摄影师").includes("摄影师"), cutStr("他是一名摄影师"));
check("图书馆 stays whole", seg.cut("我在图书馆学习").includes("图书馆"), cutStr("我在图书馆学习"));

console.log("particle separation (the welding failure):");
check("的 not welded", seg.cut("新的行星").includes("的"), cutStr("新的行星"));
check("了 not welded", cutStr("下雨了") === "下雨/了", cutStr("下雨了"));
check("吃了饭 is a dict word, kept whole", seg.cut("我吃了饭").includes("吃了饭"), cutStr("我吃了饭"));

console.log("basic segmentation:");
check("我/喜欢/学习/中文", cutStr("我喜欢学习中文") === "我/喜欢/学习/中文", cutStr("我喜欢学习中文"));
check("北京 whole", seg.cut("北京是中国的首都").includes("北京"), cutStr("北京是中国的首都"));

console.log("determinism:");
const sample = "中国科学家在北京大学发表了关于人工智能的最新研究成果";
check("same text twice => identical", cutStr(sample) === cutStr(sample));

console.log("numeral skip:");
check("2026 is numeral", NUMERAL_RE.test("2026"));
check("三十 is numeral", NUMERAL_RE.test("三十"));
check("学习 is not numeral", !NUMERAL_RE.test("学习"));

console.log("cedict lookup:");
const xuexi = dict.get("学习");
check("学习 has pinyin", xuexi && /xue/i.test(xuexi.pinyin), JSON.stringify(xuexi));
check("学习 not proper-only", xuexi && !xuexi.properOnly);
const beijing = dict.get("北京");
check("北京 proper-only", beijing && beijing.properOnly, JSON.stringify(beijing));
check("traditional 學習 resolves", dict.has("學習"));

console.log("多音字 dominant-reading selection (the 说 bug):");
const shuo = dict.get("说");
check(
  "说 dominant reading is shuō, not shuì",
  shuo && /shuo/i.test(shuo.pinyin),
  shuo && shuo.pinyin
);
check(
  "说 dominant gloss is 'to speak…', not 'to persuade'",
  shuo && /speak|say|talk/i.test(shuo.gloss),
  shuo && shuo.gloss
);
check(
  "说 still surfaces the shuì reading as an alternate",
  shuo && shuo.readings.some((r) => /shui/i.test(r.pinyin)),
  shuo && JSON.stringify(shuo.readings.map((r) => r.pinyin))
);
check(
  "说 has at least two readings",
  shuo && shuo.readings.length >= 2,
  shuo && shuo.readings.length
);

console.log("");
if (failures) {
  console.log(`${failures} failure(s)`);
  process.exit(1);
}
console.log("all tests passed");
