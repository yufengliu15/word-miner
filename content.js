// Word Miner content script. Injected on demand (toolbar "Scan page").
// Walks text nodes, wraps segmented Han words in spans, renders the four
// states, and handles the hover-driven interaction model:
//
//   hover a word      it highlights (this is the "active" word)
//   press 1/2/3/4     set its state: 1 unknown · 2 marked · 3 known · 4 ignore
//   press Shift       info card: pinyin, definition, frequency, name/place flag
//   "Send to vault"   button in the info card — mines THAT word immediately
//
// Setting a state never touches the vault; only the send-to-vault button does.

(function () {
  "use strict";
  if (window.__wordMinerLoaded) {
    window.__wordMinerScan();
    return;
  }
  window.__wordMinerLoaded = true;

  const HAN_RE = /[㐀-䶿一-鿿豈-﫿]/;
  const STATE_NAMES = { 1: "unknown", 2: "learning", 3: "known", 4: "ignore" };
  let states = {}; // word -> {s, t}
  let offerNames = true;
  let hoverEl = null; // .wm-word currently under the cursor
  let card = null; // open info card element
  let cardEl = null; // the word span the card belongs to
  let cardData = null; // last looked-up data for the open card

  function classFor(word, properOnly) {
    const st = states[word];
    if (st) {
      if (st.s === 2) return "wm-learning";
      if (st.s === 3) return "wm-known";
      if (st.s === 4) return "wm-ignore";
    }
    if (properOnly && !offerNames) return "wm-ignore";
    return "wm-unknown";
  }

  function renderWord(el) {
    const hovered = el.classList.contains("wm-hover");
    el.className =
      "wm-word " +
      classFor(el.dataset.w, el.dataset.pr === "1") +
      (hovered ? " wm-hover" : "");
  }

  function renderAll(words) {
    const sel = words
      ? words.map((w) => `.wm-word[data-w="${CSS.escape(w)}"]`).join(",")
      : ".wm-word";
    if (!sel) return;
    document.querySelectorAll(sel).forEach(renderWord);
  }

  function collectNodes() {
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (!HAN_RE.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
          const p = node.parentElement;
          if (!p) return NodeFilter.FILTER_REJECT;
          if (
            p.closest(
              "script,style,noscript,textarea,input,select,[contenteditable],.wm-word,.wm-card"
            )
          )
            return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        },
      }
    );
    const nodes = [];
    let n;
    while ((n = walker.nextNode())) nodes.push(n);
    return nodes;
  }

  function wrapNode(node, tokens) {
    const frag = document.createDocumentFragment();
    for (const tok of tokens) {
      if (!tok.w) {
        frag.appendChild(document.createTextNode(tok.v));
        continue;
      }
      const span = document.createElement("span");
      span.textContent = tok.v;
      span.dataset.w = tok.v;
      if (tok.pr) span.dataset.pr = "1";
      renderWord(span);
      frag.appendChild(span);
    }
    node.parentNode.replaceChild(frag, node);
  }

  async function scan() {
    const store = await browser.storage.local.get([
      "states",
      "settings",
    ]);
    states = store.states || {};
    offerNames = store.settings ? store.settings.offerNames !== false : true;

    const nodes = collectNodes();
    const CHUNK = 400;
    for (let i = 0; i < nodes.length; i += CHUNK) {
      const batch = nodes.slice(i, i + CHUNK);
      const { results } = await browser.runtime.sendMessage({
        type: "segment",
        texts: batch.map((n) => n.nodeValue),
      });
      batch.forEach((node, k) => {
        if (node.parentNode) wrapNode(node, results[k]);
      });
    }
    await migrateStaleSpans();
  }
  window.__wordMinerScan = scan;

  // Spans wrapped by an older version of this script survive in the DOM across
  // extension reloads (re-scan skips inside .wm-word) and may carry a native
  // title tooltip from that version. Strip it; the card fetches its own data,
  // so nothing else needs backfilling.
  function migrateStaleSpans() {
    document
      .querySelectorAll(".wm-word[title]")
      .forEach((el) => el.removeAttribute("title"));
  }

  // ---------- hover tracking ----------

  document.addEventListener("mouseover", (e) => {
    const el = e.target.closest && e.target.closest(".wm-word");
    if (!el || el === hoverEl) return;
    if (hoverEl) hoverEl.classList.remove("wm-hover");
    hoverEl = el;
    hoverEl.classList.add("wm-hover");
  });

  document.addEventListener("mouseout", (e) => {
    if (!hoverEl) return;
    if (e.target.closest && e.target.closest(".wm-word") === hoverEl) {
      hoverEl.classList.remove("wm-hover");
      hoverEl = null;
    }
  });

  // ---------- info card (Shift) ----------

  function closeCard() {
    if (card) card.remove();
    card = null;
    cardEl = null;
    cardData = null;
  }

  function cardStateLabel(word) {
    return STATE_NAMES[states[word] ? states[word].s : 1];
  }

  function metaText(word, data) {
    const bits = [];
    if (data.band) {
      bits.push(
        data.topPct != null ? `${data.band} · top ${data.topPct}%` : data.band
      );
    }
    if (data.pr) bits.push("name/place");
    bits.push("state: " + cardStateLabel(word));
    return bits.join(" · ");
  }

  async function openCard(el) {
    closeCard();
    cardEl = el;
    const word = el.dataset.w;
    // Always fetch fresh: the dominant reading, every reading, and commonness.
    let data = {};
    try {
      const res = await browser.runtime.sendMessage({
        type: "lookup",
        words: [word],
      });
      data = (res && res.data && res.data[word]) || {};
    } catch (e) {
      /* background asleep; render what we can */
    }
    if (cardEl !== el) return; // user moved on while we awaited
    cardData = data;

    card = document.createElement("div");
    card.className = "wm-card";

    const head = document.createElement("div");
    head.className = "wm-card-head";
    const hw = document.createElement("span");
    hw.className = "wm-card-word";
    hw.textContent = word;
    head.appendChild(hw);
    if (data.p) {
      const py = document.createElement("span");
      py.className = "wm-card-pinyin";
      // both forms, as requested: diacritics with the tone-number form beside it
      py.textContent = data.pnum ? `${data.p} (${data.pnum})` : data.p;
      head.appendChild(py);
    }
    card.appendChild(head);

    const def = document.createElement("div");
    def.className = "wm-card-def";
    if (data.g) def.textContent = data.g;
    else if (data.parts) def.textContent = "expression, by parts:";
    else def.textContent = "(no CC-CEDICT entry)";
    card.appendChild(def);

    // Expression breakdown: each sub-word with its own reading and gloss.
    if (data.parts) {
      const box = document.createElement("div");
      box.className = "wm-card-parts";
      for (const p of data.parts) {
        const row = document.createElement("div");
        row.className = "wm-card-part";
        const hz = document.createElement("span");
        hz.className = "wm-card-part-hz";
        hz.textContent = p.w;
        row.appendChild(hz);
        const py = document.createElement("span");
        py.className = "wm-card-alt-py";
        py.textContent = " " + p.pinyin + (p.num ? ` (${p.num})` : "");
        row.appendChild(py);
        if (p.gloss) row.appendChild(document.createTextNode(" — " + p.gloss));
        box.appendChild(row);
      }
      card.appendChild(box);
    }

    // Other readings of a 多音字, so the dominant pick is never the whole story.
    const alts = (data.readings || []).filter((r) => r.num !== data.pnum);
    if (alts.length) {
      const altBox = document.createElement("div");
      altBox.className = "wm-card-alts";
      const lbl = document.createElement("div");
      lbl.className = "wm-card-alts-label";
      lbl.textContent = "also read";
      altBox.appendChild(lbl);
      for (const r of alts) {
        const row = document.createElement("div");
        row.className = "wm-card-alt";
        const ap = document.createElement("span");
        ap.className = "wm-card-alt-py";
        ap.textContent = r.num ? `${r.pinyin} (${r.num})` : r.pinyin;
        row.appendChild(ap);
        row.appendChild(document.createTextNode(" — " + r.gloss));
        altBox.appendChild(row);
      }
      card.appendChild(altBox);
    }

    const meta = document.createElement("div");
    meta.className = "wm-card-meta";
    meta.textContent = metaText(word, data);
    card.appendChild(meta);

    const btn = document.createElement("button");
    btn.className = "wm-card-btn";
    btn.addEventListener("click", async () => {
      if (btn.disabled) return;
      btn.dataset.acted = "1"; // keep this result; don't let syncMineButton reset it
      btn.disabled = true;
      btn.textContent = "Sending…";
      const res = await browser.runtime.sendMessage({ type: "mineWord", word });
      if (res.error) btn.textContent = "Save failed: " + res.error;
      else if (res.via === "plugin" || res.via === "native")
        btn.textContent = "Saved to vault ✓";
      else if (res.via === "download")
        btn.textContent = res.note
          ? "Downloaded (" + res.note + ")"
          : "Saved to Downloads ✓";
      else btn.textContent = "Save failed: no bridge";
    });
    card.appendChild(btn);
    syncMineButton(); // a word already in Learning shows a greyed, done button

    document.documentElement.appendChild(card);
    const r = el.getBoundingClientRect();
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    let left = Math.min(Math.max(8, r.left), window.innerWidth - cw - 8);
    let top = r.bottom + 6;
    if (top + ch > window.innerHeight - 8) top = r.top - ch - 6;
    card.style.left = left + "px";
    card.style.top = top + "px";
  }

  function refreshCard() {
    if (!card || !cardEl) return;
    const word = cardEl.dataset.w;
    const meta = card.querySelector(".wm-card-meta");
    if (meta && cardData) meta.textContent = metaText(word, cardData);
    syncMineButton();
  }

  // A word in the Learning state (2) is assumed already sent to the vault, so
  // its Send to vault button is greyed out. Skipped once the button has been
  // clicked this open, so the live send result isn't overwritten.
  function syncMineButton() {
    if (!card || !cardEl) return;
    const btn = card.querySelector(".wm-card-btn");
    if (!btn || btn.dataset.acted === "1") return;
    const learning = states[cardEl.dataset.w] && states[cardEl.dataset.w].s === 2;
    btn.disabled = !!learning;
    btn.textContent = learning ? "Saved to vault ✓" : "Send to vault";
  }

  // ---------- keys: 1/2/3/4 set state, Shift toggles the card ----------

  function setState(word, s) {
    if (s === 1) delete states[word];
    else states[word] = { s, t: new Date().toISOString() };
    browser.storage.local.set({ states });
    renderAll([word]);
    refreshCard();
  }

  document.addEventListener(
    "keydown",
    (e) => {
      const a = document.activeElement;
      if (
        a &&
        (a.tagName === "INPUT" ||
          a.tagName === "TEXTAREA" ||
          a.isContentEditable)
      )
        return;

      // the word the key applies to: the open card's word, else the hovered one
      const target = cardEl || hoverEl;

      if (e.key === "Shift" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (card && (!hoverEl || hoverEl === cardEl)) {
          closeCard(); // shift again on the same word closes
        } else if (hoverEl) {
          openCard(hoverEl);
        }
        return;
      }

      if (e.key === "Escape" && card) {
        closeCard();
        return;
      }

      if (!target) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (e.key >= "1" && e.key <= "4") {
        e.preventDefault();
        e.stopPropagation();
        setState(target.dataset.w, parseInt(e.key, 10));
      }
    },
    true
  );

  // click on a word = same as Shift (toggle its info card); click outside
  // the card closes it; scrolling closes it (stale position)
  document.addEventListener(
    "click",
    (e) => {
      const el = e.target.closest && e.target.closest(".wm-word");
      if (el) {
        e.preventDefault();
        e.stopPropagation();
        if (card && cardEl === el) closeCard();
        else openCard(el);
        return;
      }
      if (card && !card.contains(e.target)) closeCard();
    },
    true
  );
  document.addEventListener("scroll", closeCard, true);

  // React to mining (which sets a word to Learning) and edits from other tabs.
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.states) states = changes.states.newValue || {};
    if (changes.settings)
      offerNames = changes.settings.newValue
        ? changes.settings.newValue.offerNames !== false
        : true;
    renderAll();
    refreshCard();
  });

  scan();
})();
