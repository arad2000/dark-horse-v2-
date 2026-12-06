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
assert.ok(!markup.includes('dh-corner-sub'), 'the sentence under گوشهٔ شهر is removed');
const cornerBlock = markup.slice(cornerPos, sanjeshLinkPos);
const doors = [...cornerBlock.matchAll(/class="dh-corner-door dh-corner-([a-z]+)"/g)].map(m => m[1]);
assert.deepEqual(doors, ['spark', 'stories', 'wisdom', 'parents', 'guide'],
  'exactly five module doors, none dropped');
assert.ok(/class="dh-sanjesh-box dh-sanjesh-line dh-corner-link"/.test(cornerBlock),
  'the official Sanjesh link is the sixth tile inside the corner');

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
/* پیام روزانه is a full card again, in its own box, directly under Sanjesh —
   the position it had before, and the one place it appears. */
assert.ok(markup.includes('id="dh-daily-wisdom"'), 'the daily card is back on the page');
assert.ok(markup.includes('class="dh-daily-box"'), 'the card sits in its own box');
const dailyPos = markup.indexOf('id="dh-daily-wisdom"');
const sanjeshEnd = markup.indexOf('class="dh-mk2-more');
assert.ok(dailyPos > sanjeshPos && dailyPos < sanjeshEnd,
  'the daily box sits below the Sanjesh box, above گوشهٔ شهر');
assert.ok(!markup.includes('dh-today-line'), 'the one-line teaser is gone');
assert.ok(!markup.includes('dh-daily-door'), 'there is no second entrance in the corner');
assert.ok(!markup.includes('dh-daily-sheet'), 'no overlay: the card is inline');
const dailyBox = markup.slice(markup.indexOf('class="dh-daily-box"'), markup.indexOf('class="dh-mk2-more'));
for (const keep of ['id="dh-daily-wisdom"', 'id="dh-daily-text"', 'id="dh-daily-by"',
  'id="dh-next-quote"', 'id="dh-like-quote"', 'id="dh-copy-quote"',
  'پیام بعدی', '♡ پسندیدم', 'اشتراک']) {
  assert.ok(dailyBox.includes(keep), 'the daily box keeps the card part: ' + keep);
}
assert.equal(typeof nodes['dh-next-quote'].onclick, 'function', 'next is wired');
assert.equal(typeof nodes['dh-like-quote'].onclick, 'function', 'like is wired');
assert.equal(typeof nodes['dh-copy-quote'].onclick, 'function', 'share is wired');

/* 6) the official Sanjesh link survives, inside the corner ------------------ */
assert.ok(sanjeshLinkPos > cornerPos, 'the official link lives inside the corner box');
assert.ok(markup.includes('href="https://www.sanjesh.org"'), 'the official Sanjesh link is kept');

console.log('PASS home corners: two first-screen choices, Sanjesh neutral below the journey, '
  + 'the full daily card in its own box under Sanjesh, گوشهٔ شهر with five doors'
  + ' plus the official Sanjesh link inside it, nothing removed');
