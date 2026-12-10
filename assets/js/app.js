(function (global) {
  'use strict';

  const DATA = global.FURIMA_PROFIT_DATA;
  const STORAGE_KEY = 'furima_profit_prefs_v1';
  const ALLOWED_MODES = new Set(['forward', 'reverse']);
  const ALLOWED_RAKUMA_STRINGS = new Set(['10', '9', '8', '7', '6', '4.5']);
  const ALLOWED_RAKUMA_RATES = new Set([10, 9, 8, 7, 6, 4.5]);

  function createEl(tag, options) {
    const el = document.createElement(tag);
    if (!options) return el;
    if (options.className) el.className = options.className;
    if (options.text !== undefined) el.textContent = String(options.text);
    if (options.attrs) {
      for (const [k, v] of Object.entries(options.attrs)) {
        if (v !== undefined && v !== null) el.setAttribute(k, String(v));
      }
    }
    return el;
  }

  function clearChildren(el) {
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }

  function parseStrictInt(raw) {
    if (raw === null || raw === undefined) return null;
    const trimmed = String(raw).trim();
    if (trimmed === '' || /[eExXbBoO.]/.test(trimmed)) return null;
    if (!/^-?\d+$/.test(trimmed)) return null;
    const num = Number(trimmed);
    return Number.isSafeInteger(num) ? num : null;
  }

  function validatePrice(raw, minVal, maxVal) {
    const num = parseStrictInt(raw);
    if (num === null) return null;
    if (num < minVal || num > maxVal) return null;
    return num;
  }

  function validateNonNegativeInt(raw, maxVal) {
    if (String(raw ?? '').trim() === '') return 0;
    const num = parseStrictInt(raw);
    if (num === null) return null;
    if (num < 0 || num > maxVal) return null;
    return num;
  }

  function formatYen(num) {
    return `${Math.trunc(num).toLocaleString('ja-JP')}円`;
  }

  // --- Core Calculation Engine ---

  function calcFee(platform, price, rakumaRate) {
    const safePrice = Math.max(0, Math.trunc(price));
    if (platform === 'mercari') {
      return Math.floor((safePrice * 10) / 100);
    }
    if (platform === 'rakuma') {
      const rateMilli = Math.round(Number(rakumaRate) * 10);
      return Math.floor((safePrice * rateMilli) / 1000);
    }
    if (platform === 'yahoo') {
      const baseExclTax = Math.round(safePrice * 0.0454);
      return Math.floor((baseExclTax * 11) / 10);
    }
    throw new Error(`Unknown platform: ${platform}`);
  }

  function getShippingInfo(preset, platform, includeBox, customShipping) {
    if (!preset || preset.isCustom) {
      return {
        fee: customShipping,
        boxFee: 0,
        totalShipping: customShipping,
        boxNote: '任意入力'
      };
    }
    const pRate = preset.rates[platform];
    const boxFee = includeBox ? pRate.boxFee : 0;
    return {
      fee: pRate.fee,
      boxFee,
      totalShipping: pRate.fee + boxFee,
      boxNote: pRate.boxNote
    };
  }

  function findMinPriceForProfit(platform, targetProfit, totalCostWithoutFee, rakumaRate) {
    const minListing = DATA ? DATA.MIN_LISTING_PRICE : 300;
    const maxPrice = DATA ? DATA.MAX_PRICE : 9999999;
    const rate =
      platform === 'mercari'
        ? 0.1
        : platform === 'rakuma'
          ? Number(rakumaRate) / 100
          : 0.05;

    const minAtFloorProfit =
      minListing - calcFee(platform, minListing, rakumaRate) - totalCostWithoutFee;
    if (minAtFloorProfit >= targetProfit) {
      return minListing;
    }

    const approx = Math.ceil((targetProfit + totalCostWithoutFee) / (1 - rate));
    let p = Math.max(minListing, approx - 25);
    while (p <= maxPrice) {
      const fee = calcFee(platform, p, rakumaRate);
      if (p - fee - totalCostWithoutFee >= targetProfit) {
        return p;
      }
      p += 1;
    }
    return null;
  }

  function calcForward(platform, params) {
    const { price, shipping, cost, extraPacking, rakumaRate } = params;
    const fee = calcFee(platform, price, rakumaRate);
    const extraCost = cost + extraPacking;
    const totalCostWithoutFee = shipping + extraCost;
    const profit = price - fee - totalCostWithoutFee;
    const margin = price > 0 ? Math.round((profit / price) * 1000) / 10 : 0;

    const minListing = DATA ? DATA.MIN_LISTING_PRICE : 300;
    const discountedPrice = Math.max(minListing, Math.floor(price * 0.9));
    const discountedFee = calcFee(platform, discountedPrice, rakumaRate);
    const discountedProfit = discountedPrice - discountedFee - totalCostWithoutFee;

    const breakEvenPrice = findMinPriceForProfit(platform, 0, totalCostWithoutFee, rakumaRate);

    return {
      platform,
      price,
      fee,
      shipping,
      extraCost,
      profit,
      margin,
      discountedPrice,
      discountedProfit,
      breakEvenPrice
    };
  }

  function buildSuggestedPrices(requiredPrice, platform, totalCostWithoutFee, rakumaRate) {
    if (requiredPrice === null) return [];
    const maxPrice = DATA ? DATA.MAX_PRICE : 9999999;
    const candidates = new Set();

    const nextEnding99 =
      requiredPrice % 100 <= 99
        ? Math.floor(requiredPrice / 100) * 100 + 99
        : Math.floor(requiredPrice / 100 + 1) * 100 + 99;
    if (nextEnding99 >= requiredPrice && nextEnding99 <= maxPrice) {
      candidates.add(nextEnding99);
    }

    if (requiredPrice < 1000) {
      const next80 =
        requiredPrice % 100 <= 80
          ? Math.floor(requiredPrice / 100) * 100 + 80
          : Math.floor(requiredPrice / 100 + 1) * 100 + 80;
      if (next80 >= requiredPrice && next80 <= maxPrice) candidates.add(next80);
    } else {
      const baseK = Math.floor(requiredPrice / 1000) * 1000;
      for (const offset of [480, 980, 1480, 1980]) {
        const val = baseK + offset;
        if (val >= requiredPrice && val <= maxPrice) {
          candidates.add(val);
          break;
        }
      }
    }

    const roundStep = requiredPrice >= 3000 ? 500 : 100;
    const nextRound = Math.ceil(requiredPrice / roundStep) * roundStep;
    if (nextRound >= requiredPrice && nextRound <= maxPrice) {
      candidates.add(nextRound);
    }

    const list = [...candidates].sort((a, b) => a - b).slice(0, 3);
    return list.map((p) => {
      const fee = calcFee(platform, p, rakumaRate);
      return {
        price: p,
        profit: p - fee - totalCostWithoutFee
      };
    });
  }

  function calcReverse(platform, params) {
    const { targetProfit, shipping, cost, extraPacking, rakumaRate } = params;
    const extraCost = cost + extraPacking;
    const totalCostWithoutFee = shipping + extraCost;
    const requiredPrice = findMinPriceForProfit(
      platform,
      targetProfit,
      totalCostWithoutFee,
      rakumaRate
    );

    if (requiredPrice === null) {
      return {
        platform,
        requiredPrice: null,
        fee: null,
        shipping,
        extraCost,
        actualProfit: null,
        margin: null,
        suggestedPrices: []
      };
    }

    const fee = calcFee(platform, requiredPrice, rakumaRate);
    const actualProfit = requiredPrice - fee - totalCostWithoutFee;
    const margin =
      requiredPrice > 0 ? Math.round((actualProfit / requiredPrice) * 1000) / 10 : 0;
    const suggestedPrices = buildSuggestedPrices(
      requiredPrice,
      platform,
      totalCostWithoutFee,
      rakumaRate
    );

    return {
      platform,
      requiredPrice,
      fee,
      shipping,
      extraCost,
      actualProfit,
      margin,
      suggestedPrices
    };
  }

  global.FURIMA_PROFIT_ENGINE = Object.freeze({
    calcFee,
    calcForward,
    calcReverse,
    findMinPriceForProfit,
    buildSuggestedPrices,
    validatePrice,
    validateNonNegativeInt
  });

  // --- UI Controller ---
  if (typeof document === 'undefined' || !DATA) {
    return;
  }

  const PRESET_MAP = Object.fromEntries(DATA.SHIPPING_PRESETS.map((p) => [p.id, p]));

  function safeStorageGet(key) {
    try {
      return global.localStorage ? global.localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }

  function safeStorageSet(key, value) {
    try {
      if (global.localStorage) global.localStorage.setItem(key, value);
    } catch {
      // Ignore private mode / quota errors
    }
  }

  function safeStorageRemove(key) {
    try {
      if (global.localStorage) global.localStorage.removeItem(key);
    } catch {
      // Ignore storage errors
    }
  }

  function loadSavedPreferences() {
    const raw = safeStorageGet(STORAGE_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || parsed.savePrefs !== true) {
        return null;
      }
      const mode = ALLOWED_MODES.has(parsed.mode) ? parsed.mode : DATA.DEFAULTS.mode;
      const price =
        validatePrice(parsed.price, DATA.MIN_LISTING_PRICE, DATA.MAX_PRICE) ??
        DATA.DEFAULTS.price;
      const targetProfit =
        validatePrice(parsed.targetProfit, 0, DATA.MAX_PRICE) ?? DATA.DEFAULTS.targetProfit;
      const shippingId = Object.prototype.hasOwnProperty.call(PRESET_MAP, parsed.shippingId)
        ? parsed.shippingId
        : DATA.DEFAULTS.shippingId;
      const customShipping =
        validateNonNegativeInt(parsed.customShipping, DATA.MAX_PRICE) ??
        DATA.DEFAULTS.customShipping;
      const cost = validateNonNegativeInt(parsed.cost, DATA.MAX_PRICE) ?? DATA.DEFAULTS.cost;
      const extraPacking =
        validateNonNegativeInt(parsed.extraPacking, DATA.MAX_PRICE) ??
        DATA.DEFAULTS.extraPacking;
      const rakumaRate = ALLOWED_RAKUMA_RATES.has(Number(parsed.rakumaRate))
        ? Number(parsed.rakumaRate)
        : DATA.DEFAULTS.rakumaRate;
      const includeBox =
        typeof parsed.includeBox === 'boolean' ? parsed.includeBox : DATA.DEFAULTS.includeBox;
      const sortByBest = typeof parsed.sortByBest === 'boolean' ? parsed.sortByBest : true;

      return {
        mode,
        price,
        targetProfit,
        shippingId,
        customShipping,
        cost,
        extraPacking,
        rakumaRate,
        includeBox,
        sortByBest,
        savePrefs: true
      };
    } catch {
      return null;
    }
  }

  function loadUrlOverrides() {
    try {
      const search = global.location && typeof global.location.search === 'string'
        ? global.location.search
        : '';
      if (!search) return {};
      const params = new URLSearchParams(search);
      const out = {};

      const shippingParam = params.get('shipping');
      if (shippingParam && Object.prototype.hasOwnProperty.call(PRESET_MAP, shippingParam)) {
        out.shippingId = shippingParam;
        if (shippingParam === 'custom') {
          const cs = validateNonNegativeInt(params.get('customShipping'), DATA.MAX_PRICE);
          if (cs !== null && params.has('customShipping')) {
            out.customShipping = cs;
          }
        }
      }

      const boxParam = params.get('box');
      if (boxParam === '0') {
        out.includeBox = false;
      } else if (boxParam === '1') {
        out.includeBox = true;
      }

      const modeParam = params.get('mode');
      if (modeParam && ALLOWED_MODES.has(modeParam)) {
        out.mode = modeParam;
      }

      if (params.has('price')) {
        const p = validatePrice(params.get('price'), DATA.MIN_LISTING_PRICE, DATA.MAX_PRICE);
        if (p !== null) out.price = p;
      }

      if (params.has('targetProfit')) {
        const tp = validatePrice(params.get('targetProfit'), 0, DATA.MAX_PRICE);
        if (tp !== null) out.targetProfit = tp;
      }

      const rakumaParam = params.get('rakuma');
      if (rakumaParam && ALLOWED_RAKUMA_STRINGS.has(rakumaParam.trim())) {
        out.rakumaRate = Number(rakumaParam.trim());
      }

      return out;
    } catch {
      return {};
    }
  }

  function boot() {
    const saved = loadSavedPreferences();
    const urlOverrides = loadUrlOverrides();
    const state = {
      mode: saved ? saved.mode : DATA.DEFAULTS.mode,
      price: saved ? saved.price : DATA.DEFAULTS.price,
      targetProfit: saved ? saved.targetProfit : DATA.DEFAULTS.targetProfit,
      shippingId: saved ? saved.shippingId : DATA.DEFAULTS.shippingId,
      customShipping: saved ? saved.customShipping : DATA.DEFAULTS.customShipping,
      cost: saved ? saved.cost : DATA.DEFAULTS.cost,
      extraPacking: saved ? saved.extraPacking : DATA.DEFAULTS.extraPacking,
      rakumaRate: saved ? saved.rakumaRate : DATA.DEFAULTS.rakumaRate,
      includeBox: saved ? saved.includeBox : DATA.DEFAULTS.includeBox,
      sortByBest: saved ? saved.sortByBest : true,
      savePrefs: saved ? true : false,
      ...urlOverrides
    };

    const elModeTabs = document.getElementById('mode-tabs');
    const elAmountLabel = document.getElementById('amount-label');
    const elInputAmount = document.getElementById('input-amount');
    const elStepMinusBtn = document.getElementById('step-minus-btn');
    const elStepPlusBtn = document.getElementById('step-plus-btn');
    const elQuickAmounts = document.getElementById('quick-amounts');
    const elResetBtn = document.getElementById('reset-btn');
    const elShippingSelect = document.getElementById('shipping-select');
    const elCustomShippingWrap = document.getElementById('custom-shipping-wrap');
    const elInputCustomShipping = document.getElementById('input-custom-shipping');
    const elInputCost = document.getElementById('input-cost');
    const elInputExtraPacking = document.getElementById('input-extra-packing');
    const elRakumaTiers = document.getElementById('rakuma-tiers');
    const elRakumaCondition = document.getElementById('rakuma-condition');
    const elIncludeBox = document.getElementById('opt-include-box');
    const elSavePrefs = document.getElementById('opt-save-prefs');
    const elBestContainer = document.getElementById('best-result-container');
    const elComparisonList = document.getElementById('comparison-list');
    const elSortOrderBtn = document.getElementById('sort-order-btn');
    const elCopyBtn = document.getElementById('copy-result-btn');
    const elAdvancedSummaryMeta = document.getElementById('advanced-summary-meta');
    const elMobileStickyBar = document.getElementById('mobile-sticky-bar');
    const elToast = document.getElementById('toast');

    if (
      !elModeTabs ||
      !elInputAmount ||
      !elShippingSelect ||
      !elBestContainer ||
      !elComparisonList
    ) {
      return;
    }

    let lastCopyText = '';
    let toastTimer = null;

    function showToast(msg) {
      if (!elToast) return;
      elToast.textContent = msg;
      elToast.classList.add('is-visible');
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        elToast.classList.remove('is-visible');
      }, 2200);
    }

    function persistPreferences() {
      if (!state.savePrefs) {
        safeStorageRemove(STORAGE_KEY);
        return;
      }
      safeStorageSet(
        STORAGE_KEY,
        JSON.stringify({
          savePrefs: true,
          mode: state.mode,
          price: validatePrice(state.price, DATA.MIN_LISTING_PRICE, DATA.MAX_PRICE) ?? DATA.DEFAULTS.price,
          targetProfit: validatePrice(state.targetProfit, 0, DATA.MAX_PRICE) ?? DATA.DEFAULTS.targetProfit,
          shippingId: state.shippingId,
          customShipping: validateNonNegativeInt(state.customShipping, DATA.MAX_PRICE) ?? DATA.DEFAULTS.customShipping,
          cost: validateNonNegativeInt(state.cost, DATA.MAX_PRICE) ?? 0,
          extraPacking: validateNonNegativeInt(state.extraPacking, DATA.MAX_PRICE) ?? 0,
          rakumaRate: state.rakumaRate,
          includeBox: Boolean(state.includeBox),
          sortByBest: Boolean(state.sortByBest)
        })
      );
    }

    function populateShippingSelect() {
      clearChildren(elShippingSelect);
      for (const preset of DATA.SHIPPING_PRESETS) {
        const opt = createEl('option', {
          text: preset.label,
          attrs: { value: preset.id }
        });
        elShippingSelect.appendChild(opt);
      }
      elShippingSelect.value = state.shippingId;
    }

    function formatOptionalField(val) {
      if (val === '' || val === null || val === undefined) return '';
      const num = parseStrictInt(val);
      if (num === 0) return '';
      return String(val);
    }

    function syncInputsFromState() {
      elModeTabs.querySelectorAll('.mode-btn').forEach((btn) => {
        const isActive = btn.dataset.mode === state.mode;
        btn.classList.toggle('tab-active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
      });

      if (elAmountLabel) {
        elAmountLabel.textContent =
          state.mode === 'forward' ? '販売予定価格（円）' : '目標手取り利益（円）';
      }
      elInputAmount.min = state.mode === 'forward' ? String(DATA.MIN_LISTING_PRICE) : '0';
      elInputAmount.value =
        state.mode === 'forward' ? String(state.price) : String(state.targetProfit);

      elShippingSelect.value = state.shippingId;
      const isCustom = state.shippingId === 'custom';
      elCustomShippingWrap.hidden = !isCustom;
      elInputCustomShipping.value = String(state.customShipping);
      elInputCost.value = formatOptionalField(state.cost);
      elInputExtraPacking.value = formatOptionalField(state.extraPacking);

      elIncludeBox.checked = Boolean(state.includeBox);
      elSavePrefs.checked = Boolean(state.savePrefs);

      if (elSortOrderBtn) {
        elSortOrderBtn.textContent = state.sortByBest ? 'お得順' : '固定順';
        elSortOrderBtn.setAttribute('aria-pressed', String(state.sortByBest));
      }

      elRakumaTiers.querySelectorAll('.tier-btn').forEach((btn) => {
        const rate = Number(btn.dataset.rate);
        const isActive = rate === state.rakumaRate;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
      });

      const activeTier = DATA.RAKUMA_TIERS.find((t) => t.rate === state.rakumaRate);
      if (elRakumaCondition && activeTier) {
        elRakumaCondition.textContent = `選択中の条件：${activeTier.condition}`;
      }

      const currentVal = state.mode === 'forward' ? state.price : state.targetProfit;
      elQuickAmounts.querySelectorAll('.quick-btn').forEach((btn) => {
        const val = Number(btn.dataset.amount);
        btn.setAttribute('aria-pressed', String(Number(currentVal) === val));
      });
    }

    function applyBreakEvenPrice(price) {
      state.mode = 'forward';
      state.price = price;
      syncInputsFromState();
      persistPreferences();
      render();
      showToast(`損益分岐点（${formatYen(price)}）を販売価格にセットしました`);
    }

    function updateMobileStickyBar(info) {
      if (!elMobileStickyBar) return;
      clearChildren(elMobileStickyBar);

      if (info.isError) {
        elMobileStickyBar.appendChild(
          createEl('span', { className: 'sticky-bar-error', text: info.message })
        );
        return;
      }

      const textCol = createEl('div', { className: 'sticky-bar-info' });
      const titleLine = createEl('div', { className: 'sticky-bar-label' });
      titleLine.appendChild(
        createEl('span', { className: `badge ${info.badgeClass}`, text: info.platformName })
      );
      titleLine.appendChild(createEl('span', { text: info.metricLabel }));

      const valueLine = createEl('div', {
        className: `sticky-bar-value ${info.isDeficit ? 'is-deficit' : ''}`,
        text: info.valueText
      });

      textCol.appendChild(titleLine);
      textCol.appendChild(valueLine);

      const jumpBtn = createEl('button', {
        className: 'sticky-bar-btn',
        text: '結果を見る',
        attrs: { type: 'button' }
      });
      jumpBtn.addEventListener('click', () => {
        if (typeof elBestContainer.scrollIntoView === 'function') {
          elBestContainer.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });

      elMobileStickyBar.appendChild(textCol);
      elMobileStickyBar.appendChild(jumpBtn);
    }

    function renderAlert(title, desc) {
      clearChildren(elBestContainer);
      clearChildren(elComparisonList);
      lastCopyText = '';
      if (elCopyBtn) elCopyBtn.disabled = true;

      const card = createEl('div', {
        className: 'alert-card alert-warning',
        attrs: { role: 'alert' }
      });
      card.appendChild(createEl('h2', { className: 'alert-title', text: title }));
      card.appendChild(createEl('p', { className: 'alert-desc', text: desc }));
      elBestContainer.appendChild(card);

      updateMobileStickyBar({ isError: true, message: title });
    }

    function render() {
      const minAmount = state.mode === 'forward' ? DATA.MIN_LISTING_PRICE : 0;
      const rawAmount = state.mode === 'forward' ? state.price : state.targetProfit;
      const validAmount = validatePrice(rawAmount, minAmount, DATA.MAX_PRICE);
      const validCost = validateNonNegativeInt(state.cost, DATA.MAX_PRICE);
      const validExtra = validateNonNegativeInt(state.extraPacking, DATA.MAX_PRICE);
      const isCustom = state.shippingId === 'custom';
      const validCustomShip = isCustom
        ? validateNonNegativeInt(state.customShipping, DATA.MAX_PRICE)
        : 0;

      elInputAmount.setAttribute('aria-invalid', String(validAmount === null));
      elInputCost.setAttribute('aria-invalid', String(validCost === null));
      elInputExtraPacking.setAttribute('aria-invalid', String(validExtra === null));
      elInputCustomShipping.setAttribute(
        'aria-invalid',
        String(isCustom && validCustomShip === null)
      );

      if (validAmount === null) {
        const msg =
          state.mode === 'forward'
            ? `販売予定価格は ${DATA.MIN_LISTING_PRICE}円〜${DATA.MAX_PRICE.toLocaleString('ja-JP')}円 の整数で入力してください。`
            : `目標手取り利益は 0円〜${DATA.MAX_PRICE.toLocaleString('ja-JP')}円 の整数で入力してください。`;
        renderAlert('入力値を確認してください', msg);
        return;
      }

      if (validCost === null || validExtra === null || (isCustom && validCustomShip === null)) {
        renderAlert(
          '入力値を確認してください',
          '送料・原価・資材費は 0 以上の整数で入力してください。'
        );
        return;
      }

      const preset = PRESET_MAP[state.shippingId] || DATA.SHIPPING_PRESETS[0];

      if (elAdvancedSummaryMeta) {
        const shortLabel = preset.label.replace(/（[^）]*）/, '');
        const costTag = validCost + validExtra > 0 ? '・原価等あり' : '';
        elAdvancedSummaryMeta.textContent = `${shortLabel}・ラクマ${state.rakumaRate}%・${state.includeBox ? '資材込' : '資材除く'}${costTag}`;
      }

      if (state.mode === 'forward') {
        const results = DATA.PLATFORM_ORDER.map((pid) => {
          const shipInfo = getShippingInfo(preset, pid, state.includeBox, validCustomShip);
          return {
            ...calcForward(pid, {
              price: validAmount,
              shipping: shipInfo.totalShipping,
              cost: validCost,
              extraPacking: validExtra,
              rakumaRate: state.rakumaRate
            }),
            shipInfo
          };
        });

        const sorted = [...results].sort((a, b) => b.profit - a.profit);
        const best = sorted[0];
        const mercariRes = results.find((r) => r.platform === 'mercari');
        const diffVsMercari = best.profit - mercariRes.profit;
        const displayResults = state.sortByBest ? sorted : results;

        renderForwardBest(best, diffVsMercari, preset);
        renderForwardCards(displayResults, best.platform, mercariRes.profit);

        const pInfo = DATA.PLATFORMS[best.platform];
        updateMobileStickyBar({
          isError: false,
          platformName: pInfo.name,
          badgeClass: pInfo.badgeClass,
          metricLabel: '最高手取り',
          valueText: formatYen(best.profit),
          isDeficit: best.profit < 0
        });

        lastCopyText = [
          `【販売価格 ${formatYen(validAmount)} の手取り試算】`,
          `発送方法: ${preset.label}`,
          ...displayResults.map((r) => {
            const pName = DATA.PLATFORMS[r.platform].name;
            return `${pName}: 純利益 ${formatYen(r.profit)}（利益率 ${r.margin.toFixed(1)}% / 手数料 ${formatYen(r.fee)} / 送料 ${formatYen(r.shipping)}）`;
          }),
          `最もお得: ${DATA.PLATFORMS[best.platform].name}（純利益 ${formatYen(best.profit)}）`
        ].join('\n');
      } else {
        const results = DATA.PLATFORM_ORDER.map((pid) => {
          const shipInfo = getShippingInfo(preset, pid, state.includeBox, validCustomShip);
          return {
            ...calcReverse(pid, {
              targetProfit: validAmount,
              shipping: shipInfo.totalShipping,
              cost: validCost,
              extraPacking: validExtra,
              rakumaRate: state.rakumaRate
            }),
            shipInfo
          };
        });

        const validResults = results.filter((r) => r.requiredPrice !== null);
        if (validResults.length === 0) {
          renderAlert(
            '出品価格の上限を超えています',
            '目標手取り・コストの合計が計算上限を超えているため、条件を下げて再計算してください。'
          );
          return;
        }

        const sortedAll = [...results].sort((a, b) => {
          if (a.requiredPrice === null && b.requiredPrice === null) return 0;
          if (a.requiredPrice === null) return 1;
          if (b.requiredPrice === null) return -1;
          return a.requiredPrice - b.requiredPrice;
        });
        const best = sortedAll[0];
        const mercariRes = results.find((r) => r.platform === 'mercari');
        const diffVsMercari =
          mercariRes && mercariRes.requiredPrice !== null
            ? mercariRes.requiredPrice - best.requiredPrice
            : 0;
        const displayResults = state.sortByBest ? sortedAll : results;

        renderReverseBest(best, diffVsMercari, validAmount, preset);
        renderReverseCards(
          displayResults,
          best.platform,
          mercariRes ? mercariRes.requiredPrice : null
        );

        const pInfo = DATA.PLATFORMS[best.platform];
        updateMobileStickyBar({
          isError: false,
          platformName: pInfo.name,
          badgeClass: pInfo.badgeClass,
          metricLabel: '最安必要売価',
          valueText: formatYen(best.requiredPrice),
          isDeficit: false
        });

        lastCopyText = [
          `【目標手取り ${formatYen(validAmount)} の必要売価】`,
          `発送方法: ${preset.label}`,
          ...displayResults.map((r) => {
            const pName = DATA.PLATFORMS[r.platform].name;
            return r.requiredPrice !== null
              ? `${pName}: ${formatYen(r.requiredPrice)}（手数料 ${formatYen(r.fee)} / 送料 ${formatYen(r.shipping)} / 実手取り ${formatYen(r.actualProfit)}）`
              : `${pName}: 上限超過`;
          }),
          `最安出品可能: ${DATA.PLATFORMS[best.platform].name}（${formatYen(best.requiredPrice)}）`
        ].join('\n');
      }

      if (elCopyBtn) elCopyBtn.disabled = false;
    }

    function renderForwardBest(best, diffVsMercari, preset) {
      clearChildren(elBestContainer);
      const pInfo = DATA.PLATFORMS[best.platform];
      const strip = createEl('div', { className: 'best-strip' });

      const main = createEl('div', { className: 'best-strip-main' });
      const headlineWrap = createEl('div', { className: 'best-strip-headline-wrap' });
      const headline = createEl('div', { className: 'best-strip-headline' });
      headline.appendChild(
        createEl('span', { className: 'best-strip-title', text: `${pInfo.name}が最高手取り` })
      );
      if (best.platform !== 'mercari' && diffVsMercari > 0) {
        headline.appendChild(
          createEl('span', {
            className: 'best-strip-diff',
            text: `（メルカリより +${formatYen(diffVsMercari)} お得）`
          })
        );
      }
      headlineWrap.appendChild(headline);
      headlineWrap.appendChild(
        createEl('p', {
          className: 'best-strip-sub',
          text: `発送方法：${preset.label}（送料${state.includeBox ? '・資材費込' : ''} ${formatYen(best.shipping)}）`
        })
      );

      const amountBox = createEl('div', { className: 'best-strip-amount-box' });
      amountBox.appendChild(
        createEl('span', {
          className: `best-strip-amount ${best.profit < 0 ? 'is-deficit' : ''}`,
          text: formatYen(best.profit)
        })
      );
      amountBox.appendChild(
        createEl('span', {
          className: 'best-strip-margin',
          text: `利益率 ${best.margin.toFixed(1)}%`
        })
      );

      main.appendChild(headlineWrap);
      main.appendChild(amountBox);
      strip.appendChild(main);

      if (best.profit < 0 && best.breakEvenPrice !== null) {
        const recBtn = createEl('button', {
          className: 'recovery-btn',
          text: `赤字回避：損益分岐点（${formatYen(best.breakEvenPrice)}）をセット`,
          attrs: { type: 'button' }
        });
        recBtn.addEventListener('click', () => applyBreakEvenPrice(best.breakEvenPrice));
        strip.appendChild(recBtn);
      }

      elBestContainer.appendChild(strip);
    }

    function renderReverseBest(best, diffVsMercari, targetProfit, preset) {
      clearChildren(elBestContainer);
      const pInfo = DATA.PLATFORMS[best.platform];
      const strip = createEl('div', { className: 'best-strip' });

      const main = createEl('div', { className: 'best-strip-main' });
      const headlineWrap = createEl('div', { className: 'best-strip-headline-wrap' });
      const headline = createEl('div', { className: 'best-strip-headline' });
      headline.appendChild(
        createEl('span', {
          className: 'best-strip-title',
          text: `${pInfo.name}なら ${formatYen(best.requiredPrice)} で目標達成`
        })
      );
      if (best.platform !== 'mercari' && diffVsMercari > 0) {
        headline.appendChild(
          createEl('span', {
            className: 'best-strip-diff',
            text: `（メルカリより -${formatYen(diffVsMercari)}）`
          })
        );
      }
      headlineWrap.appendChild(headline);
      headlineWrap.appendChild(
        createEl('p', {
          className: 'best-strip-sub',
          text: `目標 ${formatYen(targetProfit)} → 実手取り ${formatYen(best.actualProfit)} ／ ${preset.label}（送料${state.includeBox ? '・資材費込' : ''} ${formatYen(best.shipping)}）`
        })
      );

      const amountBox = createEl('div', { className: 'best-strip-amount-box' });
      amountBox.appendChild(
        createEl('span', { className: 'best-strip-amount', text: formatYen(best.requiredPrice) })
      );
      amountBox.appendChild(
        createEl('span', {
          className: 'best-strip-margin',
          text: `利益率 ${best.margin.toFixed(1)}%`
        })
      );

      main.appendChild(headlineWrap);
      main.appendChild(amountBox);
      strip.appendChild(main);
      elBestContainer.appendChild(strip);
    }

    function appendPlatformCardHeader(card, pid, isBest, extraBadgeText) {
      const pInfo = DATA.PLATFORMS[pid];
      const header = createEl('div', { className: 'compare-card-header' });
      const titleGroup = createEl('div', { className: 'compare-title-group' });
      if (isBest) {
        titleGroup.appendChild(
          createEl('span', { className: 'badge badge-best-sm', text: '最高手取り' })
        );
      }
      titleGroup.appendChild(
        createEl('span', { className: `platform-name-tag ${pInfo.badgeClass}`, text: pInfo.name })
      );
      if (extraBadgeText) {
        titleGroup.appendChild(
          createEl('span', { className: 'compare-diff-inline', text: extraBadgeText })
        );
      }

      header.appendChild(titleGroup);

      const feeMeta = createEl('div', { className: 'compare-fee-rule' });
      const rateText =
        pid === 'rakuma' ? `選択中 ${state.rakumaRate}%（税込）` : pInfo.feeRuleLabel;
      feeMeta.appendChild(createEl('span', { text: rateText }));

      let noteEl = null;
      if (pInfo.feeTooltip) {
        const noteId = `fee-note-${pid}`;
        const tipBtn = createEl('button', {
          className: 'tooltip-badge',
          text: '1円差の理由 ?',
          attrs: {
            type: 'button',
            'aria-expanded': 'false',
            'aria-controls': noteId
          }
        });
        noteEl = createEl('p', {
          className: 'yahoo-tooltip-note',
          text: pInfo.feeTooltip,
          attrs: { id: noteId }
        });
        noteEl.hidden = true;

        tipBtn.addEventListener('click', () => {
          const isOpen = tipBtn.getAttribute('aria-expanded') === 'true';
          tipBtn.setAttribute('aria-expanded', String(!isOpen));
          noteEl.hidden = isOpen;
        });

        feeMeta.appendChild(tipBtn);
      }

      header.appendChild(feeMeta);
      card.appendChild(header);

      if (noteEl) {
        card.appendChild(noteEl);
      }
    }

    function renderForwardCards(results, bestPlatform, mercariProfit) {
      clearChildren(elComparisonList);

      for (const r of results) {
        const isBest = r.platform === bestPlatform;
        const diff = r.profit - mercariProfit;
        const diffText =
          r.platform !== 'mercari' && diff > 0 ? `メルカリ+${formatYen(diff)}` : null;

        const card = createEl('article', {
          className: `compare-card ${isBest ? 'is-best' : ''}`
        });
        appendPlatformCardHeader(card, r.platform, isBest, diffText);

        const mainRow = createEl('div', { className: 'compare-main-metric' });
        mainRow.appendChild(
          createEl('div', { className: 'compare-metric-label', text: '純利益（手取り）' })
        );
        const valueWrap = createEl('div', { className: 'compare-metric-value-wrap' });
        valueWrap.appendChild(
          createEl('span', {
            className: `compare-metric-value ${r.profit < 0 ? 'is-deficit' : ''}`,
            text: formatYen(r.profit)
          })
        );
        valueWrap.appendChild(
          createEl('span', {
            className: 'compare-margin-pill',
            text: `利益率 ${r.margin.toFixed(1)}%`
          })
        );
        mainRow.appendChild(valueWrap);
        card.appendChild(mainRow);

        const details = createEl('details', { className: 'breakdown-details' });
        details.appendChild(
          createEl('summary', {
            className: 'breakdown-summary',
            text: `内訳・計算式を見る（手数料 ${formatYen(r.fee)} / 送料 ${formatYen(r.shipping)}）`
          })
        );

        const breakdownBody = createEl('div', { className: 'breakdown-body' });
        breakdownBody.appendChild(
          createEl('div', {
            className: 'compare-formula',
            text: `計算式：${formatYen(r.price)} − 手数料${formatYen(r.fee)} − 送料${formatYen(r.shipping)} − 原価等${formatYen(r.extraCost)}`
          })
        );

        const breakdownGrid = createEl('dl', { className: 'breakdown-grid' });
        const shippingLabel = state.includeBox ? '送料（資材込）' : '送料（資材費除く）';
        const rows = [
          ['販売手数料', formatYen(r.fee)],
          [shippingLabel, `${formatYen(r.shipping)}（${r.shipInfo.boxNote}）`],
          ['原価・その他資材', formatYen(r.extraCost)],
          ['10%値下げ時', `${formatYen(r.discountedPrice)} → 手取り ${formatYen(r.discountedProfit)}`],
          [
            '損益分岐点売価',
            r.breakEvenPrice !== null ? formatYen(r.breakEvenPrice) : '上限超過'
          ]
        ];
        for (const [label, val] of rows) {
          const item = createEl('div', { className: 'breakdown-row' });
          item.appendChild(createEl('dt', { text: label }));
          item.appendChild(createEl('dd', { text: val }));
          breakdownGrid.appendChild(item);
        }
        breakdownBody.appendChild(breakdownGrid);
        details.appendChild(breakdownBody);
        card.appendChild(details);

        if (r.profit < 0 && r.breakEvenPrice !== null) {
          const recBtn = createEl('button', {
            className: 'recovery-btn',
            text: `損益分岐点（${formatYen(r.breakEvenPrice)}）を販売価格にセット`,
            attrs: { type: 'button' }
          });
          recBtn.addEventListener('click', () => applyBreakEvenPrice(r.breakEvenPrice));
          card.appendChild(recBtn);
        }

        elComparisonList.appendChild(card);
      }
    }

    function renderReverseCards(results, bestPlatform, mercariRequiredPrice) {
      clearChildren(elComparisonList);

      for (const r of results) {
        const isBest = r.platform === bestPlatform;
        const diff =
          mercariRequiredPrice !== null && r.requiredPrice !== null
            ? mercariRequiredPrice - r.requiredPrice
            : 0;
        const diffText =
          r.platform !== 'mercari' && diff > 0 ? `メルカリより-${formatYen(diff)}` : null;

        const card = createEl('article', {
          className: `compare-card ${isBest ? 'is-best' : ''}`
        });
        appendPlatformCardHeader(card, r.platform, isBest, diffText);

        const mainRow = createEl('div', { className: 'compare-main-metric' });
        mainRow.appendChild(
          createEl('div', { className: 'compare-metric-label', text: '必要出品価格' })
        );
        const valueWrap = createEl('div', { className: 'compare-metric-value-wrap' });
        valueWrap.appendChild(
          createEl('span', {
            className: 'compare-metric-value',
            text: r.requiredPrice !== null ? formatYen(r.requiredPrice) : '上限超過'
          })
        );
        if (r.margin !== null) {
          valueWrap.appendChild(
            createEl('span', {
              className: 'compare-margin-pill',
              text: `利益率 ${r.margin.toFixed(1)}%`
            })
          );
        }
        mainRow.appendChild(valueWrap);
        card.appendChild(mainRow);

        if (r.requiredPrice !== null) {
          const details = createEl('details', { className: 'breakdown-details' });
          details.appendChild(
            createEl('summary', {
              className: 'breakdown-summary',
              text: `内訳を見る（手数料 ${formatYen(r.fee)} / 送料 ${formatYen(r.shipping)}）`
            })
          );

          const breakdownBody = createEl('div', { className: 'breakdown-body' });
          const breakdownGrid = createEl('dl', { className: 'breakdown-grid' });
          const shippingLabel = state.includeBox ? '送料（資材込）' : '送料（資材費除く）';
          const rows = [
            ['販売手数料', formatYen(r.fee)],
            [shippingLabel, `${formatYen(r.shipping)}（${r.shipInfo.boxNote}）`],
            ['原価・その他資材', formatYen(r.extraCost)],
            ['実際の手取り利益', formatYen(r.actualProfit)]
          ];
          for (const [label, val] of rows) {
            const item = createEl('div', { className: 'breakdown-row' });
            item.appendChild(createEl('dt', { text: label }));
            item.appendChild(createEl('dd', { text: val }));
            breakdownGrid.appendChild(item);
          }
          breakdownBody.appendChild(breakdownGrid);
          details.appendChild(breakdownBody);
          card.appendChild(details);

          if (r.suggestedPrices.length > 0) {
            const suggestBox = createEl('div', { className: 'suggest-box' });
            suggestBox.appendChild(
              createEl('div', {
                className: 'suggest-title',
                text: 'おすすめ出品価格（タップで順算モードにセット）'
              })
            );
            const chips = createEl('div', { className: 'suggest-chips' });
            for (const s of r.suggestedPrices) {
              const btn = createEl('button', {
                className: 'suggest-chip-btn',
                text: `${formatYen(s.price)}（手取り ${formatYen(s.profit)}）`,
                attrs: { type: 'button' }
              });
              btn.addEventListener('click', () => {
                state.mode = 'forward';
                state.price = s.price;
                syncInputsFromState();
                persistPreferences();
                render();
                showToast(`${formatYen(s.price)}を順算モードにセットしました`);
              });
              chips.appendChild(btn);
            }
            suggestBox.appendChild(chips);
            card.appendChild(suggestBox);
          }
        }

        elComparisonList.appendChild(card);
      }
    }

    // --- Event Listeners ---
    [elInputAmount, elInputCost, elInputExtraPacking, elInputCustomShipping].forEach((inputEl) => {
      if (!inputEl) return;
      inputEl.addEventListener('focus', (e) => {
        if (typeof e.target.select === 'function') {
          e.target.select();
        }
      });
    });

    function stepAmount(delta) {
      const minVal = state.mode === 'forward' ? DATA.MIN_LISTING_PRICE : 0;
      const fallbackVal = state.mode === 'forward' ? DATA.DEFAULTS.price : DATA.DEFAULTS.targetProfit;
      const raw = state.mode === 'forward' ? state.price : state.targetProfit;
      const current = validatePrice(raw, minVal, DATA.MAX_PRICE) ?? fallbackVal;
      const next = Math.min(DATA.MAX_PRICE, Math.max(minVal, current + delta));
      if (state.mode === 'forward') {
        state.price = next;
      } else {
        state.targetProfit = next;
      }
      syncInputsFromState();
      persistPreferences();
      render();
    }

    if (elStepMinusBtn) {
      elStepMinusBtn.addEventListener('click', () => stepAmount(-100));
    }
    if (elStepPlusBtn) {
      elStepPlusBtn.addEventListener('click', () => stepAmount(100));
    }

    elModeTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.mode-btn');
      if (!btn || !ALLOWED_MODES.has(btn.dataset.mode)) return;
      state.mode = btn.dataset.mode;
      syncInputsFromState();
      persistPreferences();
      render();
    });

    elInputAmount.addEventListener('input', (e) => {
      if (state.mode === 'forward') {
        state.price = e.target.value;
      } else {
        state.targetProfit = e.target.value;
      }
      elQuickAmounts.querySelectorAll('.quick-btn').forEach((btn) => {
        btn.setAttribute('aria-pressed', String(Number(e.target.value) === Number(btn.dataset.amount)));
      });
      persistPreferences();
      render();
    });

    elQuickAmounts.addEventListener('click', (e) => {
      const btn = e.target.closest('.quick-btn');
      if (!btn) return;
      const val = Number(btn.dataset.amount);
      if (!DATA.QUICK_AMOUNTS.includes(val)) return;
      if (state.mode === 'forward') {
        state.price = val;
      } else {
        state.targetProfit = val;
      }
      syncInputsFromState();
      persistPreferences();
      render();
    });

    elShippingSelect.addEventListener('change', (e) => {
      const val = e.target.value;
      if (!Object.prototype.hasOwnProperty.call(PRESET_MAP, val)) return;
      state.shippingId = val;
      syncInputsFromState();
      persistPreferences();
      render();
    });

    elInputCustomShipping.addEventListener('input', (e) => {
      state.customShipping = e.target.value;
      persistPreferences();
      render();
    });

    elInputCost.addEventListener('input', (e) => {
      state.cost = e.target.value;
      persistPreferences();
      render();
    });

    elInputExtraPacking.addEventListener('input', (e) => {
      state.extraPacking = e.target.value;
      persistPreferences();
      render();
    });

    elRakumaTiers.addEventListener('click', (e) => {
      const btn = e.target.closest('.tier-btn');
      if (!btn) return;
      const rate = Number(btn.dataset.rate);
      if (!ALLOWED_RAKUMA_RATES.has(rate)) return;
      state.rakumaRate = rate;
      syncInputsFromState();
      persistPreferences();
      render();
    });

    elIncludeBox.addEventListener('change', (e) => {
      state.includeBox = Boolean(e.target.checked);
      persistPreferences();
      render();
    });

    elSavePrefs.addEventListener('change', (e) => {
      state.savePrefs = Boolean(e.target.checked);
      persistPreferences();
      showToast(state.savePrefs ? '入力条件の保存を有効にしました' : '保存データを削除しました');
    });

    if (elSortOrderBtn) {
      elSortOrderBtn.addEventListener('click', () => {
        state.sortByBest = !state.sortByBest;
        syncInputsFromState();
        persistPreferences();
        render();
      });
    }

    elResetBtn.addEventListener('click', () => {
      const keepSave = state.savePrefs;
      const keepSort = state.sortByBest;
      Object.assign(state, DATA.DEFAULTS, { savePrefs: keepSave, sortByBest: keepSort });
      syncInputsFromState();
      persistPreferences();
      render();
      showToast('入力条件をリセットしました');
    });

    if (elCopyBtn) {
      elCopyBtn.addEventListener('click', async () => {
        if (!lastCopyText) return;
        try {
          if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
            await global.navigator.clipboard.writeText(lastCopyText);
          } else {
            const ta = createEl('textarea', {
              attrs: { 'aria-hidden': 'true' }
            });
            ta.value = lastCopyText;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
          }
          showToast('計算結果をクリップボードにコピーしました');
        } catch {
          showToast('コピーに失敗しました');
        }
      });
    }

    document.querySelectorAll('.faq-trigger').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('aria-controls');
        const panel = targetId ? document.getElementById(targetId) : null;
        if (!panel) return;
        const expanded = btn.getAttribute('aria-expanded') === 'true';
        btn.setAttribute('aria-expanded', String(!expanded));
        panel.hidden = expanded;
        const icon = btn.querySelector('.accordion-icon');
        if (icon) icon.textContent = expanded ? '＋' : '－';
      });
    });

    populateShippingSelect();
    syncInputsFromState();
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(typeof window !== 'undefined' ? window : globalThis);
