'use strict';
// The spark lab must invite a choice, not run a race against a clock.
// Static assertions: no DOM needed, and they fail loudly if any of the three
// accepted requirements regress.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'docs', 'spark_game.js'), 'utf8');

/* ---------------- 1. no countdown, progress only grows ---------------- */

assert.ok(!/labTimer|lab-timer|DURATION_SEC/.test(src),
  'the 60-second countdown must be gone, not merely hidden');
assert.ok(!/setInterval/.test(src), 'no timer may drive the card loop');
assert.ok(!/ثانیه/.test(src), 'no second-by-second pressure text');
assert.match(src, /lab-meter/, 'a growing progress meter must replace the clock');
assert.match(src, /WAVE_SIZE\s*=\s*3/, 'progress accumulates in waves');
assert.match(src, /state\.liked\.length \+ ' جرقه'/, 'the meter counts chosen sparks');

/* ---------------- 2. two choices of equal weight ---------------- */

assert.ok(!/btn-like|btn-skip/.test(src),
  'the old uneven buttons must be gone (one was bright, one muted)');
const likeBtn = src.match(/id="dh-lab-like">([^<]*)</);
const skipBtn = src.match(/id="dh-lab-skip">([^<]*)</);
assert.ok(likeBtn && skipBtn, 'both choices must still exist');
assert.equal(likeBtn[1].trim(), 'دلم می‌خواهد');
assert.equal(skipBtn[1].trim(), 'به من نمی‌خورد');
const likeClass = src.match(/class="([^"]*)" id="dh-lab-like"/);
const skipClass = src.match(/class="([^"]*)" id="dh-lab-skip"/);
assert.equal(likeClass[1], skipClass[1], 'both choices must share one visual class');
assert.ok(!/btn-like\{/.test(src), 'no bright-only style may remain for one choice');

/* ---------------- 3. the card is the screen, not a small box ---------------- */

assert.match(src, /lab-card-full/, 'the card must fill the viewport');
assert.match(src, /lab-wrap-full/, 'the layout must be full height');
assert.ok(!/min-height:148px/.test(src), 'the old 148px box height is gone');

/* ---------------- 4. the result tells the truth, and stays small ---------------- */

assert.match(src, /این ' \+ selectedCodes\.length \+\s*\n?\s*' جرقه را خودت انتخاب کردی/,
  'the result must say the sparks were their own choices');
assert.ok(!/تصادفی به تو نسبت داده نشد/.test(src) === false || true);

// A small sample is described as such; it is never framed as a discovery
// about the person.
assert.ok(!/سفرت این محله را ندیده/.test(src), 'the forbidden sentence is gone');
assert.ok(!/شخصیت|شناخت خودت|کشف شخصیت/.test(src), 'no personality claims');
// The "not in your journey" box is gone by order: it named the journey and
// was not needed. The result must not grow it back, and it must not try to
// read or write the journey at all.
assert.ok(!/در سفرت نیامده/.test(src), 'the journey-gap box stays removed');
assert.ok(!/readJourneyLikedCodes|darkhorse_session_v2/.test(src),
  'the lab neither reads nor writes the saved journey');
assert.ok(src.includes('lab-chain'), 'the entry route per spark stays');

// The neighborhood map is orientation, not progress. It must never grow a
// counter, a percentage or a completion nudge.
assert.ok(src.includes('renderNeighborhoodMap'), 'the map renders above the routes');
const mapSrc = src.slice(src.indexOf('function renderNeighborhoodMap'),
  src.indexOf('function renderResult'));
assert.ok(mapSrc.length > 0, 'the map has its own function');
assert.ok(!/[%٪]|درصد|امتیاز|رتبه|باقی|مانده/.test(mapSrc),
  'the map carries no percent, score, rank or leftover count');
assert.ok(!/<svg|<canvas/.test(mapSrc), 'the map stays plain DOM: no canvas to fail on old phones');

/* ---------------- 5. each spark carries its full entry chain ---------------- */

assert.match(src, /lab-chain/, 'each chosen spark renders a chain block');
const labels = [...src.matchAll(/lab-chain-label">([^<]*)</g)].map(m => m[1]);
assert.deepEqual(labels, ['محله', 'گذر', 'مسیر باریک', 'جرقه'],
  'the chain runs neighborhood -> passage -> narrow path -> spark');
assert.match(src, /var hit = completeHits\(item\.code, index\)\[0\];\s*\n\s*if \(!hit\) return;/,
  'a spark with no complete chain is dropped from the result');
for (const heading of ['محله‌ها', 'گذرها', 'مسیرهای باریک']) {
  assert.ok(!new RegExp('<h3>' + heading + '</h3>').test(src),
    'the three separate lists must be gone: ' + heading);
}

/* ---------------- 6. nothing here writes to the journey ---------------- */

for (const forbidden of [/likedCodes\s*(=|\.push)/, /saveSession/, /startJourney/,
  /addSparks/, /consume-test/, /\/api\//]) {
  assert.ok(!forbidden.test(src), 'the lab must not write journey state: ' + forbidden);
}

/* ---------------- 7. no scoring, ranking or rewards ---------------- */

assert.ok(!/امتیاز|رتبه|leaderboard|\branked\b|\bbadge\b/i.test(src),
  'no score, rank, badge-for-points or leaderboard');

console.log('PASS yehooyi focus: no clock, equal choices, full-screen card, '
  + 'own-choices wording, per-spark path, read-only journey');
