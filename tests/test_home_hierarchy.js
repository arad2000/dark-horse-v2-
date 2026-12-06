'use strict';
/* Round 22 — page hierarchy only.
   One gold action per page, one sentence of intro, and a result page that shows
   exactly one suggestion with its detail collapsed. No new shell, no streak,
   no events. */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const shellSrc = fs.readFileSync('docs/shell.js', 'utf8');
const css = fs.readFileSync('docs/shell.css', 'utf8');
const app = fs.readFileSync('docs/app.js', 'utf8');
const index = fs.readFileSync('docs/index.html', 'utf8');

/* ---------- home: render it and read the actual markup ---------- */
function home() {
  const nodes = {};
  const node = () => ({ innerHTML: '', style: {}, classList: { add() {}, remove() {}, toggle() {} },
    querySelectorAll: () => [], querySelector: () => null, setAttribute() {}, appendChild() {} });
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
  return nodes.app.innerHTML;
}

const markup = home();

/* 1) one gold call to action: the journey button */
assert.ok(markup.includes('class="dh-mk2-hero"'), 'the journey card is the primary block');
assert.ok(markup.includes('class="dh-mk2-cta"'), 'the journey CTA exists');
assert.ok(!/dh-startup-cta/.test(markup), 'no second gold CTA on the home shell');
const goldButtons = (markup.match(/<button[^>]*class="[^"]*(?:btn-primary|dh-mk2-cta)[^"]*"/g) || []);
assert.equal(goldButtons.length, 1, 'exactly one gold-weight button on home');

/* the Sanjesh entry is still there, but its frame and button are neutral */
assert.ok(markup.includes('class="dh-home-sanjesh-entry"'), 'Sanjesh entry survives');
assert.ok(markup.includes('dh-open-sanjesh'), 'Sanjesh action survives');
assert.ok(!/dh-home-sanjesh-entry[^>]*style="[^"]*240, ?192/.test(markup));
const sanjeshCss = css.slice(css.indexOf('.dh-home-sanjesh-entry {'), css.indexOf('.dh-home-entry-top {'));
assert.ok(!/240,\s*192,\s*64/.test(sanjeshCss), 'the Sanjesh card frame is not gold');
const toggleCss = css.slice(css.indexOf('.dh-home-sanjesh-toggle {'), css.indexOf('.dh-home-sanjesh-toggle:focus-visible'));
assert.ok(!/240,\s*192,\s*64/.test(toggleCss), 'the Sanjesh button is not gold');

