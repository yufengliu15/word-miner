"use strict";
// Word Miner Receiver — an Obsidian plugin that lets the Word Miner browser
// extension write mined words straight into the vault, with no native host and
// no terminal install. The plugin runs inside Obsidian (Electron + Node), so it
// has vault write access; it exposes a tiny HTTP endpoint on 127.0.0.1 that the
// extension POSTs the full mined.txt to. Obsidian must be running to receive.
//
// Plain CommonJS (no build step): drops straight into .obsidian/plugins/.

const { Plugin, PluginSettingTab, Setting, Notice, normalizePath } = require("obsidian");
const http = require("http");

const DEFAULT_SETTINGS = {
  port: 27123, // Local REST API uses 27124; stay clear of it
  file: "_wiki/mining/mined.txt",
  token: "", // optional shared secret; blank = open (localhost only)
};

module.exports = class WordMinerReceiver extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    this.addSettingTab(new WordMinerSettingTab(this.app, this));
    this.addCommand({
      id: "restart-receiver",
      name: "Restart receiver server",
      callback: () => this.restart(),
    });
    this.start();
  }

  onunload() {
    this.stop();
  }

  start() {
    this.stop();
    const server = http.createServer((req, res) => this.handle(req, res));
    server.on("error", (e) =>
      new Notice(`Word Miner receiver: ${e.message} (port ${this.settings.port})`)
    );
    server.listen(this.settings.port, "127.0.0.1");
    this.server = server;
  }

  stop() {
    if (this.server) {
      this.server.close();
      this.server = null;
    }
  }

  restart() {
    this.start();
    new Notice(`Word Miner receiver listening on 127.0.0.1:${this.settings.port}`);
  }

  handle(req, res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === "GET") {
      // health check the extension can ping
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: "word-miner" }));
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405);
      res.end();
      return;
    }
    let body = "";
    req.on("data", (c) => {
      body += c;
      if (body.length > 8000000) req.destroy(); // sanity guard
    });
    req.on("end", () => this.receive(body, res));
  }

  async receive(body, res) {
    try {
      const data = JSON.parse(body || "{}");
      if (this.settings.token && data.token !== this.settings.token) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "bad token" }));
        return;
      }
      // The path is fixed by plugin settings, never by the request, so a stray
      // localhost POST can only overwrite this one file (no path traversal).
      const file = normalizePath(this.settings.file);
      await this.ensureParent(file);
      await this.app.vault.adapter.write(
        file,
        typeof data.text === "string" ? data.text : ""
      );
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, file }));
    } catch (e) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: e.message }));
    }
  }

  async ensureParent(file) {
    const parts = file.split("/");
    parts.pop();
    let cur = "";
    for (const p of parts) {
      cur = cur ? cur + "/" + p : p;
      if (!(await this.app.vault.adapter.exists(cur))) {
        try {
          await this.app.vault.createFolder(cur);
        } catch (e) {
          /* created concurrently */
        }
      }
    }
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }
};

class WordMinerSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl)
      .setName("Port")
      .setDesc("Local port the browser extension posts to (127.0.0.1). Restart after changing.")
      .addText((t) =>
        t.setValue(String(this.plugin.settings.port)).onChange(async (v) => {
          const n = parseInt(v, 10);
          if (n > 0 && n < 65536) {
            this.plugin.settings.port = n;
            await this.plugin.saveSettings();
          }
        })
      );
    new Setting(containerEl)
      .setName("Target file")
      .setDesc("Vault-relative path the mined words are written to.")
      .addText((t) =>
        t.setValue(this.plugin.settings.file).onChange(async (v) => {
          this.plugin.settings.file = v.trim() || DEFAULT_SETTINGS.file;
          await this.plugin.saveSettings();
        })
      );
    new Setting(containerEl)
      .setName("Token (optional)")
      .setDesc("If set, the extension must send the same token. Blank = no auth (relies on localhost-only binding).")
      .addText((t) =>
        t.setValue(this.plugin.settings.token).onChange(async (v) => {
          this.plugin.settings.token = v.trim();
          await this.plugin.saveSettings();
        })
      );
    new Setting(containerEl)
      .setName("Restart server")
      .setDesc("Apply a port change.")
      .addButton((b) => b.setButtonText("Restart").onClick(() => this.plugin.restart()));
  }
}
