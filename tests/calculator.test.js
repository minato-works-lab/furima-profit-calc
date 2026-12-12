'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

function loadEngine() {
  const feeCode = fs.readFileSync(path.join(ROOT, 'data', 'fee-rules.js'), 'utf8');
  const appCode = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');
  const ctx = { window: {} };
  ctx.globalThis = ctx.window;
  vm.runInNewContext(feeCode, ctx);
  vm.runInNewContext(appCode, ctx);
  return {
    DATA: ctx.window.FURIMA_PROFIT_DATA,
    ENGINE: ctx.window.FURIMA_PROFIT_ENGINE
  };
}

function createDomSandbox(initialStorage = {}, initialSearch = '') {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const storageMap = new Map(Object.entries(initialStorage));
  const listeners = new Map();
  let clipboardText = '';

  class ElementMock {
    constructor(tagName, id = null) {
      this.tagName = tagName.toUpperCase();
      this.id = id;
      this.children = [];
      this.parentNode = null;
      this.attrs = {};
      this.dataset = {};
      this.style = {};
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this.value = '';
      this.min = '';
      this.max = '';
      this._textContent = '';
      this._classSet = new Set();
      this._listeners = {};
    }

    set className(val) {
      this._classSet = new Set(String(val).split(/\s+/).filter(Boolean));
    }
    get className() {
      return [...this._classSet].join(' ');
    }
    get classList() {
      const self = this;
      return {
        add: (...cls) => cls.forEach((c) => self._classSet.add(c)),
        remove: (...cls) => cls.forEach((c) => self._classSet.delete(c)),
        contains: (c) => self._classSet.has(c),
        toggle: (c, force) => {
          if (force === undefined) {
            if (self._classSet.has(c)) self._classSet.delete(c);
            else self._classSet.add(c);
          } else if (force) self._classSet.add(c);
          else self._classSet.delete(c);
        }
      };
    }

    set textContent(v) {
      this._textContent = String(v);
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }

    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'id') this.id = String(v);
      if (k === 'class') this.className = String(v);
      if (k.startsWith('data-')) this.dataset[k.slice(5)] = String(v);
    }
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    }

    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      child.parentNode = null;
      return child;
    }
    get firstChild() {
      return this.children[0] || null;
    }

    addEventListener(type, fn) {
      if (!this._listeners[type]) this._listeners[type] = [];
      this._listeners[type].push(fn);
    }
    dispatchEvent(evt) {
      const event = {
        target: this,
        currentTarget: this,
        ...evt
      };
      let curr = this;
      while (curr) {
        for (const fn of curr._listeners[event.type] || []) {
          fn(event);
        }
        curr = curr.parentNode;
      }
    }

    closest(selector) {
      let curr = this;
      while (curr) {
        if (selector.startsWith('.') && curr._classSet.has(selector.slice(1))) return curr;
        curr = curr.parentNode;
      }
      return null;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    querySelectorAll(selector) {
      const out = [];
      const visit = (node) => {
        for (const child of node.children) {
          if (selector.startsWith('.') && child._classSet.has(selector.slice(1))) {
            out.push(child);
          }
          visit(child);
        }
      };
      visit(this);
      return out;
    }
    focus() {}
    select() {}
    scrollIntoView() {}
  }

  const byId = new Map();
  const root = new ElementMock('body');

  function makeStaticEl(tag, id, extra = {}) {
    const el = new ElementMock(tag, id);
    Object.assign(el, extra);
    if (id) byId.set(id, el);
    root.appendChild(el);
    return el;
  }

  const modeTabs = makeStaticEl('div', 'mode-tabs');
  for (const mode of ['forward', 'reverse']) {
    const b = new ElementMock('button');
    b.className = 'mode-btn';
    b.setAttribute('data-mode', mode);
    modeTabs.appendChild(b);
  }
  makeStaticEl('label', 'amount-label');
  makeStaticEl('span', 'sample-input-badge', { hidden: false });
  makeStaticEl('button', 'step-minus-btn');
  makeStaticEl('input', 'input-amount', { value: '3000' });
  makeStaticEl('button', 'step-plus-btn');
  const quickAmounts = makeStaticEl('div', 'quick-amounts');
  for (const amt of ['1000', '3000', '5000', '10000']) {
    const b = new ElementMock('button');
    b.className = 'quick-btn';
    b.setAttribute('data-amount', amt);
    quickAmounts.appendChild(b);
  }
  makeStaticEl('button', 'reset-btn');
  makeStaticEl('select', 'shipping-select', { value: 'nekopos' });
  makeStaticEl('div', 'custom-shipping-wrap', { hidden: true });
  makeStaticEl('input', 'input-custom-shipping', { value: '210' });
  makeStaticEl('input', 'input-cost', { value: '' });
  makeStaticEl('input', 'input-extra-packing', { value: '' });
  const rakumaTiers = makeStaticEl('div', 'rakuma-tiers');
  for (const r of ['10', '9', '8', '7', '6', '4.5']) {
    const b = new ElementMock('button');
    b.className = 'tier-btn';
    b.setAttribute('data-rate', r);
    rakumaTiers.appendChild(b);
  }
  makeStaticEl('p', 'rakuma-condition');
  makeStaticEl('input', 'opt-include-box', { checked: true });
  makeStaticEl('input', 'opt-save-prefs', { checked: false });
  makeStaticEl('div', 'best-result-container', { className: 'status-slot is-empty' });
  makeStaticEl('section', 'comparison-section');
  makeStaticEl('h2', 'comparison-heading', { tabIndex: -1 });
  makeStaticEl('span', 'comparison-order-note');
  makeStaticEl('span', 'advanced-summary-meta');
  const advancedDetails = makeStaticEl('details', 'advanced-options', { open: false });
  const advancedSummary = new ElementMock('summary');
  advancedSummary.className = 'advanced-summary';
  advancedDetails.appendChild(advancedSummary);
  const closeAdvancedBtn = makeStaticEl('button', 'close-advanced-btn');
  advancedDetails.appendChild(closeAdvancedBtn);
  makeStaticEl('div', 'comparison-list');
  makeStaticEl('button', 'copy-result-btn');
  makeStaticEl('div', 'mobile-sticky-bar', { className: 'mobile-sticky-bar is-hidden' });
  makeStaticEl('div', 'toast');

  const faqCount = (html.match(/class="faq-trigger"/g) || []).length;
  for (let i = 1; i <= faqCount; i += 1) {
    const panel = makeStaticEl('div', `faq-panel-${i}`, { hidden: true });
    const trigger = makeStaticEl('button', null);
    trigger.className = 'faq-trigger';
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', panel.id);
    const icon = new ElementMock('span');
    icon.className = 'chevron-icon';
    trigger.appendChild(icon);
  }

  const documentMock = {
    readyState: 'loading',
    body: root,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new ElementMock(tag),
    querySelectorAll: (sel) => root.querySelectorAll(sel),
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    execCommand: () => true
  };

  let intersectionCb = null;
  class IntersectionObserverMock {
    constructor(cb) {
      intersectionCb = cb;
    }
    observe() {}
    disconnect() {}
  }

  const windowMock = {
    document: documentMock,
    location: { search: initialSearch },
    URLSearchParams,
    IntersectionObserver: IntersectionObserverMock,
    matchMedia: () => ({ matches: false }),
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k)
    },
    navigator: {
      clipboard: {
        writeText: async (text) => {
          clipboardText = text;
        }
      }
    },
    setTimeout,
    clearTimeout
  };
  windowMock.window = windowMock;
  windowMock.globalThis = windowMock;

  const feeCode = fs.readFileSync(path.join(ROOT, 'data', 'fee-rules.js'), 'utf8');
  const appCode = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');
  vm.runInNewContext(feeCode, windowMock);
  vm.runInNewContext(appCode, windowMock);

  for (const fn of listeners.get('DOMContentLoaded') || []) fn();

  return {
    window: windowMock,
    document: documentMock,
    storageMap,
    getClipboard: () => clipboardText,
    triggerIntersection: (isIntersecting, top = 100) => {
      if (intersectionCb) {
        intersectionCb([{ isIntersecting, boundingClientRect: { top } }]);
      }
    }
  };
}

