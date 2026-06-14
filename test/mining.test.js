#!/usr/bin/env node
// Mining tests: (1) mined.txt carries hanzi + pinyin + definition and NO
// provenance, and the definition matches the card; (2) the native messaging
// host writes the bytes it is handed, with correct stdio framing.
// Run: node test/mining.test.js

const fs = require("fs");
const os = require("os");
const http = require("http");
const path = require("path");
const vm = require("vm");
const { spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
global.WordMiner = Object.assign(
  {},
  require("../segmenter.js"),
  require("../cedict.js"),
  require("../pinyin.js"),
  require("../readings.js")
);

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${detail ? " -> " + detail : ""}`);
  }
}

// --- stateful storage + native-host capture sandbox over the real background ---
const store = {};
let nativePayload = null;
let handler;
const sandbox = {
  WordMiner: global.WordMiner,
  browser: {
    runtime: {
      getURL: (p) => p,
      onMessage: { addListener: (fn) => (handler = fn) },
      sendNativeMessage: async (_name, msg) => {
        nativePayload = msg; // pretend the host is installed and succeeds
        return { ok: true, file: "/vault/mined.txt" };
      },
    },
    storage: {
      local: {
        get: async (keys) => {
          const out = {};
          (Array.isArray(keys) ? keys : [keys]).forEach((k) => {
            if (store[k] !== undefined) out[k] = store[k];
          });
          return out;
        },
        set: async (obj) => Object.assign(store, obj),
      },
    },
    downloads: { download: async () => 1 },
  },
  // dict files read from disk; http(s) URLs (the plugin POST) hit real fetch
  fetch: async (p, opts) =>
    /^https?:/.test(p)
      ? global.fetch(p, opts)
      : { text: async () => fs.readFileSync(path.join(ROOT, p), "utf8") },
  Blob: class {},
  URL: { createObjectURL: () => "blob:x" },
  console,
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, "background.js"), "utf8"), sandbox);

(async () => {
  // plugin tier defaults on; disable it for the native-host assertions so they
  // don't depend on whether something is listening on the default port
  store.settings = { serverUrl: "" };
  console.log("mined.txt format (header + word/pronunciation/definition, no provenance):");
  const r1 = await handler({ type: "mineWord", word: "说" });
  check("mine 说 went via native host", r1.via === "native", r1.via);
  const lines = nativePayload.text.trim().split("\n");
  check("first line is the header", lines[0] === "word\tpronunciation\tdefinition", lines[0]);
  const cols = lines[1].split("\t");
  check("three tab-separated columns", cols.length === 3, JSON.stringify(cols));
  check("col 1 is the word", cols[0] === "说", cols[0]);
  check("col 2 is the pronunciation", cols[1] === "shuō", cols[1]);
  check("col 3 is the definition", /speak|say|talk/i.test(cols[2]), cols[2]);
  check("no url/timestamp present", !/https?:|\d{4}-\d\d-\d\dT/.test(lines[1]), lines[1]);

  // definition equals what the card shows
  const { data } = await handler({ type: "lookup", words: ["说"] });
  check("definition matches the card gloss", cols[2] === data["说"].g, cols[2]);

  // mining sets the word to Learning (state 2), not a separate "in vault" state
  check(
    "mining set the word to Learning (state 2)",
    store.states["说"] && store.states["说"].s === 2,
    JSON.stringify(store.states["说"])
  );

  console.log("vault path from settings rides along to the native host:");
  store.settings = { serverUrl: "", vaultFile: "/abs/vault/_wiki/mining/mined.txt" };
  await handler({ type: "mineWord", word: "学习" });
  check(
    "native message carries settings.vaultFile as path",
    nativePayload.path === "/abs/vault/_wiki/mining/mined.txt",
    nativePayload.path
  );
  store.settings = { serverUrl: "" };

  console.log("plugin tier: posts mined.txt to the configured server URL:");
  let received = null;
  const srv = http.createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      received = JSON.parse(b || "{}");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  store.settings = {
    serverUrl: `http://127.0.0.1:${srv.address().port}`,
    serverToken: "tok",
  };
  const pr = await handler({ type: "mineWord", word: "电脑" });
  check("mine reported via plugin", pr.via === "plugin" && !pr.error, JSON.stringify(pr));
  check("server received the mined text", received && /电脑/.test(received.text), JSON.stringify(received));
  check("server received the token", received && received.token === "tok", received && received.token);
  srv.close();
  store.settings = { serverUrl: "" };

  console.log("expression mines with a composed definition:");
  await handler({ type: "mineWord", word: "吃了饭" });
  const exprLine = nativePayload.text.trim().split("\n").find((l) => l.startsWith("吃了饭"));
  const exprCols = exprLine.split("\t");
  check("expression reading is chī le fàn", exprCols[1] === "chī le fàn", exprCols[1]);
  check("expression definition lists parts", /吃.*饭/.test(exprCols[2]), exprCols[2]);

  console.log("dedup: re-mining does not duplicate:");
  const before = nativePayload.text.split("\n").filter((l) => l.startsWith("说")).length;
  await handler({ type: "mineWord", word: "说" });
  const after = nativePayload.text.split("\n").filter((l) => l.startsWith("说")).length;
  check("说 appears once after re-mine", before === 1 && after === 1, `${before}/${after}`);

  console.log("native host writes the bytes it is handed:");
  const tmp = path.join(os.tmpdir(), "wm-host-" + Date.now() + ".txt");
  fs.writeFileSync(path.join(ROOT, "host", "config.json"), JSON.stringify({ file: tmp }));
  const payload = Buffer.from(JSON.stringify({ text: "你好\tnǐ hǎo\thello\n" }), "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(payload.length, 0);
  const proc = spawnSync("node", [path.join(ROOT, "host", "word_miner_host.js")], {
    input: Buffer.concat([header, payload]),
  });
  const wrote = fs.existsSync(tmp) ? fs.readFileSync(tmp, "utf8") : "";
  check("host wrote the file", wrote === "你好\tnǐ hǎo\thello\n", JSON.stringify(wrote));
  // host replied ok over framed stdout
  const okReply = proc.stdout.length > 4 && /"ok":true/.test(proc.stdout.slice(4).toString("utf8"));
  check("host replied ok", okReply, proc.stdout.toString("utf8"));
  fs.writeFileSync(
    path.join(ROOT, "host", "config.json"),
    JSON.stringify({ file: "/Users/yufeng/Obsidian/Imagineer/_wiki/mining/mined.txt" }, null, 2) + "\n"
  );
  try { fs.unlinkSync(tmp); } catch (e) {}

  console.log("");
  if (failures) {
    console.log(`${failures} failure(s)`);
    process.exit(1);
  }
  console.log("all mining tests passed");
})();
