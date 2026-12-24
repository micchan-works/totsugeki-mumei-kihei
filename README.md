# 突撃！無名騎兵

『無名騎士の一代記』外伝。騎兵部隊を率いて、AI どうしが戦い続ける戦場を駆け巡る無料ブラウザゲームです。
仕様は [SPEC.md](SPEC.md) が正です。

## 遊び方
- **`index.html` をブラウザで開くだけ**です（インストール・ビルド・通信は不要）。
- 画面の左側をドラッグして走ります（軽く＝並足／深く＝疾走）。疾走を続けると突撃します。
- 公開するには、GitHub の Settings → Pages で「Deploy from a branch」を選び、公開したいブランチの `/ (root)` を指定します。
  公開先は `https://micchan-works.github.io/totsugeki-mumei-kihei/` の想定です（X 投稿文にもこの URL が入ります）。

## 数字の調整
すべて [`js/config.js`](js/config.js) の `CONFIG` にあります（兵数・増援・指揮官・スコア・称号・突撃・槍オーラ・投稿文の URL など）。
`[仕様]` は SPEC.md の数字、`[決定]` は制作者の回答、`[仮]` は仮置きの数字です。

## ファイル
| 場所 | 中身 |
|---|---|
| `index.html` / `css/style.css` | 画面 |
| `js/config.js` | 調整数字 |
| `js/sim.js` | 合戦の計算（迎撃 → 突撃 → 通常攻撃の順に処理） |
| `js/score.js` | スコア・称号・X 投稿文 |
| `js/render.js` / `js/input.js` / `js/main.js` | 描画／仮想スティック／画面の流れ |
| `vendor/three.min.js` | Three.js 0.188.0（MIT。使う部品だけに絞って同梱） |
| `tests/` `tools/` | 確認用。ゲーム本体は使いません |

## 確認
- `npm test` … 突撃・槍オーラ・迎撃・出現スケジュール・スコア・投稿文の自動テスト（Node.js 22 以降）
- `npm run check:browser` … 実ブラウザでの通し確認（Playwright が必要）
- `npm run balance` … 模擬プレイヤーによる難しさの測定
- `index.html?debug` … 画面右下に fps・兵総数を表示（スマホ実機の fps 確認用）

Three.js を作り直す時：`npx esbuild tools/three-entry.js --bundle --minify --format=iife --global-name=THREE --legal-comments=inline --outfile=vendor/three.min.js`（`three@0.188.0` と `esbuild` を入れた環境で）
