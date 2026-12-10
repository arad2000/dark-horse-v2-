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
const cornerEnd = markup.indexOf('</div></section>', sanjeshLinkPos);
assert.ok(cornerEnd > sanjeshLinkPos, 'the corner grid closes after the official tile');
const cornerBlock = markup.slice(cornerPos, cornerEnd + '</div></section>'.length);
assert.ok(!/پنج در|شش در|درِ دیگر|وقت خواستی/.test(cornerBlock),
  'the corner carries no door-count sentence: only the title');
const doors = [...cornerBlock.matchAll(/class="dh-corner-door dh-corner-([a-z]+)/g)].map(m => m[1]);
assert.deepEqual(doors, ['spark', 'stories', 'wisdom', 'parents', 'guide'],
  'exactly five module doors, none dropped');
assert.ok(/class="dh-corner-link is-photo dh-sanjesh-line" id="dh-sanjesh-box" aria-label="اطلاعیه‌ها"/.test(cornerBlock),
  'the official Sanjesh link is the sixth photographic tile with an accessible label');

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
/* All five module doors and the official Sanjesh link now carry feature artwork.
   Their labels are baked into the JPEGs, so the UI must not draw a second caption. */
const images = [...cornerBlock.matchAll(/class="dh-corner-media"><img src="([^"]+)"/g)].map(m => m[1]);
assert.equal(images.length, 6, 'all six corner tiles are photographic');
assert.equal(new Set(images).size, 6, 'all six tiles keep different pictures');
for (const file of ['spark-feature.jpg', 'stories-feature.jpg', 'wisdom-feature.jpg', 'parents-feature.jpg',
  'guide-feature.jpg', 'announcements-feature.jpg']) {
  assert.ok(images.some(src => src.includes(file)), 'tile keeps its picture: ' + file);
}
assert.ok(/dh-open-guide[\s\S]*?guide-feature\.jpg/.test(cornerBlock),
  'راهنما uses its own golden compass artwork');
assert.ok(/dh-sanjesh-box[\s\S]*?announcements-feature\.jpg/.test(cornerBlock),
  'the اطلاعیه‌ها tile uses its own announcements artwork');
assert.ok(/\.dh-corner-media \{[^}]*position: absolute;[^}]*inset: 0;/.test(css),
  'each picture is pinned edge to edge on its card');
assert.ok(/\.dh-corner-media-flat \{[^}]*background: #14161f;/.test(css),
  'the no-image fallback stays dark and takes no tint');

/* Size and light — the order for this round. */
assert.ok(/\.dh-corner-grid \{[^}]*grid-auto-rows: 132px;/.test(css),
  'one fixed row height, so every card is the same height');
assert.ok(/\.dh-corner-door,\n\.dh-corner-link \{[\s\S]*?height: 100%;[\s\S]*?min-height: 0;/.test(css),
  'the card fills its row instead of drifting to its own height');
assert.ok(!/min-height: 104px/.test(css), 'the old drifting min-height is gone');
assert.ok(/\.dh-corner-media img \{[\s\S]*?filter: brightness\(1\.16\)/.test(css),
  'pictures are a little brighter so the scene shows');
assert.ok(/\.dh-corner-door-t \{[\s\S]*?max-height: 50px;[\s\S]*?overflow: hidden;/.test(css),
  'the dark strip is short and cannot cover the whole picture');
assert.ok(/\.dh-corner-door-t \{[\s\S]*?rgba\(6, 7, 12, 0\.82\) 55%, rgba\(6, 7, 12, 0\.9\) 100%/.test(css),
  'the shade under the title is short and soft, and stops well short of hiding the picture');
/* The artwork carries no words of its own any more, so it fills the tile
 * untouched and the label is HTML only. */
assert.ok(/\.dh-corner-media img \{[\s\S]*?height: 100%;[\s\S]*?object-fit: cover;/.test(css),
  'feature artwork fills the tile without being cropped to hide printed words');
assert.ok(/\.dh-corner-door-t \{[\s\S]*?justify-content: flex-end;/.test(css),
  'the caption sits at the bottom of its strip, so no line is clipped through the middle of a glyph');

/* Every tile renders its own visible title and keeps an accessible name.
 * Leaving the label to the words printed inside the artwork was the mistake:
 * those words cannot be sized, and in several images the dark strip covers
 * them, which is the smudged line in the report. */
assert.ok(/class="dh-corner-door-title"/.test(cornerBlock),
  'photo tiles render an HTML title instead of relying on the artwork');
const doorsRendered = (cornerBlock.match(/class="dh-corner-door dh-corner-[a-z]+ is-photo"/g) || []).length;
assert.strictEqual(doorsRendered, 5, 'five module doors use photo artwork');
for (const [id, label] of [
  ['dh-open-spark', 'یهویی'],
  ['dh-open-stories', 'داستان‌ها'],
  ['dh-open-poems', 'سخن بزرگان'],
  ['dh-open-parents', 'والدین'],
  ['dh-open-guide', 'راهنما']
]) {
  const at = cornerBlock.indexOf('id="' + id + '"');
  const segment = cornerBlock.slice(at, cornerBlock.indexOf('</button>', at));
  assert.ok(segment.includes('aria-label="' + label + '"'), id + ' keeps its accessible label');
  assert.strictEqual((segment.match(/<strong/g) || []).length, 1, id + ' has exactly one visible title');
}
assert.ok(cornerBlock.includes('aria-label="اطلاعیه‌ها"'),
  'the Sanjesh tile keeps its accessible name');
/* Five doors, plus the Sanjesh tile: six visible titles, one per tile. */
assert.strictEqual((cornerBlock.match(/<strong/g) || []).length, 6,
  'each of the six tiles renders exactly one visible title');

/* No empty or pointless emoji in a tile label: a missing glyph renders as a
   box in the app font, which reads as a broken icon. */
const tileBlock = shellSrc.slice(shellSrc.indexOf('var sparkBadgeText'), shellSrc.indexOf('var heroUrl'));
assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(tileBlock),
  'tile notes use no emoji, only text');
/* The strip must not become a slab across the picture either: the solid part
 * starts at 30px, in the bottom 56px band, so the scene above it stays visible. */
assert.ok(/\.dh-corner-door-t \{[\s\S]*?max-height: 50px/.test(css),
  'the strip stays a short band at the bottom, not a slab over the picture');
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

/* 5b) approved feature artwork is immutable ------------------------------- */

/* All six artworks were redrawn without any baked-in lettering. The previous
 * four carried a Persian label printed into the picture: it could not follow the
 * theme, could not be resized, and the printed line was clipped by the tile edge,
 * which is the unreadable second line in the report. The label is HTML now, so
 * the artwork is scenery only. Fingerprints keep the approved bytes stable.
 */
const FEATURE_FINGERPRINTS = {
  'spark-feature.jpg': '101f63812c15',
  'stories-feature.jpg': '91f4bf5d2f53',
  'wisdom-feature.jpg': 'cb4385cd0fa9',
  'parents-feature.jpg': 'b2ec1d0fbba6',
  'guide-feature.jpg': '9de9d5fed1e1',
  'announcements-feature.jpg': '5cd7f4d2490e'
};
{
  const crypto = require('crypto');
  for (const [file, expected] of Object.entries(FEATURE_FINGERPRINTS)) {
    const digest = crypto.createHash('md5').update(fs.readFileSync(path.join('docs', file))).digest('hex').slice(0, 12);
    assert.strictEqual(digest, expected, file + ' changed: review the artwork before updating its fingerprint');
  }

  /* New feature assets must be present in the base branch and match the same
     square dimensions as the existing four tiles. */
  for (const file of ['guide-feature.jpg', 'announcements-feature.jpg']) {
    const image = fs.readFileSync(path.join('docs', file));
    assert.ok(image.length > 1000 && image[0] === 0xff && image[1] === 0xd8,
      file + ' must be a valid JPEG asset');
    let width = 0, height = 0, offset = 2;
    const sof = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
    while (offset + 9 < image.length) {
      if (image[offset] !== 0xff) { offset += 1; continue; }
      const marker = image[offset + 1];
      const segmentLength = image.readUInt16BE(offset + 2);
      if (sof.has(marker)) {
        height = image.readUInt16BE(offset + 5);
        width = image.readUInt16BE(offset + 7);
        break;
      }
      if (marker === 0xda || marker === 0xd9) break;
      offset += 2 + segmentLength;
    }
    assert.deepStrictEqual([width, height], [224, 224], file + ' must be square 224x224 like the existing assets');
  }
}

/* 5c) every tile image must ship, and every tile image must decode ---------- */

/* Two separate failures produced the two blank tiles in the report:
 *
 *  1. the deploy publishes an allowlist, not the docs/ folder. guide-feature
 *     and announcements-feature were added to docs/ but never to the allowlist,
 *     so the live site answered 404 for them while the repo looked fine;
 *  2. announcements-feature.jpg was not a usable JPEG at all - a second decoder
 *     table and a second scan were spliced into the middle of the first scan,
 *     and the file ended without an end-of-image marker.
 *
 * Both are invisible from the source side, so both get a guard here. */
{
  const allowlist = JSON.parse(fs.readFileSync('scripts/frontend/public_allowlist.json', 'utf8'));
  const shipped = new Set(allowlist.files);
  for (const file of ['spark', 'stories', 'wisdom', 'parents', 'guide', 'announcements']) {
    assert.ok(shipped.has(file + '-feature.jpg'),
      file + '-feature.jpg must be in scripts/frontend/public_allowlist.json, or the live site answers 404');
    assert.ok(fs.existsSync(path.join('docs', file + '-feature.jpg')),
      file + '-feature.jpg must exist in docs/');
  }

  /* A JPEG that does not decode is a broken tile, whatever its size.
   *
   * Structural walk, the same one a decoder does before it touches pixels: one
   * frame header, at least one scan, and an end-of-image marker. A second SOF,
   * or a scan that runs to the end of the file without an EOI, is the signature
   * of two files pasted together - which is exactly what happened to
   * announcements-feature.jpg. */
  const wellFormed = (file) => {
    const d = fs.readFileSync(path.join('docs', file));
    if (d[0] !== 0xFF || d[1] !== 0xD8) return 'missing SOI';
    if (d[d.length - 2] !== 0xFF || d[d.length - 1] !== 0xD9) return 'missing EOI';
    let i = 2, frames = 0, scans = 0;
    while (i < d.length - 1) {
      if (d[i] !== 0xFF) { i++; continue; }
      const m = d[i + 1];
      if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
      if (m === 0xD9) break;
      const len = d.readUInt16BE(i + 2);
      if (len < 2) return 'bad segment length';
      if (m === 0xC0 || m === 0xC1 || m === 0xC2) frames++;
      if (m === 0xDA) scans++;
      i += 2 + len;
    }
    if (frames !== 1) return 'expected one frame header, found ' + frames;
    if (scans < 1) return 'no scan';
    return '';
  };
  for (const file of ['spark', 'stories', 'wisdom', 'parents', 'guide', 'announcements']) {
    const problem = wellFormed(file + '-feature.jpg');
    assert.strictEqual(problem, '', file + '-feature.jpg must be a well-formed JPEG (' + problem + ')');
  }
}

/* 6) the official Sanjesh link survives, inside the corner ------------------ */
assert.ok(sanjeshLinkPos > cornerPos, 'the official link lives inside the corner box');
assert.ok(markup.includes('href="https://www.sanjesh.org"'), 'the official Sanjesh link is kept');

console.log('PASS home corners: two first-screen choices, Sanjesh neutral below the journey, '
  + 'گوشهٔ شهر with six full-bleed feature images, one readable HTML title per tile, artwork with no baked-in text,'
  + ' accessible controls, official Sanjesh link inside the box, quotes in the ticker');
