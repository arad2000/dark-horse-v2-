'use strict';
/* Round — home page carries two choices, not seven rows.
   Before any scroll: the name, the approved sentence, and the journey button.
   Sanjesh sits directly under it, in neutral colour.
   Everything else is gathered into one bright box, «گوشهٔ شهر», where each door
   keeps its own image and its own colour — never a gray list. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const shellSrc = fs.readFileSync('docs/shell.js', 'utf8');
const css = fs.readFileSync('docs/shell.css', 'utf8');
const index = fs.readFileSync('docs/index.html', 'utf8');

function home() {
  const nodes = {};
  const node = () => ({ innerHTML: '', style: {}, setAttribute() {}, focus() {},
    scrollIntoView() {}, classList: { add() {}, remove() {}, toggle() {} },
    querySelectorAll: () => [], querySelector: () => null, appendChild() {} });
  const values = new Map();
  const localStorage = { getItem: k => values.get(k) || null, setItem: (k, v) => values.set(k, v), removeItem: k => values.delete(k) };
  const document = { readyState: 'loading', getElementById: id => nodes[id] || (nodes[id] = node()),
    querySelectorAll: () => [], addEventListener() {}, body: node(), documentElement: node() };
  const ctx = { document, localStorage, console, Date,
    setTimeout: () => 1, setInterval: () => 1, clearInterval() {}, clearTimeout() {},
    navigator: {}, location: {}, window: null };
  ctx.window = ctx;
  ctx.addEventListener = () => {};
  ctx.scrollTo = () => {};
  ctx.dhHasCommercialRuntime = () => true;
  vm.createContext(ctx);
  vm.runInContext(shellSrc, ctx);
  ctx.DHShell.renderHome();
  return { markup: nodes.app.innerHTML, nodes };
}

const { markup, nodes } = home();

/* 1) first screen: name, the approved sentence, one gold action -------------- */
const brandPos = markup.indexOf('class="dh-regal-brand"');
const taglinePos = markup.indexOf('id="dh-regal-brand"');
const heroPos = markup.indexOf('class="dh-mk2-hero"');
const sanjeshPos = markup.indexOf('class="dh-home-sanjesh-entry"');
const cornerPos = markup.indexOf('dh-corner');
const sanjeshLinkPos = markup.indexOf('id="dh-sanjesh-box"');
assert.ok(brandPos > -1, 'the name block is on the home screen');
assert.ok(taglinePos > -1, 'the approved sentence has its own wrapper');
assert.ok(markup.includes('هدایت تحصیلی و انتخاب رشته بر اساس <strong class="dh-fardiyat">فردیت</strong>'),
  'the sentence reads exactly as approved, with فردیت bold');
assert.ok(heroPos > brandPos && sanjeshPos > heroPos, 'journey card, then Sanjesh, in that order');
assert.equal((markup.match(/class="dh-mk2-cta"/g) || []).length, 1, 'one journey button, not a menu');

/* 2) Sanjesh is below the journey and is not gold --------------------------- */
const sanjeshBlock = markup.slice(sanjeshPos, cornerPos);
assert.ok(/id="dh-open-sanjesh"/.test(sanjeshBlock), 'the Sanjesh door is there');
assert.ok(!/f0c040|d4af37|240,\s*192/.test(sanjeshBlock), 'the Sanjesh block carries no gold');

/* 3) the rest is one box, named گوشهٔ شهر -------------------------------- */
assert.ok(cornerPos > sanjeshPos, 'گوشهٔ شهر sits below the two first-screen choices');
assert.ok(markup.includes('dh-corner-title') && markup.includes('گوشهٔ شهر'), 'the box is named');
assert.ok(!markup.includes('dh-corner-sub'), 'the sentence under گوشهٔ شهر is removed');
const cornerBlock = markup.slice(cornerPos, sanjeshLinkPos);
assert.ok(!/پنج در|شش در|درِ دیگر|وقت خواستی/.test(cornerBlock),
  'the corner carries no door-count sentence: only the title');
