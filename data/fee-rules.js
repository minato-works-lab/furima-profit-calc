(function (global) {
  'use strict';

  const MIN_LISTING_PRICE = 300;
  const MAX_PRICE = 9999999;

  const PLATFORMS = Object.freeze({
    mercari: Object.freeze({
      id: 'mercari',
      name: 'メルカリ',
      badgeClass: 'platform-mercari',
      feeRuleLabel: '一律 10%（1円未満切り捨て）',
      feeNote: '最低出品価格 300円'
    }),
    rakuma: Object.freeze({
      id: 'rakuma',
      name: '楽天ラクマ',
      badgeClass: 'platform-rakuma',
      feeRuleLabel: '4.5%〜10%（6段階変動・税込）',
      feeNote: '前月〜当月の販売回数・金額で変動'
    }),
    yahoo: Object.freeze({
      id: 'yahoo',
      name: 'Yahoo!フリマ',
      badgeClass: 'platform-yahoo',
      feeRuleLabel: '実質 5%（税込）',
      feeNote: '税抜4.54%（四捨五入）＋消費税10%（切り捨て）',
      feeTooltip:
        '「実質5%」は税抜4.54%×消費税1.1の近似値です。\n公式仕様では「販売価格×4.54%（四捨五入）」＋「消費税10%（切り捨て）」で計算するため、単純な5%と1円前後差が出ることがあります。'
    })
  });

  const PLATFORM_ORDER = Object.freeze(['mercari', 'rakuma', 'yahoo']);

  const RAKUMA_TIERS = Object.freeze([
    Object.freeze({ rate: 10, label: '10%', shortCondition: '初期', condition: '初期（基準未満）' }),
    Object.freeze({ rate: 9, label: '9%', shortCondition: '4回・5千円〜', condition: '4回以上かつ5,000円以上' }),
    Object.freeze({ rate: 8, label: '8%', shortCondition: '6回・1万円〜', condition: '6回以上かつ10,000円以上' }),
    Object.freeze({ rate: 7, label: '7%', shortCondition: '8回・3万円〜', condition: '8回以上かつ30,000円以上' }),
    Object.freeze({ rate: 6, label: '6%', shortCondition: '10回・5万円〜', condition: '10回以上かつ50,000円以上' }),
    Object.freeze({ rate: 4.5, label: '4.5%', shortCondition: '10回・10万円〜', condition: '10回以上かつ100,000円以上' })
  ]);

  // Synchronized with project/furima-shipping-calc/data/shipping-rates.js (verified 2026-12-03)
  const SHIPPING_PRESETS = Object.freeze([
    Object.freeze({
      id: 'post_mini',
      label: 'ゆうパケットポストmini（封筒20円）',
      rates: Object.freeze({
        mercari: Object.freeze({ fee: 160, boxFee: 20, boxNote: '専用封筒20円' }),
        rakuma: Object.freeze({ fee: 150, boxFee: 20, boxNote: '専用封筒20円' }),
        yahoo: Object.freeze({ fee: 160, boxFee: 20, boxNote: '専用封筒20円' })
      })
    }),
    Object.freeze({
      id: 'nekopos',
      label: 'ネコポス（厚さ3cm・資材自由）',
      rates: Object.freeze({
        mercari: Object.freeze({ fee: 210, boxFee: 0, boxNote: '資材自由' }),
        rakuma: Object.freeze({ fee: 200, boxFee: 0, boxNote: '資材自由' }),
        yahoo: Object.freeze({ fee: 210, boxFee: 0, boxNote: '資材自由' })
      })
    }),
    Object.freeze({
      id: 'post_seal',
      label: 'ゆうパケットポスト（シール5円）',
      rates: Object.freeze({
        mercari: Object.freeze({ fee: 215, boxFee: 5, boxNote: '専用シール5円' }),
        rakuma: Object.freeze({ fee: 175, boxFee: 5, boxNote: '専用シール5円' }),
        yahoo: Object.freeze({ fee: 210, boxFee: 5, boxNote: '専用シール5円' })
      })
    }),
    Object.freeze({
      id: 'yuplus',
      label: 'ゆうパケットプラス（専用箱65円）',
      rates: Object.freeze({
        mercari: Object.freeze({ fee: 455, boxFee: 65, boxNote: '専用箱65円' }),
        rakuma: Object.freeze({ fee: 380, boxFee: 65, boxNote: '専用箱65円' }),
        yahoo: Object.freeze({ fee: 410, boxFee: 65, boxNote: '専用箱65円' })
      })
    }),
    Object.freeze({
      id: 'compact',
      label: '宅急便コンパクト（専用BOX 70円）',
      rates: Object.freeze({
        mercari: Object.freeze({ fee: 450, boxFee: 70, boxNote: '専用BOX70円' }),
        rakuma: Object.freeze({ fee: 430, boxFee: 70, boxNote: '専用BOX70円' }),
        yahoo: Object.freeze({ fee: 490, boxFee: 70, boxNote: '専用BOX70円' })
      })
    }),
    Object.freeze({
      id: 'tak60',
      label: '宅急便 60サイズ（2kgまで）',
      rates: Object.freeze({
        mercari: Object.freeze({ fee: 750, boxFee: 0, boxNote: '資材自由' }),
        rakuma: Object.freeze({ fee: 650, boxFee: 0, boxNote: '資材自由' }),
        yahoo: Object.freeze({ fee: 750, boxFee: 0, boxNote: '資材自由' })
      })
    }),
    Object.freeze({
      id: 'tak80',
      label: '宅急便 80サイズ（5kgまで）',
      rates: Object.freeze({
        mercari: Object.freeze({ fee: 850, boxFee: 0, boxNote: '資材自由' }),
        rakuma: Object.freeze({ fee: 750, boxFee: 0, boxNote: '資材自由' }),
        yahoo: Object.freeze({ fee: 850, boxFee: 0, boxNote: '資材自由' })
      })
    }),
    Object.freeze({
      id: 'tak100',
      label: '宅急便 100サイズ（10kgまで）',
      rates: Object.freeze({
        mercari: Object.freeze({ fee: 1050, boxFee: 0, boxNote: '資材自由' }),
        rakuma: Object.freeze({ fee: 1050, boxFee: 0, boxNote: '資材自由' }),
        yahoo: Object.freeze({ fee: 1050, boxFee: 0, boxNote: '資材自由' })
      })
    }),
    Object.freeze({
      id: 'custom',
      label: '任意送料を入力（円）',
      isCustom: true,
      rates: null
    })
  ]);

  const QUICK_AMOUNTS = Object.freeze([1000, 3000, 5000, 10000]);

  const DEFAULTS = Object.freeze({
    mode: 'forward',
    price: 3000,
    targetProfit: 2000,
    shippingId: 'nekopos',
    customShipping: 210,
    cost: 0,
    extraPacking: 0,
    rakumaRate: 10,
    includeBox: true
  });

  global.FURIMA_PROFIT_DATA = Object.freeze({
    MIN_LISTING_PRICE,
    MAX_PRICE,
    PLATFORMS,
    PLATFORM_ORDER,
    RAKUMA_TIERS,
    SHIPPING_PRESETS,
    QUICK_AMOUNTS,
    DEFAULTS
  });
})(typeof window !== 'undefined' ? window : globalThis);
