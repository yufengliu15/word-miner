#!/usr/bin/env node
// Dominant-reading + expression tests. Runs the REAL background lookup path
// (background.js wordData via the lookup message) against the shipped data.
//
// Ground truth for single chars is Unihan kMandarin (the customary reading);
// phrase cases prove context overrides a character's default; the expression
// case proves decomposition. Run: node test/readings.test.js

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
global.WordMiner = Object.assign(
  {},
  require("../segmenter.js"),
  require("../cedict.js"),
  require("../pinyin.js"),
  require("../readings.js")
);

let handler;
const sandbox = {
  WordMiner: global.WordMiner,
  browser: {
    runtime: {
      getURL: (p) => p,
      onMessage: { addListener: (fn) => (handler = fn) },
    },
    storage: { local: { get: async () => ({}), set: async () => {} } },
    downloads: { download: async () => 1 },
  },
  fetch: async (p) => ({ text: async () => fs.readFileSync(path.join(ROOT, p), "utf8") }),
  Blob: class {},
  URL: { createObjectURL: () => "blob:x" },
  console,
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, "background.js"), "utf8"), sandbox);

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${detail ? " -> " + detail : ""}`);
  }
}

async function lookup(word) {
  const { data } = await handler({ type: "lookup", words: [word] });
  return data[word];
}

(async () => {
  // single-char polyphones: expected dominant = Unihan kMandarin reading
  const SINGLE = {
    "了": "le5",
    "的": "de5",
    "说": "shuo1",
    "行": "xing2",
    "还": "hai2",
    "都": "dou1",
    "地": "de5",
    "得": "de2",
    "着": "zhe5",
    "过": "guo4",
    "中": "zhong1",
    "为": "wei4",
    "会": "hui4",
    "教": "jiao4",
    "乐": "le4",
    "长": "zhang3",
    "重": "zhong4",
    "几": "ji3",
    "数": "shu4",
    "弹": "dan4",
    "么": "me5",
    "没": "mei2",
  };
  console.log("single-char dominant readings (vs Unihan kMandarin):");
  for (const [w, want] of Object.entries(SINGLE)) {
    const d = await lookup(w);
    check(`${w} -> ${want}`, d.pnum === want, `${d.pnum} (${d.p})`);
  }

  console.log("phrase context overrides a character's default:");
  const PHRASE = {
    "银行": "yin2 hang2", // 行 háng not xíng
    "音乐": "yin1 yue4", // 乐 yuè not lè
    "睡觉": "shui4 jiao4", // 觉 jiào not jué
    "了解": "liao3 jie3", // 了 liǎo not le
    "重庆": "chong2 qing4", // 重 chóng not zhòng
  };
  for (const [w, want] of Object.entries(PHRASE)) {
    const d = await lookup(w);
    check(`${w} -> ${want}`, d.pnum === want, `${d.pnum} (${d.p})`);
  }

  console.log("dominant reading carries the right gloss:");
  const shuo = await lookup("说");
  check("说 gloss is speak-ish", /speak|say|talk/i.test(shuo.g), shuo.g);
  const le = await lookup("了");
  check("了 gloss is particle/marker", /particle|marker|completed/i.test(le.g), le.g);

  console.log("both pinyin forms present:");
  check("说 has diacritic shuō", shuo.p === "shuō", shuo.p);
  check("说 has number shuo1", shuo.pnum === "shuo1", shuo.pnum);

  console.log("alternates retained for a 多音字:");
  check(
    "说 lists shuì alternate",
    shuo.readings.some((r) => r.num === "shui4"),
    JSON.stringify(shuo.readings.map((r) => r.num))
  );

  console.log("expression decomposition (no CC-CEDICT entry):");
  const chi = await lookup("吃了饭");
  check("吃了饭 has no direct gloss", chi.g === "", JSON.stringify(chi.g));
  check(
    "吃了饭 breaks into 吃/了/饭",
    chi.parts && chi.parts.map((p) => p.w).join("/") === "吃/了/饭",
    chi.parts && JSON.stringify(chi.parts.map((p) => p.w))
  );
  check(
    "吃了饭 parts carry glosses",
    chi.parts && chi.parts.every((p) => p.gloss.length > 0),
    chi.parts && JSON.stringify(chi.parts.map((p) => p.gloss))
  );
  check(
    "吃了饭 composed reading is chī le fàn",
    chi.p === "chī le fàn",
    chi.p
  );

  console.log("");
  if (failures) {
    console.log(`${failures} failure(s)`);
    process.exit(1);
  }
  console.log("all reading tests passed");
})();
