'use strict';
/* Round — home page carries two choices, not seven rows.
   Before any scroll: the name, the approved sentence, and the journey button.
   Sanjesh sits directly under it, in neutral colour.
   Everything else is gathered into one bright box, «گوشهٔ شهر», where each door
   keeps its own image and its own colour — never a gray list. */
const fs = require('fs');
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
const cornerBlock = markup.slice(cornerPos, sanjeshLinkPos);
const doors = [...cornerBlock.matchAll(/class="dh-corner-door dh-corner-([a-z]+)"/g)].map(m => m[1]);
assert.deepEqual(doors, ['spark', 'stories', 'wisdom', 'parents', 'guide'],
  'exactly five doors, one per module, none dropped');

/* 4) every door keeps its own image and its own colour ---------------------- */
const doorIds = ['dh-open-spark', 'dh-open-stories', 'dh-open-poems', 'dh-open-parents', 'dh-open-guide'];
for (const id of doorIds) {
  assert.ok(cornerBlock.includes('id="' + id + '"'), 'door exists: ' + id);
  assert.equal(typeof nodes[id].onclick, 'function', 'door is wired: ' + id);
}
for (const tone of doors) {
  const rule = new RegExp('\\.dh-corner-' + tone + '\\s*\\{[^}]*--door-a');
  assert.ok(rule.test(css), 'each door has its own colour: ' + tone);
}
/* Five doors carry a photograph; the guide door carries the compass icon. */
const images = [...cornerBlock.matchAll(/<span class="dh-mk2-feat"><img src="([^"]+)"/g)].map(m => m[1]);
assert.equal(images.length, 4, 'four photographic doors (راهنما carries the compass)');
assert.equal(new Set(images).size, 4, 'the four module doors keep four different pictures');
for (const file of ['spark-feature.jpg', 'stories-feature.jpg', 'wisdom-feature.jpg', 'parents-feature.jpg']) {
  assert.ok(images.some(src => src.includes(file)), 'door keeps its picture: ' + file);
}
assert.ok(/dh-open-guide[\s\S]*?ico-compass\.svg/.test(cornerBlock), 'the guide door keeps its compass');

/* 5) the old gray list is gone, and nothing was deleted --------------------- */
assert.ok(!/class="dh-mk2-row/.test(markup), 'no full-width gray row on home any more');
assert.ok(!/class="dh-mk2-duo"/.test(markup), 'no two-up gray tile grid on home any more');
assert.equal((markup.match(/dh-corner-grid/g) || []).length, 1,
  'one corner grid, not a second list beside it');
/* پیام روزانه is a single line under the journey button now. There is exactly
   one entrance to it: tapping that line. It must not come back as a full card
   in the middle of the page, and it must not appear a second time as a door. */
assert.ok(!markup.includes('id="dh-daily-wisdom"'),
  'the daily card must not sit in the home flow');
assert.ok(!markup.includes('dh-daily-door'),
  'the daily door is gone: one entrance only, never two');
assert.ok(markup.includes('id="dh-today-line"'), 'the today line is under the journey button');
const linePos = markup.indexOf('id="dh-today-line"');
const ctaPos = markup.indexOf('id="dh-start-journey"');
assert.ok(linePos > ctaPos, 'the line sits after the journey button');
assert.equal((markup.match(/id="dh-today-line"/g) || []).length, 1, 'one line, not a list');
const sheetSrc = shellSrc.slice(shellSrc.indexOf('function openDailySheet'),
  shellSrc.indexOf('function closeDailySheet'));
for (const keep of ['id="dh-daily-wisdom"', 'id="dh-daily-text"', 'id="dh-daily-by"',
  'id="dh-next-quote"', 'id="dh-like-quote"', 'id="dh-copy-quote"',
  'پیام بعدی', '♡ پسندیدم', 'اشتراک']) {
  assert.ok(sheetSrc.includes(keep), 'the sheet keeps the daily card part: ' + keep);
}

/* 6) the official Sanjesh link survives, below everything ------------------- */
assert.ok(sanjeshLinkPos > cornerPos, 'the official link sits after the corner');
assert.ok(index.includes('https://www.sanjesh.org') || markup.includes('sanjesh.org'),
  'the official Sanjesh link is kept');

console.log('PASS home corners: two first-screen choices, Sanjesh neutral below the journey, '
  + 'one line of today\'s message under the journey, گوشهٔ شهر with five doors,'
  + ' each with its own picture and colour, nothing removed');