test('calcFee: Mercari 10%, Rakuma 6-tier (10%~4.5%), Yahoo! 4.54% round + 10% tax floor', () => {
  const { ENGINE } = loadEngine();

  // Mercari
  assert.equal(ENGINE.calcFee('mercari', 300, 10), 30);
  assert.equal(ENGINE.calcFee('mercari', 999, 10), 99);
  assert.equal(ENGINE.calcFee('mercari', 3000, 10), 300);

  // Rakuma 6 tiers
  assert.equal(ENGINE.calcFee('rakuma', 3000, 10), 300);
  assert.equal(ENGINE.calcFee('rakuma', 3000, 9), 270);
  assert.equal(ENGINE.calcFee('rakuma', 3000, 8), 240);
  assert.equal(ENGINE.calcFee('rakuma', 3000, 7), 210);
  assert.equal(ENGINE.calcFee('rakuma', 3000, 6), 180);
  assert.equal(ENGINE.calcFee('rakuma', 3000, 4.5), 135);
  assert.equal(ENGINE.calcFee('rakuma', 999, 4.5), 44); // 44.955 -> 44

  // Yahoo! Flea Market (round(price * 0.0454) * 1.1 floored)
  // 3000 * 0.0454 = 136.2 -> 136 -> 136 * 1.1 = 149.6 -> 149 (1 yen less than 5% = 150)
  assert.equal(ENGINE.calcFee('yahoo', 3000, 10), 149);
  // 1000 * 0.0454 = 45.4 -> 45 -> 45 * 1.1 = 49.5 -> 49
  assert.equal(ENGINE.calcFee('yahoo', 1000, 10), 49);
  // 300 * 0.0454 = 13.62 -> 14 -> 14 * 1.1 = 15.4 -> 15
  assert.equal(ENGINE.calcFee('yahoo', 300, 10), 15);
});