const doors = [...cornerBlock.matchAll(/class="dh-corner-door dh-corner-([a-z]+)/g)].map(m => m[1]);
assert.deepEqual(doors, ['spark', 'stories', 'wisdom', 'parents', 'guide'],
  'exactly five module doors, none dropped');
assert.ok(/class="dh-sanjesh-box dh-sanjesh-line dh-corner-link is-flat has-title-only"/.test(cornerBlock),
  'the official Sanjesh link is the sixth tile, shaped like the other title-only tiles');

/* 4) every door keeps its own image and its own colour ---------------------- */
const doorIds = ['dh-open-spark', 'dh-open-stories', 'dh-open-poems', 'dh-open-parents', 'dh-open-guide'];
for (const id of doorIds) {
  assert.ok(cornerBlock.includes('id="' + id + '"'), 'door exists: ' + id);
  assert.equal(typeof nodes[id].onclick, 'function', 'door is wired: ' + id);
}
/* No door carries a colour of its own any more: the picture is the colour. */
assert.ok(!/--door-a|--door-b/.test(css), 'no per-door colour variables remain');
assert.ok(!/\.dh-corner-(spark|stories|wisdom|parents|guide|daily)\s*\{/.test(css),
  'no per-door background rule remains');
/* Four photographic doors plus the flat guide door. Every picture runs edge to
   edge; the caption is a short dark strip, not a coloured panel. */
const images = [...cornerBlock.matchAll(/class="dh-corner-media"><img src="([^"]+)"/g)].map(m => m[1]);
assert.equal(images.length, 4, 'four photographic doors');
assert.equal(new Set(images).size, 4, 'the four doors keep four different pictures');
for (const file of ['spark-feature.jpg', 'stories-feature.jpg', 'wisdom-feature.jpg', 'parents-feature.jpg']) {
  assert.ok(images.some(src => src.includes(file)), 'door keeps its picture: ' + file);
}
assert.ok(/dh-open-guide[\s\S]*?dh-corner-media-flat[\s\S]*?ico-compass\.svg/.test(cornerBlock),
  'راهنما has no photograph: flat dark media only');
assert.ok(/\.dh-corner-media \{[^}]*position: absolute;[^}]*inset: 0;/.test(css),
  'each picture is pinned edge to edge on its card');
assert.ok(/\.dh-corner-door-t \{[^}]*background: linear-gradient\(180deg, rgba\(6, 7, 12, 0\)/.test(css),
  'the caption sits on a short dark fade, not a solid colour panel');
assert.ok(/\.dh-corner-media-flat \{[^}]*background: #14161f;/.test(css),
  'the guide card stays dark and takes no tint');

/* Size and light — the order for this round. */
assert.ok(/\.dh-corner-grid \{[^}]*grid-auto-rows: 132px;/.test(css),
  'one fixed row height, so every card is the same height');
assert.ok(/\.dh-corner-door,\n\.dh-corner-link \{[\s\S]*?height: 100%;[\s\S]*?min-height: 0;/.test(css),
  'the card fills its row instead of drifting to its own height');
assert.ok(!/min-height: 104px/.test(css), 'the old drifting min-height is gone');
assert.ok(/\.dh-corner-media img \{[\s\S]*?filter: brightness\(1\.16\)/.test(css),
  'pictures are a little brighter so the scene shows');
assert.ok(/\.dh-corner-door-t \{[\s\S]*?max-height: 46px;[\s\S]*?overflow: hidden;/.test(css),
  'the dark strip is short and cannot cover the whole picture');
assert.ok(/\.dh-corner-door-t \{[\s\S]*?justify-content: flex-end;/.test(css),
  'the caption sits at the bottom of its strip, so no line is clipped through the middle of a glyph');

/* ONE title per tile, and nothing else. Two lines were already too many over
 * artwork that prints its own words; three was unreadable. */
assert.ok(!/dh-corner-door-sub/.test(shellSrc), 'no sub-line exists any more');
assert.ok(!/dh-corner-door-pill/.test(shellSrc), 'no pill exists any more');
assert.ok(!/dh-corner-door-note/.test(shellSrc), 'no note line exists any more');
assert.ok(!/dh-corner-flat-note/.test(shellSrc), 'no note line on flat tiles either');
assert.ok(!/dh-corner-flat-label/.test(shellSrc), 'a flat tile uses the same single-title strip');

/* Every tile carries exactly one title element. */
/* The five doors share one markup function, so the source has one literal; the
 * Sanjesh tile is a second. Rendered, that is exactly six titles. */
const titleLiterals = (shellSrc.match(/class="dh-corner-door-title"/g) || []).length;
assert.strictEqual(titleLiterals, 2, 'the door helper and the Sanjesh tile each emit one title');
const doorsRendered = (cornerBlock.match(/class="dh-corner-door dh-corner-[a-z]+ (is-photo|is-flat) has-title-only"/g) || []).length;
assert.strictEqual(doorsRendered, 5, 'five doors, each title-only');
assert.ok(/dh-corner-link is-flat has-title-only/.test(cornerBlock), 'the sixth tile is title-only too');
/* Each rendered door has exactly one <strong>, and it is the title. The Sanjesh
 * tile is the sixth and sits just outside this slice. */
const strongs = (cornerBlock.match(/<strong/g) || []).length;
assert.strictEqual(strongs, 5, 'five rendered door titles, one each, no other bold text');
for (const id of ['dh-open-spark', 'dh-open-stories', 'dh-open-poems', 'dh-open-parents', 'dh-open-guide']) {
  const at = cornerBlock.indexOf('id="' + id + '"');
  const segment = cornerBlock.slice(at, cornerBlock.indexOf('</button>', at));
  assert.strictEqual((segment.match(/<strong/g) || []).length, 1, 'one title in ' + id);
  assert.strictEqual((segment.match(/<span class="dh-corner-(door|flat)-(sub|note|pill)/g) || []).length, 0,
    'no second label in ' + id);
}

/* The title is the big element: at least 0.9rem and weight 900. */
assert.ok(/\.dh-corner-door-title \{[\s\S]*?font-size: 0\.95rem;[\s\S]*?font-weight: 900;/.test(css),
  'the remaining title is the largest text on the tile');

/* No empty or pointless emoji in a tile label: a missing glyph renders as a
   box in the app font, which reads as a broken icon. */
const tileBlock = shellSrc.slice(shellSrc.indexOf('var sparkBadgeText'), shellSrc.indexOf('var heroUrl'));
assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(tileBlock),
  'tile notes use no emoji, only text');
assert.ok(!/rgba\(6, 7, 12, 0\.94\)/.test(css), 'the near-opaque strip opacity is gone');
assert.ok(!/--door-a|--door-b/.test(css), 'no door colour came back');

/* 5) the old gray list is gone, and nothing was deleted --------------------- */
assert.ok(!/class="dh-mk2-row/.test(markup), 'no full-width gray row on home any more');
assert.ok(!/class="dh-mk2-duo"/.test(markup), 'no two-up gray tile grid on home any more');
assert.equal((markup.match(/dh-corner-grid/g) || []).length, 1,
  'one corner grid, not a second list beside it');
/* پیام روزانه no longer has a card or a sheet on the page: its texts live in
   the rotating line at the top, which is fed from the same source. */
assert.ok(!markup.includes('id="dh-daily-wisdom"'), 'no daily card on the page');
assert.ok(!markup.includes('dh-daily-sheet'), 'no daily sheet on the page');
assert.ok(!markup.includes('id="dh-today-line"'), 'no one-line teaser either');
assert.ok(shellSrc.includes('window.DH_QUOTES'), 'the quote texts feed the rotating line');
/* The queue itself must carry them: a later cleanup must not empty it again. */
const queueFn = shellSrc.slice(shellSrc.indexOf('function dhBuildTickerQueue'),
  shellSrc.indexOf('function stopFardiyatTicker'));
assert.ok(/window\.DH_QUOTES[\s\S]*out\.push\(escape\(q\)\)/.test(queueFn),
  'each daily quote is pushed into the rotating queue');

/* 5b) the photographs must not carry their own text ----------------------- */

/* The four feature images once had a Persian title and a second line baked into
 * the JPEG near the bottom. The tile then drew its own caption over them: two
 * different texts on top of each other, which is exactly the doubled,
 * half-clipped label in the report.
 *
 * A photograph is a picture, not a label. The check is a fingerprint, not an
 * image decode: these four files are already flat in their bottom band, so any
 * new version that draws text there has a different digest and fails here.
 * Regenerating them without text is the only correct way to update this list.
 */
const FEATURE_FINGERPRINTS = {
  'spark-feature.jpg': '1e688c8f7f34',
  'stories-feature.jpg': '56433ff6f7ef',
  'wisdom-feature.jpg': '55934b3f42e7',
  'parents-feature.jpg': '44c731c52cd8'
};
{
  const crypto = require('crypto');
  for (const [file, expected] of Object.entries(FEATURE_FINGERPRINTS)) {
    const digest = crypto.createHash('md5').update(fs.readFileSync(path.join('docs', file))).digest('hex').slice(0, 12);
    assert.strictEqual(digest, expected,
      file + ' changed: verify its bottom band is still free of baked-in text before updating this fingerprint');
  }
}

/* 6) the official Sanjesh link survives, inside the corner ------------------ */
assert.ok(sanjeshLinkPos > cornerPos, 'the official link lives inside the corner box');
assert.ok(markup.includes('href="https://www.sanjesh.org"'), 'the official Sanjesh link is kept');

console.log('PASS home corners: two first-screen choices, Sanjesh neutral below the journey, '
  + 'گوشهٔ شهر with five doors — pictures edge to edge, dark caption strip, no colour,'
  + ' flat guide card, official Sanjesh link inside the box, quotes in the ticker');
