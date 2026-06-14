"use strict";

const DEFAULTS = {
  offerNames: true,
  serverUrl: "",
  serverToken: "",
  vaultFile: "",
  downloadPath: "word-miner/mined.txt",
};

async function load() {
  const { settings } = await browser.storage.local.get("settings");
  const s = Object.assign({}, DEFAULTS, settings);
  document.getElementById("offerNames").checked = s.offerNames;
  document.getElementById("serverUrl").value = s.serverUrl;
  document.getElementById("serverToken").value = s.serverToken;
  document.getElementById("vaultFile").value = s.vaultFile;
  document.getElementById("downloadPath").value = s.downloadPath;
}

document.getElementById("testServer").addEventListener("click", async () => {
  const url = document.getElementById("serverUrl").value.trim();
  const out = document.getElementById("testResult");
  if (!url) {
    out.textContent = "Enter the plugin URL first.";
    return;
  }
  out.textContent = "Testing " + url + " …";
  try {
    const r = await fetch(url, { method: "GET" });
    const j = await r.json().catch(() => ({}));
    out.textContent =
      r.ok && j.service === "word-miner"
        ? "Connected — Send to vault will write directly. (Obsidian is running, plugin enabled.)"
        : "Reachable but unexpected response. Is another app on this port?";
  } catch (e) {
    out.textContent =
      "Not reachable. Is Obsidian running with the Word Miner Receiver plugin enabled, on this port?";
  }
});

document.getElementById("save").addEventListener("click", async () => {
  const settings = {
    offerNames: document.getElementById("offerNames").checked,
    serverUrl: document.getElementById("serverUrl").value.trim(),
    serverToken: document.getElementById("serverToken").value.trim(),
    vaultFile: document.getElementById("vaultFile").value.trim(),
    downloadPath:
      document.getElementById("downloadPath").value.trim() ||
      DEFAULTS.downloadPath,
  };
  await browser.storage.local.set({ settings });
  document.getElementById("saved").textContent = "Saved.";
  setTimeout(() => (document.getElementById("saved").textContent = ""), 1500);
});

load();
