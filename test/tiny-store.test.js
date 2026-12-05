// tiny-store: behaviour tests, adapted from comfy-harness
// test/ui.test.js. The library is exercised two ways:
//   1. as a plain browser script, run in a vm sandbox with
//      DOM/fetch stubs (only the `tinyStore` namespace may leak), and
//   2. as a CommonJS module via require() (the export path).
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "tiny-store.js"), "utf8");

// Size cap carried over from the original spec: ~120 lines is the
// "building too much" sign.
assert.ok(src.split("\n").length <= 120, "tiny-store.js stays within the 120-line cap");

// Package metadata and license.
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
assert.strictEqual(pkg.name, "tiny-store");
assert.strictEqual(pkg.version, "0.1.0");
assert.strictEqual(pkg.license, "MIT");
assert.strictEqual(pkg.main, "tiny-store.js");
const license = fs.readFileSync(path.join(root, "LICENSE"), "utf8");
assert.ok(license.includes("MIT License"), "LICENSE is MIT");
assert.ok(license.includes("Copyright (c) 2026 nui15936"), "LICENSE copyright holder");

const API_KEYS = ["api", "every", "getState", "hide", "onRender", "setState", "show", "stopEvery"];

// --- 1. Browser-script path: run in a sandbox with stubs. ---
const listeners = {};
const sandbox = {
  console,
  setInterval: () => 1,
  clearInterval: () => {},
  document: { hidden: false, addEventListener: (ev, fn) => { listeners[ev] = fn; } },
  fetch: async () => ({ ok: true, json: async () => ({}) }),
};
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const ts = sandbox.tinyStore;
assert.ok(ts && typeof ts === "object", "tinyStore namespace is exposed (script path)");
assert.deepStrictEqual(Object.keys(ts).sort(), API_KEYS, "only the public API is exposed (script path)");
for (const name of API_KEYS) {
  assert.strictEqual(typeof ts[name], "function", name + " is defined (script path)");
}
// Internals must not leak: no raw store, no pollers, no api.seq,
// and none of the old bare globals.
assert.strictEqual(ts.uiStore, undefined, "uiStore is not exposed");
assert.strictEqual(ts.api.seq, undefined, "api.seq is not exposed");
for (const name of ["onRender", "setState", "getState", "uiStore", "uiPollers"]) {
  assert.strictEqual(sandbox[name], undefined, name + " does not leak as a bare global");
}
assert.strictEqual(typeof listeners.visibilitychange, "function", "visibilitychange listener registered");
const { onRender, setState, getState, show, hide, every, stopEvery, api } = ts;

(async () => {
  // Store + render registry: renderers fire on setState, and a
  // renderer registered after the fact replays the current value.
  const seen = [];
  onRender("status", (v) => seen.push(v));
  setState({ status: { comfy: "ok" } });
  setState({ other: 1 });
  assert.deepStrictEqual(seen, [{ comfy: "ok" }], "renderer fires only for its key");
  assert.deepStrictEqual(getState("status"), { comfy: "ok" });
  const replayed = [];
  onRender("status", (v) => replayed.push(v));
  assert.deepStrictEqual(replayed, [{ comfy: "ok" }], "late renderer replays current value");

  // setState is two-pass: a renderer for "a" reading getState("b")
  // during the same setState({a, b}) must see the NEW b.
  let bSeenByA;
  onRender("a", () => { bSeenByA = getState("b"); });
  setState({ a: 1, b: 2 });
  assert.strictEqual(bSeenByA, 2, "renderer sees the new value of a sibling key (two-pass setState)");

  // onRender: registering the same fn twice for one key runs it once.
  let dupCount = 0;
  const dupFn = () => { dupCount++; };
  onRender("dup", dupFn);
  onRender("dup", dupFn);
  setState({ dup: 1 });
  assert.strictEqual(dupCount, 1, "duplicate onRender registration runs only once");

  // show / hide.
  const el = { style: {} };
  show(el); assert.strictEqual(el.style.display, "");
  show(el, false); assert.strictEqual(el.style.display, "none");
  hide(el); assert.strictEqual(el.style.display, "none");
  show(el, true); assert.strictEqual(el.style.display, "");

  // Polling registrar: duplicate registration is a no-op.
  let ticks = 0;
  const timers = [];
  sandbox.setInterval = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  every("t", 5000, () => { ticks++; });
  every("t", 5000, () => { ticks += 100; });
  assert.strictEqual(timers.length, 1, "second every() with the same name is ignored");
  assert.strictEqual(timers[0].ms, 5000);
  timers[0].fn(); assert.strictEqual(ticks, 1);
  stopEvery("t");

  // api.latest: a slow earlier response is discarded once a newer
  // call with the same key has been made.
  const delays = { "/slow": 30, "/fast": 1 };
  sandbox.fetch = (p) => new Promise((res) => setTimeout(() => res({
    ok: true, json: async () => ({ path: p }),
  }), delays[p]));
  const slowP = api.latest("k", "/slow");
  const fastP = api.latest("k", "/fast");
  assert.deepStrictEqual(await fastP, { path: "/fast" }, "newer response passes through");
  assert.strictEqual(await slowP, undefined, "stale response is discarded");

  // api.latest: a stale request that ends in an error is discarded
  // the same way (undefined), while the newest request's own error
  // is still thrown.
  sandbox.fetch = (p) => new Promise((res, rej) => setTimeout(() => {
    if (p === "/slow-err") rej(new Error("network down"));
    else res({ ok: true, json: async () => ({ path: p }) });
  }, p === "/slow-err" ? 30 : 1));
  const staleErrP = api.latest("e", "/slow-err");
  const newerP = api.latest("e", "/fast");
  assert.deepStrictEqual(await newerP, { path: "/fast" }, "newer response passes through (error case)");
  assert.strictEqual(await staleErrP, undefined, "stale error is discarded as undefined");
  sandbox.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
  await assert.rejects(() => api.latest("e2", "/x"), /HTTP 503/, "newest request's error is thrown");

  // api(): HTTP errors are raised.
  await assert.rejects(() => api("/x"), /HTTP 503/);

  // --- 2. CommonJS path: require() with a document stub. ---
  global.document = { hidden: false, addEventListener: () => {} };
  const mod = require(path.join(root, "tiny-store.js"));
  assert.deepStrictEqual(Object.keys(mod).sort(), API_KEYS, "only the public API is exported (CJS path)");
  for (const name of API_KEYS) {
    assert.strictEqual(typeof mod[name], "function", name + " is exported (CJS path)");
  }
  assert.strictEqual(mod.uiStore, undefined, "uiStore is not exported (CJS path)");
  assert.strictEqual(mod.api.seq, undefined, "api.seq is not exported (CJS path)");
  const cjsSeen = [];
  mod.onRender("cjs", (v) => cjsSeen.push(v));
  mod.setState({ cjs: 42 });
  assert.deepStrictEqual(cjsSeen, [42], "CJS store + render registry works");
  assert.strictEqual(mod.getState("cjs"), 42);
  mod.stopEvery("never-registered"); // no-op, must not throw

  console.log("tiny-store.test.js: all assertions passed");
})().catch((e) => { console.error(e); process.exit(1); });
