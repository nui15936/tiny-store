// tiny-store 0.1.1 — a tiny, dependency-free UI state layer for
// plain browser pages. Single file, no build step.
// Four pieces: a central store + render registry, show/hide helpers,
// a polling registrar, and a fetch helper that discards stale
// responses and errors. The store holds in-memory UI state
// only, with no persistence or synchronization. Keep this file small
// (~120 lines max).
//
// Extracted from comfy-harness (public/ui.js); the store internals
// were enclosed in a single `tinyStore` namespace for publication.
// License: MIT — Copyright (c) 2026 nui15936

const tinyStore = (() => {
  "use strict";

  // --- Store + render registry ------------------------------------
  // onRender(key, fn): fn runs at once with the current value (if
  // any) and again on every setState that touches that key, so views
  // of the same state can never drift apart. Registering the same fn
  // twice for one key is a no-op. There is no unregister: this is
  // meant for long-lived views.
  const state = {};
  const renderers = {};
  function onRender(key, fn) {
    const set = renderers[key] || (renderers[key] = new Set());
    if (set.has(fn)) return;
    set.add(fn);
    if (key in state) fn(state[key]);
  }
  // Two passes: merge every key first, then run the renderers, so a
  // renderer reading another key via getState sees the new value.
  function setState(partial) {
    const keys = Object.keys(partial);
    for (const key of keys) state[key] = partial[key];
    for (const key of keys) {
      for (const fn of renderers[key] || []) fn(partial[key]);
    }
  }
  function getState(key) { return state[key]; }

  // --- Visibility helpers ------------------------------------------
  // New code uses these instead of writing style.display directly.
  // Inline display only; CSS-class based hiding is out of scope.
  function show(el, cond) { if (el) el.style.display = cond === false ? "none" : ""; }
  function hide(el) { show(el, false); }

  // --- Polling registrar --------------------------------------------
  // every(name, ms, fn): one timer per name; registering the same
  // name twice is a no-op (call stopEvery first to replace one).
  // All pollers pause while the document is hidden and resume with
  // an immediate run when it becomes visible again.
  const pollers = {};
  function every(name, ms, fn) {
    if (pollers[name]) return;
    pollers[name] = { ms, fn, timer: setInterval(fn, ms) };
  }
  function stopEvery(name) {
    if (!pollers[name]) return;
    clearInterval(pollers[name].timer);
    delete pollers[name];
  }
  document.addEventListener("visibilitychange", () => {
    for (const p of Object.values(pollers)) {
      clearInterval(p.timer);
      p.timer = document.hidden ? null : setInterval(p.fn, p.ms);
      if (!document.hidden) p.fn();
    }
  });

  // --- Fetch helper --------------------------------------------------
  // api(path, opts): JSON fetch only, HTTP errors raised.
  // api.latest(key, path): same, but a response — or an error — that
  // arrives after a newer call with the same key is discarded
  // (returns undefined), so a slow reply can never overwrite fresher
  // state. The request itself is not cancelled; callers must guard
  // against the undefined return.
  const apiSeq = {};
  async function api(path, opts) {
    const r = await fetch(path, opts);
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }
  api.latest = async function (key, path, opts) {
    const seq = (apiSeq[key] = (apiSeq[key] || 0) + 1);
    try {
      const data = await api(path, opts);
      return seq === apiSeq[key] ? data : undefined;
    } catch (e) {
      if (seq === apiSeq[key]) throw e;
      return undefined;
    }
  };

  return { onRender, setState, getState, show, hide, every, stopEvery, api };
})();

// Browser (plain <script>): use `tinyStore` (or destructure it:
// const { onRender, setState } = tinyStore). CommonJS / bundlers
// (and ESM via default-import interop): the same object is exported.
if (typeof module !== "undefined" && module.exports) module.exports = tinyStore;
globalThis.tinyStore = tinyStore;
