"use strict";

const $ = (id) => document.getElementById(id);

function setStatus(text, isError) {
  $("status").textContent = text;
  $("status").className = isError ? "err" : "";
}

async function refreshCounts() {
  const { states } = await browser.storage.local.get("states");
  const vals = Object.values(states || {});
  // "Unknown Words" = the learning pile (state 2); "Known Words" = state 3
  $("learningCount").textContent = vals.filter((m) => m.s === 2).length;
  $("knownCount").textContent = vals.filter((m) => m.s === 3).length;
}

$("scan").addEventListener("click", async () => {
  try {
    const [tab] = await browser.tabs.query({
      active: true,
      currentWindow: true,
    });
    await browser.scripting.insertCSS({
      target: { tabId: tab.id },
      files: ["content.css"],
    });
    await browser.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"],
    });
    setStatus("Scanned. Click words on the page to mark them.");
  } catch (e) {
    setStatus("Can't scan this page: " + e.message, true);
  }
});

$("copy").addEventListener("click", async () => {
  const { text } = await browser.runtime.sendMessage({ type: "minedText" });
  await navigator.clipboard.writeText(text);
  setStatus("Full mined.txt copied. Paste over the file's contents.");
});

$("options").addEventListener("click", (e) => {
  e.preventDefault();
  browser.runtime.openOptionsPage();
});

refreshCounts();
browser.storage.onChanged.addListener(refreshCounts);
