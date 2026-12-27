'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const SHIPPING_ROOT = path.resolve(ROOT, '..', 'furima-shipping-calc');

function loadProfitData() {
  const code = fs.readFileSync(path.join(ROOT, 'data', 'fee-rules.js'), 'utf8');
  const ctx = { window: {} };
  ctx.globalThis = ctx.window;
  vm.runInNewContext(code, ctx);
  return ctx.window.FURIMA_PROFIT_DATA;
}

function loadShippingData() {
  const code = fs.readFileSync(path.join(SHIPPING_ROOT, 'data', 'shipping-rates.js'), 'utf8');
  const ctx = { window: {} };
  ctx.globalThis = ctx.window;
  vm.runInNewContext(code, ctx);
  return ctx.window.FURIMA_DATA;
}

test('fee-rules.js: schema and sync with furima-shipping-calc shipping-rates.js', () => {
  const data = loadProfitData();
  const shipData = loadShippingData();

  assert.ok(data, 'FURIMA_PROFIT_DATA should be defined');
  assert.ok(Object.isFrozen(data), 'FURIMA_PROFIT_DATA should be frozen');
  assert.equal(data.MIN_LISTING_PRICE, 300);
  assert.deepEqual([...data.PLATFORM_ORDER], ['mercari', 'rakuma', 'yahoo']);
  assert.deepEqual(
    Array.from(data.RAKUMA_TIERS, (t) => t.rate),
    [10, 9, 8, 7, 6, 4.5]
  );
  assert.deepEqual([...data.QUICK_AMOUNTS], [1000, 3000, 5000, 10000]);

  const shipById = Object.fromEntries(shipData.METHODS.map((m) => [m.id, m]));
  const syncMap = {
    post_mini: { mercari: 'm_post_mini', rakuma: 'r_post_mini', yahoo: 'y_post_mini' },
    nekopos: { mercari: 'm_nekopos', rakuma: 'r_nekopos', yahoo: 'y_nekopos' },
    post_seal: { mercari: 'm_post_seal', rakuma: 'r_post_seal', yahoo: 'y_post_seal' },
    yuplus: { mercari: 'm_yuplus', rakuma: 'r_yuplus', yahoo: 'y_yuplus' },
    compact: { mercari: 'm_compact', rakuma: 'r_compact', yahoo: 'y_compact' },
    tak60: { mercari: 'm_tak60', rakuma: 'r_tak60', yahoo: 'y_tak60' },
    tak80: { mercari: 'm_tak80', rakuma: 'r_tak80', yahoo: 'y_tak80' },
    tak100: { mercari: 'm_tak100', rakuma: 'r_tak100', yahoo: 'y_tak100' }
  };

  for (const [presetId, mapping] of Object.entries(syncMap)) {
    const preset = data.SHIPPING_PRESETS.find((p) => p.id === presetId);
    assert.ok(preset, `Preset ${presetId} must exist`);
    for (const [platform, methodId] of Object.entries(mapping)) {
      const m = shipById[methodId];
      assert.ok(m, `Method ${methodId} must exist in shipping-rates.js`);
      assert.equal(preset.rates[platform].fee, m.fee, `${presetId}.${platform}.fee mismatch`);
      assert.equal(preset.rates[platform].boxFee, m.boxFee, `${presetId}.${platform}.boxFee mismatch`);
    }
  }

  // Explicit Yahoo! Flea Market (Yamato) 2026-12-28 rate verification
  const byPreset = Object.fromEntries(data.SHIPPING_PRESETS.map((p) => [p.id, p]));
  assert.equal(byPreset.nekopos.rates.yahoo.fee, 210);
  assert.equal(byPreset.tak60.rates.yahoo.fee, 750);
  assert.equal(byPreset.compact.rates.yahoo.fee, 500);
  assert.equal(byPreset.compact.rates.yahoo.boxFee, 70);
  assert.equal(byPreset.tak80.rates.yahoo.fee, 880);
  assert.equal(byPreset.tak100.rates.yahoo.fee, 1080);
});

