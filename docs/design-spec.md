# フリマ利益・売価逆算シミュレーター 画面仕様・システム設計書

- **公開URL:** `https://minato-works-lab.github.io/furima-profit-calc/`
- **公式ポータル:** [Minato Works](https://minato-works-lab.github.io/)（[プライバシーポリシー](https://minato-works-lab.github.io/privacy.html)）
- **連携ツール:** [フリマ送料 最安シミュレーター](https://minato-works-lab.github.io/furima-shipping-calc/) / [フリマ出品文・取引メッセージ作成](https://minato-works-lab.github.io/furima-template-maker/)
- **最終更新:** 2026年12月14日

---

## 1. 概要と目的

メルカリ・楽天ラクマ・Yahoo!フリマの3大フリマアプリにおける「販売価格からの手取り利益算出（順算）」および「目標手取りからの必要出品価格逆算（逆算）」を一括比較できる完全静的シミュレーター。第1弾（送料最安シミュレーター）から URL パラメータで配送条件を引き継ぐことで、出品時の送料判定から値付けまでを一貫支援する。

---

## 2. ディレクトリ構成と責務

```text
furima-profit-calc/
├── .gitignore
├── index.html                  # セマンティックHTML、メタ/OGP、JSON-LD、FAQ、PR、追従サマリーバー
├── assets/
│   ├── css/styles.css          # 第1弾と統一したブルー×スレートUI＋スマホ下部追従バー
│   └── js/app.js               # 順算/逆算計算エンジン、URL読込、入力支援、UI制御
├── data/
│   ├── fee-rules.js            # 手数料ルール・同期済み配送プリセット（window.FURIMA_PROFIT_DATA）
│   └── affiliate-items.json    # 定番梱包グッズ情報（第1弾共通）
├── favicon.svg                 # SVGファビコン
├── og-image.png                # 1200×630px OGPカード画像
├── robots.txt                  # クローラー制御
├── sitemap.xml                 # サイトマップ
└── tests/
    ├── data-integrity.test.js  # 手数料スキーマ・第1弾送料同期・制約・SEOテスト
    └── calculator.test.js      # 3社手数料・順算/逆算・端数・UX改善機能統合テスト
```

---

## 3. データ設計（`data/fee-rules.js`）

`Object.freeze` された `window.FURIMA_PROFIT_DATA` として公開し、UI・計算ロジックと分離している。

- **定数:** `MIN_LISTING_PRICE = 300`（最低出品価格）、`MAX_PRICE = 9999999`
- **楽天ラクマ6段階手数料（`RAKUMA_TIERS`）：**
  - `10%`（初期・基準未満）
  - `9%`（4回以上かつ5,000円以上）
  - `8%`（6回以上かつ10,000円以上）
  - `7%`（8回以上かつ30,000円以上）
  - `6%`（10回以上かつ50,000円以上）
  - `4.5%`（10回以上かつ100,000円以上）
- **配送プリセット（`SHIPPING_PRESETS`）：**
  - `post_mini`, `nekopos`, `post_seal`, `yuplus`, `compact`, `tak60`, `tak80`, `tak100` の8プリセット（各社 `fee`・`boxFee` は第1弾 `shipping-rates.js` と完全同期）＋ `custom`（任意送料入力）
- **金額クイック値（`QUICK_AMOUNTS`）：** `[1000, 3000, 5000, 10000]` 円

---

## 4. コア計算エンジン・画面仕様（`assets/js/app.js`）

計算ロジックは `window.FURIMA_PROFIT_ENGINE` としても公開しており、Node.js 上で単体テスト可能。

### 4.1 手数料計算（`calcFee`）

浮動小数点誤差を排除するため、整数演算ベースで各社の公式仕様を再現している。
- **メルカリ（一律10%切り捨て）：** `Math.floor((price * 10) / 100)`
- **楽天ラクマ（6段階・税込切り捨て）：** `Math.floor((price * Math.round(rate * 10)) / 1000)`
- **Yahoo!フリマ（実質5%・公式端数仕様）：** `Math.floor((Math.round(price * 0.0454) * 11) / 10)`
  - 税抜 4.54%（1円未満四捨五入）＋ 消費税 10%（1円未満切り捨て）により、単純 5% 計算と 1 円前後差が出るケースを正確に再現。

### 4.2 順算モード（`calcForward`）

- **純利益・利益率：** `profit = price - fee - shipping - (cost + extraPacking)`、`margin = Math.round((profit / price) * 1000) / 10`
- **10%値下げ試算：** `Math.max(300, Math.floor(price * 0.9))` での純利益を同時表示。
- **損益分岐点売価＆赤字リカバリ：** `findMinPriceForProfit(platform, 0, ...)` で赤字にならない最小価格を算出。`profit < 0` 時は「損益分岐点（◯◯円）をセット」ボタンを表示し、ワンタップで修正可能。

### 4.3 逆算モード（`calcReverse` & `findMinPriceForProfit`）

- 目標手取りを 1 円も割り込まない最小の整数出品価格（300円以上）を、概算式周辺からの 1 円刻み探索により厳密算出する。
- **おすすめ出品価格（`buildSuggestedPrices`）：** 必要出品価格以上で通りが良い価格（末尾 `99円`、`80 / 480 / 980円`、キリ番）を最大3件提案。各ボタンをタップすると、その価格をセットして順算モードへ即切替する。

### 4.4 URL パラメータ連携と操作性機能

- **URL パラメータ受信（`loadUrlOverrides`）：** `shipping`, `customShipping`, `box`（`'0'`／`'1'` で専用資材費込み切替）, `mode`, `price`, `targetProfit`, `rakuma` をホワイトリスト検証付きで受け取る（優先順位：`URLパラメータ > localStorage > DEFAULTS`）。
- **「入力例」バッジ（`#sample-input-badge`）：** 初期表示・リセット時に表示し、価格／目標手取りの手入力・`±100`／クイック金額操作・おすすめ売価タップ・保存値復元・価格系URLパラメータ（`price` / `targetProfit`）受信で自動非表示とする。発送方法や料率（例：`?shipping=post_mini&box=1`）のみを引き継いだ直後はサンプル価格のままのため表示を維持する。
- **詳細条件折りたたみ（`#advanced-options`）＆サマリー：** 発送方法・任意送料・原価・資材費・ラクマ6段階料率（短縮サブラベル付き）・トグル2種を初期閉じの `<details>` 内に格納し、サマリー右端へ短縮条件（例：`ポストmini・ラクマ10%・資材込`）、末尾へ「詳細条件を閉じる」ボタンを配置する。
- **入力支援・出力：** `±100円` ステッパー（上下限クランプ）、全角数字・カンマ入力正規化、フォーカス時カンマ除去＆全選択、原価・資材費の `placeholder="例: 1500"` / `"例: 50"`（空欄＝0円扱い）、`手数料の端数計算` トグル解説（主役金額の直下に配置し展開時も数字が動かない設計）、`結果をコピー` クリップボード出力。
- **同額1位・言葉による差額表記・赤字CTA集約：** 最上位と同額の全カードに `同額最高手取り`（赤字時は `同額最少損失`、逆算時は `同額最安出品`）を付与し、比較差分はメルカリ基準で言葉表記（`メルカリより◯円多い / 少ない`、`メルカリより損失が◯円少ない / 多い`、`メルカリと同額`）を主役金額直下に表示する（メルカリ自身には非表示）。全社赤字時は上部ステータス枠（`#best-result-container`）の回復ボタン1箇所に集約し、各カード内の重複ボタンを抑止する。

---

## 5. UI/UX・レスポンシブ設計

- **カラー＆ヘッダー：** 第1弾・第3弾・ポータルとデザインシステムを統一。ヘッダー `[M]`＋`Minato Works` ロゴリンクは公式ポータル（`/`）へ、タイトル（`<h1>`）は `#top` アンカーとしてHTML5非ネスト構造を維持。ナビの姉妹ツールリンクは同一タブ遷移の `送料計算へ →`・`出品文作成へ →`・`全ツール一覧`（幅 `320px` 狭幅時のコンパクト表示対応）とし、フッターにも3ツール相互導線を配置する。確認日は結果一覧見出し直下へ `手取りが多い順` ＋ `手数料2026/12/06・送料12/03確認` として配置する。
- **PC（1024px以上）：** 左入力パネル（`380px` sticky、`padding-right: 24px`）＋右結果（左寄せ3社比較カード・1列縦積み内訳・計算ルール折りたたみ）の2カラム構成。
- **SP（1023px以下）：** ヘッダー非固定（`position: static`）により可視域を確保し、`375×635` 初回表示で主役金額まで収容する。幅 `320px` での横溢れゼロ・ボタン1行収容、主要操作 `44px` タップ領域を確保。1位カード（`.is-best`）を `IntersectionObserver` で直接監視し、1位カードが画面外に出たときだけ画面下部 **追従サマリーバー（`#mobile-sticky-bar`）**（サービス名＋状態／金額／`2位` または `同額`／位置に応じた `比較を見る ↑`・`↓`）を表示する。

---

## 6. セキュリティ・計測・テスト

- **XSS / CSP 対策：** `innerHTML`・`eval`・`new Function` 不使用（`createElement`＋`textContent` のみ）、CSP メタタグ（`frame-src` は `https://www.googletagmanager.com` のみ許可）による実行元制限、厳格な整数・ホワイトリスト検証。
- **プライバシー：** `localStorage`（`furima_profit_prefs_v1`）は初期 OFF のオプトイン方式。OFF 時は即座に `removeItem` で削除し、PII は保存しない。
- **SEO・計測：** GSC 認証タグ、GTM/GA4（`GTM-KCWZ9M5N`、`<noscript>` 併用）、JSON-LD（`WebApplication` + `FAQPage`）、OGP、`sitemap.xml`、`robots.txt`。フッターに公式 X（`@minato_work_lab`）導線を掲載。
- **テスト実行：**
  ```bash
  node --test tests/*.test.js
  ```
  `data-integrity.test.js`（3件、第1弾 `shipping-rates.js` との料金完全同期検証含む）および `calculator.test.js`（6件）の計9件がすべてパスすることを確認する。
