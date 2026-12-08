# フリマ利益・売価逆算シミュレーター 画面仕様・システム設計書

- **公開URL:** `https://minato-works-lab.github.io/furima-profit-calc/`
- **公式ポータル:** [Minato Works](https://minato-works-lab.github.io/)（[プライバシーポリシー](https://minato-works-lab.github.io/privacy.html)）
- **連携ツール:** [フリマ送料 最安シミュレーター](https://minato-works-lab.github.io/furima-shipping-calc/)
- **最終更新:** 2026年12月8日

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
- **入力支援：** `±100円` ステッパー（上下限クランプ）、原価・資材費の `placeholder="0"`（空欄＝0円扱い）、フォーカス時全選択、専用資材費込み切替、お得順／固定順ソート切替、Yahoo! 1円差トグル解説、結果クリップボードコピー。

---

## 5. UI/UX・レスポンシブ設計

- **カラー＆ヘッダー：** 第1弾・ポータルとデザインシステムを統一。ヘッダー `[M]`＋`Minato Works` ロゴリンクは公式ポータル（`/`）へ、タイトル（`<h1>`）は `#top` アンカーとしてHTML5非ネスト構造を維持。ナビの姉妹ツールリンクは同一タブ遷移の `→` 矢印で表記する。
- **PC（1024px以上）：** 左入力パネル（`390px` sticky）＋右結果（最適ハイライト＋3社比較カード）の2カラム構成。
- **SP（1023px以下）：** 1カラム縦積みに加え、画面下部に最適結果を常時表示する **追従サマリーバー（`#mobile-sticky-bar`）** と「結果を見る」ジャンプボタンを配置。

---

## 6. セキュリティ・計測・テスト

- **XSS / CSP 対策：** `innerHTML`・`eval`・`new Function` 不使用（`createElement`＋`textContent` のみ）、CSP メタタグ（`frame-src` は `https://www.googletagmanager.com` のみ許可）による実行元制限、厳格な整数・ホワイトリスト検証。
- **プライバシー：** `localStorage`（`furima_profit_prefs_v1`）は初期 OFF のオプトイン方式。OFF 時は即座に `removeItem` で削除し、PII は保存しない。
- **SEO・計測：** GSC 認証タグ、GTM/GA4（`GTM-TTFPQK7Z`、`<noscript>` 併用）、JSON-LD（`WebApplication` + `FAQPage`）、OGP、`sitemap.xml`、`robots.txt`。フッターに公式 X（`@minato_work_lab`）導線を掲載。
- **テスト実行：**
  ```bash
  node --test tests/*.test.js
  ```
  `data-integrity.test.js`（3件、第1弾 `shipping-rates.js` との料金完全同期検証含む）および `calculator.test.js`（6件）の計9件がすべてパスすることを確認する。