test('calcForward: profit, margin, 10% discount simulation, and break-even price', () => {
  const { ENGINE } = loadEngine();

  const res = ENGINE.calcForward('mercari', {
    price: 3000,
    shipping: 210,
    cost: 500,
    extraPacking: 40,
    rakumaRate: 10
  });

  // 3000 - 300 - 210 - 540 = 1950
  assert.equal(res.fee, 300);
  assert.equal(res.profit, 1950);
  assert.equal(res.margin, 65);
  // 10% off -> 2700 -> fee 270 -> 2700 - 270 - 210 - 540 = 1680
  assert.equal(res.discountedPrice, 2700);
  assert.equal(res.discountedProfit, 1680);
  // Break-even: min p >= 300 where p - floor(p*0.1) >= 750 -> p = 834 (834 - 83 = 751 >= 750; 833 - 83 = 750 -> wait 833-83=750!)
  assert.equal(res.breakEvenPrice, 833);
  assert.ok(
    res.breakEvenPrice - ENGINE.calcFee('mercari', res.breakEvenPrice, 10) - 750 >= 0
  );
  assert.ok(
    res.breakEvenPrice - 1 - ENGINE.calcFee('mercari', res.breakEvenPrice - 1, 10) - 750 < 0
  );
});

test('calcReverse: minimum exact listing price (ceil 1 yen) and suggested prices', () => {
  const { ENGINE } = loadEngine();

  for (const platform of ['mercari', 'rakuma', 'yahoo']) {
    for (const targetProfit of [0, 500, 1950, 3000, 12345]) {
      const res = ENGINE.calcReverse(platform, {
        targetProfit,
        shipping: 210,
        cost: 300,
        extraPacking: 20,
        rakumaRate: 6
      });
      assert.ok(res.requiredPrice >= 300);
      assert.ok(res.actualProfit >= targetProfit, `${platform} target ${targetProfit}`);
      if (res.requiredPrice > 300) {
        const prev = res.requiredPrice - 1;
        const prevProfit = prev - ENGINE.calcFee(platform, prev, 6) - (210 + 300 + 20);
        assert.ok(prevProfit < targetProfit, `${platform} should be minimal at ${res.requiredPrice}`);
      }
      for (const s of res.suggestedPrices) {
        assert.ok(s.price >= res.requiredPrice);
        assert.ok(s.profit >= targetProfit);
      }
    }
  }
});

