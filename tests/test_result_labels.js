'use strict';
const fs = require('fs');
const assert = require('assert');

const app = fs.readFileSync('docs/app.js', 'utf8');
const share = fs.readFileSync('docs/journey_experience.js', 'utf8');

const resultLabels = [
  'این نتیجه از جواب‌های همین آزمون آمده.',
  'نتیجهٔ تو',
  'نزدیک‌ترین رشته به جواب‌های تو:',
  'سبک فکری تو در این آزمون:',
  'فرستادن این نتیجه',
  'حال‌وهوای این رشته',
  'این حال‌وهوای خود رشته است، نه شخصیت تو.',
  'یک لحظهٔ خوش این کار',
  'این جمله دربارهٔ کسی است که این رشته را خوانده، نه دربارهٔ خود تو.',
  'از جواب‌های بخش سبک کار',
  'از انتخاب‌های بخش ارزش‌ها'
];

for (const label of resultLabels) {
  assert(app.includes(label), `results UI is missing approved copy: ${label}`);
}
assert(!app.includes('دانلود خلاصهٔ این سفر'), 'the send button must not claim to download');
assert(app.includes("matchLabel: topHeroMatch && !isBranch ? 'نزدیک‌ترین رشته به جواب‌های تو: ' + topHeroMatch.name : ''"));

// Keep third-person profession content and its source fields untouched.
assert(app.includes("escapeHtml(r.archetype.archetype || '')"));
assert(app.includes('escapeHtml(r.archetype.identity_sentence)'));
assert(app.includes('escapeHtml(r.fulfillment_source)'));

for (const label of [
  'این نتیجه از جواب‌های همین آزمون آمده.',
  'نتیجهٔ تو',
  'سبک فکری تو در این آزمون:'
]) {
  assert(share.includes(label), `shared result card is missing matching label: ${label}`);
}

console.log('PASS: approved results labels only; third-person fields and send behavior preserved');
