'use strict';
const fs = require('fs');
const assert = require('assert');

const app = fs.readFileSync('docs/app.js', 'utf8');
const share = fs.readFileSync('docs/journey_experience.js', 'utf8');
const index = fs.readFileSync('docs/index.html', 'utf8');

const resultLabels = [
  'این نتیجه از جواب‌های همین آزمون آمده.',
  'نتیجهٔ تو',
  'نزدیک‌ترین رشته به جواب‌های تو:',
  'سبک فکری تو در این آزمون:',
  'فرستادن این نتیجه',
  'حال‌وهوای این شغل',
  'این فضای کار این حرفه است، نه شخصیت تو.',
  'یک لحظهٔ خوش این شغل',
  'این توصیف از تجربهٔ شغلی این حرفه است، نه دربارهٔ تو.',
  'از سبک فکری شما، این ویژگی‌ها با این شغل هم‌خوانی دارد',
  'از ارزش‌های بنیادی شما، این ویژگی‌ها با این شغل تناسب دارد'
];

for (const label of resultLabels) {
  assert(app.includes(label), `results UI is missing approved copy: ${label}`);
}
for (const obsolete of [
  'حال‌وهوای این رشته',
  'این حال‌وهوای خود رشته است، نه شخصیت تو.',
  'یک لحظهٔ خوش این کار',
  'این جمله دربارهٔ کسی است که این رشته را خوانده، نه دربارهٔ خود تو.',
  'از جواب‌های بخش سبک کار',
  'از انتخاب‌های بخش ارزش‌ها',
  'دانلود خلاصهٔ این سفر'
]) {
  assert(!app.includes(obsolete), `obsolete or misleading result copy remains: ${obsolete}`);
}

assert(app.includes("matchLabel: topHeroMatch && !isBranch ? 'نزدیک‌ترین رشته به جواب‌های تو: ' + topHeroMatch.name : ''"));

// The chips are rendered from each result's own API archetype, not the global style summary.
assert(app.includes('r.archetype.dominant_traits.map(t =>'));
assert(app.includes('r.archetype.dominant_values.map(v =>'));
assert(app.includes("escapeHtml(r.archetype.archetype || '')"));
assert(app.includes('escapeHtml(r.archetype.identity_sentence)'));
assert(app.includes('escapeHtml(r.fulfillment_source)'));

// The existing button has a real share/download path; the visible label is not a promise of a dead action.
assert(app.includes('window.dhShareIdentityStoryCard()'));
assert(share.includes('navigator.share({'));
assert(share.includes("link.download = 'darkhorse-story.png'"));

// A new query key makes the updated app.js a distinct service-worker/browser cache entry.
assert(index.includes('app.js?v=75&poles-fix=1'));
assert(index.includes('&shuffle-v1=1&gate-2a=1'));

console.log('PASS: Gate-2A result copy, major-specific chip bindings, fulfillment source, share/download, and cache-bust');