test('validation helpers: reject empty, NaN, Infinity, decimals, negative, scientific notation', () => {
  const { ENGINE } = loadEngine();

  assert.equal(ENGINE.validatePrice('', 300, 9999999), null);
  assert.equal(ENGINE.validatePrice('299', 300, 9999999), null);
  assert.equal(ENGINE.validatePrice('300', 300, 9999999), 300);
  assert.equal(ENGINE.validatePrice('300.5', 300, 9999999), null);
  assert.equal(ENGINE.validatePrice('1e3', 300, 9999999), null);
  assert.equal(ENGINE.validatePrice('Infinity', 300, 9999999), null);
  assert.equal(ENGINE.validatePrice('-100', 0, 9999999), null);
  assert.equal(ENGINE.validateNonNegativeInt('', 9999999), 0);
  assert.equal(ENGINE.validateNonNegativeInt('-1', 9999999), null);
});

test('UI integration: status slot, mode switch, Rakuma tiers, sticky bar, copy, and opt-in storage', async () => {
  const sb = createDomSandbox();
  const best = sb.document.getElementById('best-result-container');
  const list = sb.document.getElementById('comparison-list');
  const copyBtn = sb.document.getElementById('copy-result-btn');
  const stickyBar = sb.document.getElementById('mobile-sticky-bar');
  const orderNote = sb.document.getElementById('comparison-order-note');

  // Default: 3000 yen, Nekopos, Rakuma 10% -> Yahoo (149 fee + 210 ship = 359, profit 2641) wins
  // Status slot stays hidden/empty in normal valid profitable state
  const sampleBadge = sb.document.getElementById('sample-input-badge');
  assert.equal(sampleBadge.hidden, false);
  assert.equal(best.classList.contains('is-empty'), true);
  assert.equal(best.textContent, '');
  assert.equal(list.children.length, 3);
  assert.ok(list.children[0].textContent.includes('Yahoo!フリマ'));
  assert.ok(list.children[0].textContent.includes('2,641円'));
  assert.ok(list.children[0].textContent.includes('メルカリより151円多い'));
  assert.equal(list.children[2].querySelector('.compare-diff-line'), null);
  assert.ok(stickyBar.textContent.includes('Yahoo!フリマ'));
  assert.ok(stickyBar.textContent.includes('2,641円'));
  assert.ok(stickyBar.textContent.includes('2位：ラクマ 2,500円'));
  assert.ok(stickyBar.textContent.includes('比較を見る ↓'));
  assert.equal(orderNote.textContent, '手取りが多い順');

  // IntersectionObserver toggles sticky bar visibility and directional arrow
  sb.triggerIntersection(true, 100);
  assert.equal(stickyBar.classList.contains('is-hidden'), true);
  assert.equal(stickyBar.getAttribute('aria-hidden'), 'true');
  sb.triggerIntersection(false, -120);
  assert.equal(stickyBar.classList.contains('is-hidden'), false);
  assert.equal(stickyBar.getAttribute('aria-hidden'), 'false');
  assert.ok(stickyBar.textContent.includes('比較を見る ↑'));
  sb.triggerIntersection(false, 680);
  assert.ok(stickyBar.textContent.includes('比較を見る ↓'));

  // Switch Rakuma tier to 4.5% -> Rakuma (135 fee + 200 ship = 335, profit 2665) wins; sample badge stays visible until price changes
  const tier45 = sb.document
    .getElementById('rakuma-tiers')
    .querySelectorAll('.tier-btn')
    .find((b) => b.dataset.rate === '4.5');
  tier45.dispatchEvent({ type: 'click' });
  assert.equal(sampleBadge.hidden, false);
  assert.ok(list.children[0].textContent.includes('楽天ラクマ'));
  assert.ok(list.children[0].textContent.includes('2,665円'));
  assert.ok(stickyBar.textContent.includes('楽天ラクマ'));
  assert.ok(stickyBar.textContent.includes('2,665円'));

  // Price adjustment hides sample badge
  sb.document.getElementById('step-plus-btn').dispatchEvent({ type: 'click' });
  assert.equal(sampleBadge.hidden, true);
  sb.document.getElementById('reset-btn').dispatchEvent({ type: 'click' });
  assert.equal(sampleBadge.hidden, false);
  tier45.dispatchEvent({ type: 'click' });

  // Switch to reverse mode
  const revBtn = sb.document
    .getElementById('mode-tabs')
    .querySelectorAll('.mode-btn')
    .find((b) => b.dataset.mode === 'reverse');
  revBtn.dispatchEvent({ type: 'click' });
  assert.equal(best.classList.contains('is-empty'), true);
  assert.equal(orderNote.textContent, '出品価格が安い順');
  assert.ok(list.children[0].textContent.includes('最安出品'));
  assert.ok(list.textContent.includes('おすすめ出品価格'));
  assert.ok(stickyBar.textContent.includes('最安必要売価'));

  // Copy works
  await copyBtn.dispatchEvent({ type: 'click' });
  assert.ok(sb.getClipboard().includes('目標手取り'));

  // Invalid input shows error in status slot, clears list, disables copy
  const amtInput = sb.document.getElementById('input-amount');
  amtInput.value = '-50';
  amtInput.dispatchEvent({ type: 'input' });
  assert.equal(list.children.length, 0);
  assert.equal(copyBtn.disabled, true);
  assert.equal(best.classList.contains('is-empty'), false);
  assert.ok(best.textContent.includes('入力値を確認してください'));

  // Opt-in localStorage off by default, writes only when checked, deletes when unchecked
  assert.equal(sb.storageMap.size, 0);
  const saveToggle = sb.document.getElementById('opt-save-prefs');
  saveToggle.checked = true;
  saveToggle.dispatchEvent({ type: 'change' });
  assert.equal(sb.storageMap.size, 1);

  saveToggle.checked = false;
  saveToggle.dispatchEvent({ type: 'change' });
  assert.equal(sb.storageMap.size, 0);

  // Corrupted storage falls back cleanly
  const sbCorrupt = createDomSandbox({
    furima_profit_prefs_v1: '{"savePrefs":true,"mode":"<script>","price":"NaN","rakumaRate":999}'
  });
  assert.equal(sbCorrupt.document.getElementById('best-result-container').classList.contains('is-empty'), true);
  assert.ok(sbCorrupt.document.getElementById('comparison-list').children[0].textContent.includes('2,641円'));
});

