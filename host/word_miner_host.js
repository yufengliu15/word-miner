#!/usr/bin/env node
// Word Miner native messaging host. Lets the extension write mined.txt
// straight into the Obsidian vault, with no Downloads file in between.
//
// Firefox speaks the native messaging protocol over stdio: each message is a
// 4-byte little-endian length followed by that many UTF-8 JSON bytes. We read
// { text } and overwrite the configured vault file (full rewrite = dedup-safe,
// matching how the extension maintains the file). The target path is read from
// host/config.json, written by install.sh. Nothing else may go to stdout.

"use strict";
const fs = require("fs");
const path = require("path");

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, "config.json"), "utf8"));
  } catch (e) {
    return {};
  }
}

function send(obj) {
  const body = Buffer.from(JSON.stringify(obj), "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  process.stdout.write(header);
  process.stdout.write(body);
}

function handle(msg) {
  try {
    const file = (msg && msg.path) || readConfig().file;
    if (!file)
      throw new Error("no target file: set the vault path in Word Miner's Options");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, (msg && msg.text) || "", "utf8");
    send({ ok: true, file });
  } catch (e) {
    send({ ok: false, error: e.message });
  }
}

let buf = Buffer.alloc(0);
process.stdin.on("data", (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (buf.length >= 4) {
    const len = buf.readUInt32LE(0);
    if (buf.length < 4 + len) break;
    const msg = JSON.parse(buf.slice(4, 4 + len).toString("utf8"));
    buf = buf.slice(4 + len);
    handle(msg);
  }
});
