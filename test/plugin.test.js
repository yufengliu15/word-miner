#!/usr/bin/env node
// Obsidian plugin tests. Loads the REAL obsidian-plugin/main.js with a stubbed
// `obsidian` module and a mock vault adapter, starts its HTTP receiver, and
// drives it over real HTTP the way the extension would.
// Run: node test/plugin.test.js

const path = require("path");
const Module = require("module");

// --- stub the `obsidian` module main.js requires ---
const noop = () => {};
class FakePlugin {
  constructor(app, manifest) {
    this.app = app;
    this.manifest = manifest;
  }
  addSettingTab() {}
  addCommand() {}
  async loadData() {
    return this._data || {};
  }
  async saveData(d) {
    this._data = d;
  }
}
class FakePluginSettingTab {
  constructor(app, plugin) {
    this.app = app;
    this.plugin = plugin;
  }
}
const obsidianStub = {
  Plugin: FakePlugin,
  PluginSettingTab: FakePluginSettingTab,
  Setting: class {},
  Notice: class {},
  normalizePath: (p) => p,
};
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "obsidian") return obsidianStub;
  return origLoad.apply(this, arguments);
};

const WordMinerReceiver = require("../obsidian-plugin/main.js");

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${detail ? " -> " + detail : ""}`);
  }
}

function makePlugin(settings) {
  let written = null;
  const app = {
    vault: {
      adapter: {
        write: async (p, d) => (written = { path: p, data: d }),
        exists: async () => true, // parent folders already there
      },
      createFolder: async () => {},
    },
  };
  const plugin = new WordMinerReceiver(app, {});
  plugin._data = settings;
  return { plugin, app, get written() { return written; }, _ref: () => written };
}

async function waitListening(server) {
  if (server.listening) return;
  await new Promise((res) => server.once("listening", res));
}

async function post(port, obj) {
  const r = await fetch(`http://127.0.0.1:${port}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(obj),
  });
  const body = await r.json().catch(() => ({}));
  return { status: r.status, body };
}

(async () => {
  // --- happy path: POST writes via the vault adapter ---
  console.log("receiver writes mined text to the vault adapter:");
  let ctx = makePlugin({ port: 27137, file: "_wiki/mining/mined.txt", token: "" });
  await ctx.plugin.onload();
  await waitListening(ctx.plugin.server);
  const port = ctx.plugin.server.address().port;
  const line = "说\tshuō\tto speak\n";
  const r1 = await post(port, { text: line });
  check("responds 200 ok", r1.status === 200 && r1.body.ok === true, JSON.stringify(r1));
  check("wrote to the configured file", ctx._ref() && ctx._ref().path === "_wiki/mining/mined.txt", JSON.stringify(ctx._ref()));
  check("wrote the exact bytes", ctx._ref() && ctx._ref().data === line, JSON.stringify(ctx._ref()));
  const health = await fetch(`http://127.0.0.1:${port}`).then((r) => r.json());
  check("GET health check ok", health.ok === true && health.service === "word-miner", JSON.stringify(health));
  ctx.plugin.onunload();

  // --- token enforcement ---
  console.log("token, when set, is enforced:");
  ctx = makePlugin({ port: 27138, file: "x.txt", token: "s3cret" });
  await ctx.plugin.onload();
  await waitListening(ctx.plugin.server);
  const port2 = ctx.plugin.server.address().port;
  const bad = await post(port2, { text: "nope", token: "wrong" });
  check("rejects wrong token with 401", bad.status === 401 && bad.body.ok === false, JSON.stringify(bad));
  check("did not write on bad token", ctx._ref() === null, JSON.stringify(ctx._ref()));
  const good = await post(port2, { text: "yes\n", token: "s3cret" });
  check("accepts correct token", good.status === 200 && good.body.ok === true, JSON.stringify(good));
  check("wrote on good token", ctx._ref() && ctx._ref().data === "yes\n", JSON.stringify(ctx._ref()));
  ctx.plugin.onunload();

  console.log("");
  if (failures) {
    console.log(`${failures} failure(s)`);
    process.exit(1);
  }
  console.log("all plugin tests passed");
})();