test('UX improvements: URL params, comma & IME input, steppers, Yahoo toggle, suggest tap, deficit sticky bar', () => {
  // 1. URL parameters override defaults, ignore invalid params, and hide sample badge on valid handoff
  const sbUrl = createDomSandbox({}, '?shipping=post_mini&price=4500&rakuma=6');
  assert.equal(sbUrl.document.getElementById('sample-input-badge').hidden, true);
  assert.equal(sbUrl.document.getElementById('shipping-select').value, 'post_mini');
  assert.equal(sbUrl.document.getElementById('input-amount').value, '4,500');
  assert.equal(sbUrl.document.getElementById('input-cost').value, '');
  assert.ok(sbUrl.document.getElementById('rakuma-condition').textContent.includes('10回以上かつ50,000円以上'));

  const sbBadUrl = createDomSandbox({}, '?shipping=evil&price=10&rakuma=1e1&box=abc');
  assert.equal(sbBadUrl.document.getElementById('shipping-select').value, 'nekopos');
  assert.equal(sbBadUrl.document.getElementById('input-amount').value, '3,000');
  assert.equal(sbBadUrl.document.getElementById('opt-include-box').checked, true);

  const sbBoxOff = createDomSandbox({}, '?shipping=post_mini&box=0');
  assert.equal(sbBoxOff.document.getElementById('shipping-select').value, 'post_mini');
  assert.equal(sbBoxOff.document.getElementById('opt-include-box').checked, false);
  const boxOffText = sbBoxOff.document.getElementById('comparison-list').children[0].textContent;
  assert.ok(boxOffText.includes('送料（資材費除く）'));
  assert.ok(boxOffText.includes('160円'));

  const sbBoxOn = createDomSandbox({}, '?shipping=post_mini&box=1');
  assert.equal(sbBoxOn.document.getElementById('sample-input-badge').hidden, false);
  assert.equal(sbBoxOn.document.getElementById('advanced-summary-meta').textContent, 'ポストmini・ラクマ10%・資材込');
  assert.equal(sbBoxOn.document.getElementById('opt-include-box').checked, true);
  const boxOnText = sbBoxOn.document.getElementById('comparison-list').children[0].textContent;
  assert.ok(boxOnText.includes('送料（資材込）'));
  assert.ok(boxOnText.includes('180円'));

  // 2. Steppers (-100 / +100) keep comma formatting and clamp lower bound at 300
  const sb = createDomSandbox();
  const amtInput = sb.document.getElementById('input-amount');
  const minusBtn = sb.document.getElementById('step-minus-btn');
  const plusBtn = sb.document.getElementById('step-plus-btn');

  plusBtn.dispatchEvent({ type: 'click' });
  assert.equal(amtInput.value, '3,100');
  minusBtn.dispatchEvent({ type: 'click' });
  assert.equal(amtInput.value, '3,000');

  // Focus strips comma, blur restores comma, full-width IME digits normalize
  amtInput.dispatchEvent({ type: 'focus' });
  assert.equal(amtInput.value, '3000');
  amtInput.value = '４，５００';
  amtInput.dispatchEvent({ type: 'input' });
  amtInput.dispatchEvent({ type: 'blur' });
  assert.equal(amtInput.value, '4,500');

  amtInput.value = '350';
  amtInput.dispatchEvent({ type: 'input' });
  minusBtn.dispatchEvent({ type: 'click' });
  assert.equal(amtInput.value, '300');

  // 3. Empty cost behaves as 0 & status slot stays empty
  const costInput = sb.document.getElementById('input-cost');
  costInput.value = '';
  costInput.dispatchEvent({ type: 'input' });
  assert.equal(sb.document.getElementById('best-result-container').classList.contains('is-empty'), true);

  // 4. Yahoo tooltip collapse (closed by default, placed after main metric so value never shifts)
  const list = sb.document.getElementById('comparison-list');
  const yahooCard = list.children[0];
  const yahooTipBtn = list.querySelectorAll('.tooltip-badge')[0];
  assert.equal(yahooTipBtn.textContent, '手数料の端数計算');
  const yahooCollapse = list.querySelectorAll('.yahoo-tooltip-collapse')[0];
  assert.equal(yahooTipBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(yahooCollapse.classList.contains('is-open'), false);
  assert.equal(yahooCollapse.getAttribute('aria-hidden'), 'true');
  const mainMetricIdx = yahooCard.children.findIndex((c) => c.classList.contains('compare-main-metric'));
  const diffLineEl = yahooCard.querySelector('.compare-diff-line');
  const diffLineIdx = yahooCard.children.indexOf(diffLineEl);
  const feeMetaEl = list.querySelectorAll('.compare-fee-rule')[0];
  const feeMetaIdx = yahooCard.children.indexOf(feeMetaEl);
  const noteIdx = yahooCard.children.indexOf(yahooCollapse);
  assert.ok(
    mainMetricIdx >= 0 && diffLineIdx > mainMetricIdx && feeMetaIdx > diffLineIdx && noteIdx > feeMetaIdx,
    'Card elements must order: main metric -> diff line -> fee meta -> Yahoo note'
  );
  yahooTipBtn.dispatchEvent({ type: 'click' });
  assert.equal(yahooTipBtn.getAttribute('aria-expanded'), 'true');
  assert.equal(yahooCollapse.classList.contains('is-open'), true);
  assert.equal(yahooCollapse.getAttribute('aria-hidden'), 'false');

  // Verify default Rakuma condition copy & hypothetical row divider class
  assert.equal(sb.document.getElementById('rakuma-condition').textContent, '選択中の条件：初期（基準未満）');
  const hypoRows = yahooCard.querySelectorAll('.is-hypothetical');
  assert.equal(hypoRows.length, 1);
  assert.ok(hypoRows[0].textContent.includes('10%値下げ時'));

  // 4b. Sticky bar stays hidden whenever 1st card is visible, even if advanced options is open
  const advOptions = sb.document.getElementById('advanced-options');
  const closeAdvBtn = sb.document.getElementById('close-advanced-btn');
  const stickyBar = sb.document.getElementById('mobile-sticky-bar');
  sb.triggerIntersection(true, 100);
  assert.equal(stickyBar.classList.contains('is-hidden'), true);
  advOptions.open = true;
  advOptions.dispatchEvent({ type: 'toggle' });
  assert.equal(stickyBar.classList.contains('is-hidden'), true);
  sb.triggerIntersection(false, 700);
  assert.equal(stickyBar.classList.contains('is-hidden'), false);
  assert.equal(stickyBar.getAttribute('aria-hidden'), 'false');
  assert.ok(stickyBar.textContent.includes('2位：ラクマ 70円'));
  closeAdvBtn.dispatchEvent({ type: 'click' });
  assert.equal(advOptions.open, false);

  // 5. Results remain sorted best-first with dynamic order note
  amtInput.value = '3,000';
  amtInput.dispatchEvent({ type: 'input' });
  assert.ok(list.children[0].textContent.includes('Yahoo!フリマ'));
  assert.equal(sb.document.getElementById('comparison-order-note').textContent, '手取りが多い順');

  // 6. Reverse mode suggest chip click switches to forward mode
  const revBtn = sb.document
    .getElementById('mode-tabs')
    .querySelectorAll('.mode-btn')
    .find((b) => b.dataset.mode === 'reverse');
  revBtn.dispatchEvent({ type: 'click' });
  const suggestBtn = list.querySelectorAll('.suggest-chip-btn')[0];
  assert.ok(suggestBtn, 'Suggest chip button should render in reverse mode');
  suggestBtn.dispatchEvent({ type: 'click' });
  assert.ok(sb.document.getElementById('amount-label').textContent.includes('販売予定価格'));

  // 7. Deficit shows shortened status slot, neutral deficit diff, switches sticky bar to deficit state, recovery restores healthy state
  const best = sb.document.getElementById('best-result-container');
  amtInput.value = '3,000';
  amtInput.dispatchEvent({ type: 'input' });
  costInput.value = '5000';
  costInput.dispatchEvent({ type: 'input' });
  assert.equal(best.classList.contains('is-empty'), false);
  assert.ok(best.textContent.includes('3社とも赤字です'));
  assert.ok(best.textContent.includes('5,483円以上で出品すると黒字になります'));
  const deficitDiff = list.children[0].querySelector('.compare-diff-line');
  assert.ok(deficitDiff && deficitDiff.classList.contains('is-neutral-diff'));
  assert.equal(deficitDiff.textContent, 'メルカリより損失が151円少ない');
  assert.equal(stickyBar.classList.contains('is-deficit'), true);
  assert.ok(stickyBar.textContent.includes('赤字（最少損失）'));
  assert.ok(stickyBar.textContent.includes('2位：ラクマ -2,500円'));
  assert.equal(stickyBar.textContent.includes('最高手取り'), false);

  const recoveryBtn = best.querySelectorAll('.recovery-btn')[0];
  assert.ok(recoveryBtn, 'Deficit recovery button should render in top warning slot when all 3 are in deficit');
  assert.equal(list.querySelectorAll('.recovery-btn').length, 0, 'Duplicate per-card recovery buttons should be hidden when all 3 are in deficit');
  recoveryBtn.dispatchEvent({ type: 'click' });
  assert.ok(Number(amtInput.value.replace(/,/g, '')) > 5000);
  assert.equal(best.classList.contains('is-empty'), true);
  assert.equal(stickyBar.classList.contains('is-deficit'), false);

  // 8. 1st-place tie awards 同額最高手取り to all tied cards + sticky bar tie label; custom tie shows メルカリと同額
  const sbTieBest = createDomSandbox({}, '?shipping=nekopos&price=330&rakuma=8');
  const tieBestCards = sbTieBest.document.getElementById('comparison-list').querySelectorAll('.is-best');
  assert.equal(tieBestCards.length, 2);
  assert.ok(tieBestCards[0].textContent.includes('同額最高手取り'));
  assert.ok(tieBestCards[1].textContent.includes('同額最高手取り'));
  const tieSticky = sbTieBest.document.getElementById('mobile-sticky-bar');
  assert.ok(tieSticky.textContent.includes('同額最高手取り（2社）'));
  assert.ok(tieSticky.textContent.includes('同額：'));
  assert.equal(sbTieBest.document.getElementById('sample-input-badge').hidden, true);
  sbTieBest.document.getElementById('reset-btn').dispatchEvent({ type: 'click' });
  assert.equal(sbTieBest.document.getElementById('sample-input-badge').hidden, false);

  const sbTie = createDomSandbox({}, '?shipping=custom&customShipping=0&price=3000&rakuma=10');
  const tieDiffs = sbTie.document.getElementById('comparison-list').querySelectorAll('.compare-diff-line');
  assert.ok(tieDiffs.some((el) => el.textContent === 'メルカリと同額' && el.classList.contains('is-neutral-diff')));
});