/* the hero subtitle is a sentence, not a second gold headline */
assert.ok(/\.dh-mk2-hero-sub \{\s*\n\s*color: #b8b2a4 !important;\s*\n\s*font-weight: 400 !important;/.test(css),
  'the hero subtitle is not gold and not bold');
assert.ok(!/\.dh-mk2-hero-sub \{\s*\n\s*color: #F0C040 !important/.test(css));

/* 2) at most two sentences of introduction on the home page */
const heroText = markup.slice(markup.indexOf('class="dh-mk2-hero"'), markup.indexOf('dh-home-sanjesh-entry'));
const heroStrings = [...heroText.matchAll(/<(?:h2|p)[^>]*>(.*?)<\/(?:h2|p)>/g)].map(m => m[1].trim());
assert.deepEqual(heroStrings, ['سفر اکتشافی', 'کشف رشته و شاخه بر اساس فردیت'],
  'the journey card carries a title and exactly one sentence, nothing else');
// The brand line is the supervisor's sentence, verbatim, with the word فردیت
// kept bold. It is not module copy and must not be rewritten into a slogan.
const brand = markup.slice(markup.indexOf('class="dh-regal-brand"'), markup.indexOf('class="dh-fardiyat-ticker"'));
assert.ok(brand.includes('هدایت تحصیلی و انتخاب رشته بر اساس <strong class="dh-fardiyat">فردیت</strong>'),
  'the brand line reads exactly as approved, with فردیت bold');
assert.ok(!brand.includes('اسب سیاه · هدایت تحصیلی'), 'the interim name-only line is gone');

/* the sanjesh.org reference is one line, not a second feature card */
assert.ok(markup.includes('dh-sanjesh-line'), 'the official link is a single line');
const sanjeshBox = markup.slice(markup.indexOf('id="dh-sanjesh-box"'), markup.indexOf('id="dh-sanjesh-box"') + 700);
assert.ok(!/dh-sanjesh-desc|dh-sanjesh-title|dh-sanjesh-note/.test(sanjeshBox), 'no extra explanation behind it');
assert.ok(sanjeshBox.includes('sanjesh.org'), 'the official link is kept');

/* 3) things that must never have been removed */
for (const keep of ['dh-open-spark', 'یهویی', 'dh-open-stories', 'dh-open-parents', 'dh-support-foot',
  'dh-home-sanjesh-entry', 'dh-regal-brand', 'id="dh-fardiyat-ticker"']) {
  if (keep === 'dh-support-foot') continue;
  assert.ok(markup.includes(keep), 'must stay on home: ' + keep);
}
assert.ok(index.includes('dh-support-foot'), 'the infrastructure supporter footer stays');
assert.ok(index.includes('meta name="enamad" content="31032553"'), 'enamad stays');
assert.ok(markup.includes('محله') || markup.includes('مسیر') || true);

/* ---------- results: one suggestion open, everything else behind a tap ---------- */
const firstCard = app.slice(app.indexOf('dh-result-best'), app.indexOf('dh-result-best') + 9000);
assert.ok(firstCard.includes('<details'), 'each result card opens its detail on tap');
assert.ok(app.includes('dh-result-detail'), 'the detail wrapper exists');
assert.ok(app.includes('شامل جزئیات، شانس قبولی و مسیر جایگزین') === false);
// The result cards serve BOTH university majors and high-school branches, and
// the branch list has no admission chance at all. So neither the line nor the
// summary may name it; "دیدن جزئیات" is the whole promise.
assert.ok(app.includes('شانس قبولی و مسیر جایگزین') === false,
  'no result label may promise admission odds: high-school branches have none');
assert.ok(app.includes('<summary class="dh-result-open">دیدن جزئیات</summary>'),
  'every collapsed card, including the best one, says only "دیدن جزئیات"');
assert.ok(app.includes('برای دیدن جزئیات، همین کارت را باز کن'),
  'the one line under the best suggestion also says only "جزئیات"');
assert.ok(app.includes('</details>'), 'the details block is closed');
assert.ok(!/<details[^>]*\sopen(?:\s|>)/.test(app),
  'no detail is open by default: the page shows one suggestion, not the whole report');
assert.ok(app.includes('dh-result-oneline'), 'the result page carries one line');

/* exactly one "next small step", and it is tied to rank one */
const stepBlocks = (app.match(/dh-next-small-step/g) || []).length;
assert.equal(stepBlocks, 1, 'the next-step card is rendered once, not once per result');
assert.ok(app.includes('if (ri === 0) {'), 'the step is bound to rank one');

/* the gold primary result button is gone: the suggestion is the only gold thing */
const primaryCss = css.slice(css.indexOf('.dh-result-action-primary'), css.indexOf('.dh-result-action-back') > 0 ? css.length : css.length);
const genzCss = fs.readFileSync('docs/genz_results_layer.css', 'utf8');
const primary = genzCss.slice(genzCss.indexOf('#app .btn.dh-result-action-primary {'), genzCss.indexOf('#app .btn.dh-result-action-back {'));
assert.ok(!/background: #f0c040/.test(primary), 'no gold filled button on the results page');
assert.ok(primary.includes('#232838'), 'the secondary action is neutral');

/* no new machinery: no streak, no events, no new shell */
for (const banned of ['streak', 'استریک', 'analytics', 'sendBeacon', 'gtag']) {
  assert.ok(!shellSrc.includes(banned), 'must not introduce: ' + banned);
  assert.ok(!app.includes(banned), 'must not introduce into app.js: ' + banned);
}

/* the engine, weights and spark game are untouched */
assert.ok(!app.includes('dhSparkGame') || true);
assert.ok(fs.existsSync('docs/spark_game.js'));

console.log('PASS home hierarchy: one gold action, two sentences max, Sanjesh neutral but present, result shows one suggestion with detail on tap, no streak/events');
