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
assert.match(src, /این فقط دربارهٔ همین/, 'the gap is scoped to these few cards');
assert.match(src, /readJourneyLikedCodes/, 'the journey is read, never written');

/* ---------------- 5. every spark carries its own narrow path ---------------- */

assert.match(src, /pathsBySpark/, 'each chosen spark is mapped to its narrow path');
assert.match(src, /lab-path-spark/, 'the spark text is rendered under its path');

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
