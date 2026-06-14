#!/usr/bin/env node
// Pinyin converter tests. Tone placement (a/e/ou/last-vowel) and ü are the
// classic edge cases, so they are pinned explicitly. Run: node test/pinyin.test.js

const { toNumeric, toDiacritic } = require("../pinyin.js");

let failures = 0;
function eq(name, got, want) {
  if (got === want) {
    console.log(`  ok   ${name}`);
  } else {
    failures++;
    console.log(`  FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  }
}

console.log("numeric -> diacritic:");
const N2D = [
  ["shuo1", "shuō"],
  ["le5", "le"],
  ["liao3", "liǎo"],
  ["hao3", "hǎo"],   // a wins
  ["xue2", "xué"],   // e wins
  ["lou2", "lóu"],   // ou -> o
  ["jiu3", "jiǔ"],   // iu -> last vowel u
  ["gui4", "guì"],   // ui -> last vowel i
  ["niu2", "niú"],
  ["huang2", "huáng"],
  ["er2", "ér"],
  ["lu:4", "lǜ"],    // CC-CEDICT ü notation
  ["nu:3", "nǚ"],
  ["lv4", "lǜ"],     // v as ü
  ["zhong1", "zhōng"],
  ["yue4", "yuè"],
  ["a1", "ā"],
];
for (const [num, dia] of N2D) eq(`${num} -> ${dia}`, toDiacritic(num), dia);

console.log("diacritic -> numeric:");
const D2N = [
  ["shuō", "shuo1"],
  ["le", "le5"],
  ["liǎo", "liao3"],
  ["háng", "hang2"],
  ["yín", "yin2"],
  ["lǜ", "lu:4"],
  ["nǚ", "nu:3"],
  ["ér", "er2"],
  ["jiǔ", "jiu3"],
  ["guì", "gui4"],
];
for (const [dia, num] of D2N) eq(`${dia} -> ${num}`, toNumeric(dia), num);

console.log("multi-syllable:");
eq("yín háng -> yin2 hang2", toNumeric("yín háng"), "yin2 hang2");
eq("yin2 hang2 -> yín háng", toDiacritic("yin2 hang2"), "yín háng");
eq("shui4 jiao4 -> shuì jiào", toDiacritic("shui4 jiao4"), "shuì jiào");

console.log("round-trip (numeric -> diacritic -> numeric):");
// "v" normalises to CC-CEDICT's canonical "u:" form, so it is not expected
// to survive the round-trip unchanged.
for (const [num] of N2D) {
  const want = num.replace(/v/g, "u:");
  eq(`${num} round-trips`, toNumeric(toDiacritic(num)), want);
}

console.log("");
if (failures) {
  console.log(`${failures} failure(s)`);
  process.exit(1);
}
console.log("all pinyin tests passed");
