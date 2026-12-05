# tiny-store

English: [README.en.md](README.en.md)

素のブラウザページ向けの、小さくて依存のないUI状態管理レイヤーです。

単一ファイル（`tiny-store.js`、101行）で、ビルド不要、依存なし。
すべてが直接DOMを叩く書き方だとずれてしまいがちな、次の4つを提供します：

- **ストア＋再描画レジストリ** — UIの状態を1か所に持ち、ビューはキーごとに購読して同じ値から再描画するので、ヘッダーのバッジとパネルで数が食い違うことがありません。
- **表示切替ヘルパー** — `style.display` をあちこちに書く代わりに使います。
- **ポーリング登録** — 名前ごとにタイマーは1つだけ、同名の再登録は何もしません。タブが非表示の間は全てのポーラーが止まります。
- **fetchヘルパー** — HTTPエラーを例外として投げるJSON fetchと、`api.latest()`。`api.latest()` は、同じキーでより新しい呼び出しがあった後に届いた応答（と古いエラー）を破棄するので、遅い応答が新しい状態を上書きすることはありません。

ストアは*表示用の写し*にすぎません。正本はサーバー側にあります。

公開されるのは単一の名前空間 `tinyStore` だけで、ストア本体などの内部状態は外から触れません。

元は [comfy-harness](https://github.com/nui15936/comfy-harness)
（`public/ui.js`）のために書かれたUI層から切り出したものです。

## ダウンロード／導入

[Releases](https://github.com/nui15936/tiny-store/releases)
から単一ファイル（最新リリースの `tiny-store.js`）を落として、
自分のページの隣に置き、自分のスクリプトより前に読み込んでください：

```html
<script src="/tiny-store.js"></script>
<script src="/app.js"></script>
```

読み込むとグローバルに `tinyStore` ができます。使う関数は分割代入で取り出すと、従来通り裸の関数名で書けます：

```js
const { onRender, setState, getState, show, hide, every, stopEvery, api } = tinyStore;
```

npmもバンドラーもビルドも不要です。（`package.json` はメタ情報のためだけに
含まれており、このパッケージはnpmには公開されていません。）

Node／バンドラーでは CommonJS モジュールとしても使えます。同じ名前空間
オブジェクトが export されます（ESM では default import が使えます）：

```js
const tinyStore = require("./tiny-store.js");
const { setState, onRender, api } = tinyStore;
// or: import tinyStore from "./tiny-store.js";
```

注意：ポーリング登録は読み込み時に `document` に触れるため、Nodeで使う場合は
ブラウザに近い環境（あるいはテストのように `document` のスタブ）がある前提です。

## API

公開APIは次の8つだけです（内部のストア本体やタイマー管理は公開されません）。

| 関数 | 説明 |
|---|---|
| `onRender(key, fn)` | `key` に対して `fn` を登録します。現在の値があればそれで即座に実行され、以後は `key` に触れる `setState` のたびに実行されます。同じ `fn` の二重登録は無視されます。 |
| `setState(partial)` | `partial` の全キーをストアへ反映してから、触れたキーの再描画関数を実行します（再描画関数が `getState` で別キーを読んでも新しい値が見えます）。 |
| `getState(key)` | `key` の現在の値（なければ `undefined`）。 |
| `show(el, cond)` | `el` を表示します。`cond === false` のときは隠します。要素が null でも安全です。 |
| `hide(el)` | `el` を隠します。 |
| `every(name, ms, fn)` | `name` の下で、`ms` ごとに `fn` をポーリング開始します。同名の再登録は何もしません。全てのポーラーはドキュメントが非表示の間は止まり、再び表示されると即座に実行されます。 |
| `stopEvery(name)` | `name` で登録されたポーラーを止めます。 |
| `api(path, opts)` | `fetch`＋JSON。OKでない応答では `Error("HTTP <status>")` を投げます。 |
| `api.latest(key, path, opts)` | `api` と同様ですが、同じ `key` でより新しい呼び出しがあった場合、古い応答も古いエラーも破棄され、この呼び出しは `undefined` を返します。最新の呼び出し自身のエラーはそのまま投げられます。 |

## 制約・前提

- **ブラウザ前提**です。`document`、`fetch`、タイマーを使います。Nodeで使う場合は `document` のスタブがある環境が前提です。
- **ストアは表示用の写し**にすぎません。正本はサーバー側に置いてください。
- **`setState` はトップレベルのキーの上書きのみ**です。ネストしたオブジェクトの部分更新や、同値のときのスキップはしません。
- **`onRender` に登録を解除する手段はありません。**長寿命なビュー（ページと一緒に生きる要素）向けの設計です。同じ関数の二重登録だけは自動で防ぎます。
- **`show`／`hide` はインラインの `display` 切替のみ**です。CSSクラスで隠す要素には効きません。
- **`every` は同名の再登録が何もしません。**ポーリング内容を変えたいときは、先に `stopEvery(name)` してください。
- **`api` はJSON専用**です。`api.latest` は通信自体をキャンセルせず、遅れて届いた応答や古いエラーを破棄して `undefined` を返します。呼び出し側で `undefined` のチェック（ガード）をしてください。

## 最小例

```html
<script src="/tiny-store.js"></script>
<script>
  const { onRender, setState, every, api } = tinyStore;
  const badge = document.getElementById("queue-badge");
  const panel = document.getElementById("queue-panel");

  // どちらのビューも同じ状態を読むので、食い違うことはありません。
  onRender("queue", (jobs) => { badge.textContent = jobs.length; });
  onRender("queue", (jobs) => { panel.textContent = jobs.length + " job(s) waiting"; });

  async function loadQueue() {
    const jobs = await api.latest("queue", "/api/jobs");
    if (jobs !== undefined) setState({ queue: jobs });
  }

  every("queue", 10000, loadQueue); // タブが非表示の間は止まります
  loadQueue();
</script>
```

## テスト

```sh
node test/tiny-store.test.js
```

## ライセンス

MIT — [LICENSE](LICENSE) を参照。Copyright (c) 2026 nui15936.
