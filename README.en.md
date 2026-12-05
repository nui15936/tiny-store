# tiny-store

> The canonical version of this document is the Japanese [README.md](README.md). This English version is a translation.

A tiny, dependency-free UI state layer for plain browser pages.

One file (`tiny-store.js`, 101 lines), no build step, no dependencies.
It gives a small page the four things that usually drift apart when
everything pokes the DOM directly:

- **Store + render registry** — one place holds the UI state; views
  subscribe per key and re-render from the same value, so a header
  badge and a panel can never disagree.
- **Show/hide helpers** — instead of writing `style.display` everywhere.
- **Polling registrar** — one timer per name, duplicates are a no-op,
  and all pollers pause while the tab is hidden.
- **Fetch helper** — JSON fetch with HTTP errors raised, plus
  `api.latest()`, which discards a response (or a stale error) that
  arrives after a newer call with the same key, so a slow reply can
  never overwrite fresher state.

The store is a *display copy only* — your server stays the source of
truth.

Only a single namespace, `tinyStore`, is exposed; the store itself
and the other internals cannot be touched from outside.

Extracted from the UI layer originally written for
[comfy-harness](https://github.com/nui15936/comfy-harness)
(`public/ui.js`).

## Download / install

Grab the single file from
[Releases](https://github.com/nui15936/tiny-store/releases)
(`tiny-store.js` from the latest release), put it next to your page,
and load it before your own script:

```html
<script src="/tiny-store.js"></script>
<script src="/app.js"></script>
```

Loading it creates a single global, `tinyStore`. Destructure the
functions you use and you can keep calling them by their bare names:

```js
const { onRender, setState, getState, show, hide, every, stopEvery, api } = tinyStore;
```

No npm, no bundler, no build. (A `package.json` is included for
metadata only; the package is not published to npm.)

In Node / bundlers it also works as a CommonJS module — the same
namespace object is exported (ESM can use the default import):

```js
const tinyStore = require("./tiny-store.js");
const { setState, onRender, api } = tinyStore;
// or: import tinyStore from "./tiny-store.js";
```

Note: the polling registrar touches `document` at load time, so in
Node it expects to run in a browser-like environment (or with a
`document` stub, as in the tests).

## API

The public API is just these eight functions (the raw store, the
renderers, and the timer bookkeeping are not exposed):

| Function | What it does |
|---|---|
| `onRender(key, fn)` | Register `fn` for `key`. Runs immediately with the current value if one exists, then on every `setState` that touches `key`. Registering the same `fn` twice is ignored. |
| `setState(partial)` | Merge every key of `partial` into the store first, then run the renderers of the touched keys (so a renderer reading another key via `getState` sees the new value). |
| `getState(key)` | Current value for `key` (or `undefined`). |
| `show(el, cond)` | Show `el`; hide it when `cond === false`. Safe with a null element. |
| `hide(el)` | Hide `el`. |
| `every(name, ms, fn)` | Start polling `fn` every `ms` under `name`. Registering the same name twice is a no-op. All pollers pause while the document is hidden and run immediately when it becomes visible again. |
| `stopEvery(name)` | Stop the poller registered under `name`. |
| `api(path, opts)` | `fetch` + JSON. Throws `Error("HTTP <status>")` on non-OK responses. |
| `api.latest(key, path, opts)` | Like `api`, but if a newer call with the same `key` was made, the stale response and stale errors are discarded and the call returns `undefined`. The newest call's own error is still thrown. |

## Constraints

- **Browser-first.** It uses `document`, `fetch`, and timers. In Node it expects an environment with a `document` stub.
- **The store is a display copy only.** Keep the source of truth on your server.
- **`setState` overwrites top-level keys only.** No partial updates of nested objects, and no skipping when the value is unchanged.
- **`onRender` has no unregister.** It is designed for long-lived views that live as long as the page. (Duplicate registration of the same function is prevented automatically.)
- **`show` / `hide` only switch the inline `display`.** They do not affect elements hidden via CSS classes.
- **`every` ignores re-registration under the same name.** Call `stopEvery(name)` first if you want to replace a poller.
- **`api` is JSON only.** `api.latest` does not cancel the request itself; it discards late responses and stale errors and returns `undefined`, so callers must guard against `undefined`.

## Minimal example

```html
<script src="/tiny-store.js"></script>
<script>
  const { onRender, setState, every, api } = tinyStore;
  const badge = document.getElementById("queue-badge");
  const panel = document.getElementById("queue-panel");

  // Both views read the same state, so they cannot drift apart.
  onRender("queue", (jobs) => { badge.textContent = jobs.length; });
  onRender("queue", (jobs) => { panel.textContent = jobs.length + " job(s) waiting"; });

  async function loadQueue() {
    const jobs = await api.latest("queue", "/api/jobs");
    if (jobs !== undefined) setState({ queue: jobs });
  }

  every("queue", 10000, loadQueue); // pauses while the tab is hidden
  loadQueue();
</script>
```

## Tests

```sh
node test/tiny-store.test.js
```

## License

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 nui15936.