test('index.html: GSC, GA4/GTM, CSP, JSON-LD, PR10 links, sources, and sister link', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

  assert.ok(
    html.includes('<meta name="google-site-verification" content="q5-9e9ZIeL9qII5chOtDqOf5WzGTGsuzAVTVW-B_Khg" />'),
    'GSC verification tag must exist'
  );
  assert.ok(html.includes('https://www.googletagmanager.com/gtm.js?id=GTM-KCWZ9M5N'), 'GTM tag must exist');
  assert.ok(html.includes('http-equiv="Content-Security-Policy"'), 'CSP meta tag must exist');
  assert.ok(
    html.includes('frame-src https://www.googletagmanager.com https://googleads.g.doubleclick.net https://tpc.googlesyndication.com https://www.google.com https://ep2.adtrafficquality.google;'),
    'CSP must allow minimal GTM and AdSense frame-src'
  );
  for (const domain of [
    'https://pagead2.googlesyndication.com',
    'https://adservice.google.com',
    'https://tpc.googlesyndication.com',
    'https://googleads.g.doubleclick.net',
    'https://www.google.com',
    'https://ep1.adtrafficquality.google',
    'https://ep2.adtrafficquality.google',
    'https://csi.gstatic.com'
  ]) {
    assert.ok(html.includes(domain), `CSP missing AdSense domain ${domain}`);
  }
  assert.ok(html.includes('name="referrer" content="strict-origin-when-cross-origin"'));
  assert.ok(
    html.includes('<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-KCWZ9M5N" height="0" width="0" class="gtm-noscript" title="Google Tag Manager"></iframe></noscript>'),
    'GTM noscript iframe must use class="gtm-noscript" without inline style'
  );

  const scriptSrcs = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(scriptSrcs, [
    'https://www.googletagmanager.com/gtm.js?id=GTM-KCWZ9M5N',
    'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-8892239425269161',
    './data/fee-rules.js',
    './assets/js/app.js'
  ]);

  const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, 'JSON-LD script should exist');
  const ld = JSON.parse(ldMatch[1]);
  assert.equal(ld['@graph'].length, 2);
  assert.equal(ld['@graph'][0]['@type'], 'WebApplication');
  assert.equal(ld['@graph'][1]['@type'], 'FAQPage');
  assert.equal(ld['@graph'][1].mainEntity.length, 4);
  assert.equal((html.match(/class="faq-trigger"/g) || []).length, 4);

  const affMatches = [...html.matchAll(/<a\s+href="(https:\/\/(?:link\.amazon|a\.r10\.to)\/[^"]+)"([^>]*)>/g)];
  assert.equal(affMatches.length, 10, 'Must preserve all 10 affiliate links');
  for (const [, href, attrs] of affMatches) {
    assert.ok(attrs.includes('target="_blank"'), `Missing target="_blank" on ${href}`);
    assert.ok(attrs.includes('rel="noopener noreferrer sponsored"'), `Missing sponsored rel on ${href}`);
  }
  assert.ok(html.includes('PR</span>'));

  assert.ok(html.includes('https://minato-works-lab.github.io/furima-shipping-calc/'), 'Must link to sister tool');
  assert.ok(html.includes('送料計算へ →'), 'Same-tab sister link should use right arrow');
  assert.ok(html.includes('https://minato-works-lab.github.io/furima-template-maker/'), 'Must link to template maker');
  assert.ok(html.includes('出品文作成へ →'), 'Header nav must link to template maker');
  assert.ok(html.includes('https://help.jp.mercari.com/guide/articles/65/'));
  assert.ok(html.includes('https://support.yahoo-net.jp/SccPaypayfleamarket/s/article/H000008384'));
  assert.ok(html.includes('Minato Works'));
  assert.ok(html.includes('minato.works.lab@gmail.com'));
  assert.ok(html.includes('https://minato-works-lab.github.io/'), 'Must link to Minato Works portal');
  assert.ok(html.includes('https://minato-works-lab.github.io/privacy.html'), 'Must link to privacy policy');
  assert.ok(html.includes('href="https://x.com/minato_work_lab"'), 'Must link to official X account');
});

test('static SEO & asset files: favicon.svg, og-image.png, robots.txt, sitemap.xml', () => {
  const svg = fs.readFileSync(path.join(ROOT, 'favicon.svg'), 'utf8');
  assert.ok(svg.includes('<svg'));
  assert.ok(!/<script|onload=|javascript:|foreignObject/i.test(svg));

  const png = fs.readFileSync(path.join(ROOT, 'og-image.png'));
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);

  const robots = fs.readFileSync(path.join(ROOT, 'robots.txt'), 'utf8');
  assert.ok(robots.includes('Allow: /'));
  assert.ok(robots.includes('Sitemap: https://minato-works-lab.github.io/furima-profit-calc/sitemap.xml'));

  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes('<loc>https://minato-works-lab.github.io/furima-profit-calc/</loc>'));
});
