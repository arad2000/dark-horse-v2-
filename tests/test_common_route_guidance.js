'use strict';
const fs = require('fs');
const assert = require('assert');
const crypto = require('crypto');
const app = fs.readFileSync('docs/app.js', 'utf8');
const hints = [
  "لازم نیست اصطلاحات تخصصی را بدانی یا الان این کارها را بلد باشی. نمونه‌ها را بخوان و تصور کن خودت داری انجامشان می‌دهی. اینجا هنوز رشته‌ات را انتخاب نمی‌کنی.</p>\n        <p class=\"dh-stage-hint\">اگر بعضی از کارهای یک گروه برایت جذاب است، می‌توانی آن را انتخاب کنی؛ لازم نیست همهٔ آن‌ها را دوست داشته باشی.</p>\n        <p class=\"dh-stage-hint\">۱ تا ${dhFaNum(maxSelect)} محله را برای بررسی بیشتر انتخاب کن.",
  "گذرها بر اساس محله دسته‌بندی شده‌اند. توضیح هر گروه را بخوان و کارهایی را که برایت جذاب‌اند تصور کن.</p>\n      <p class=\"dh-stage-hint\">اگر بعضی از کارهای یک گروه برایت جذاب است، می‌توانی آن را انتخاب کنی؛ لازم نیست همهٔ آن‌ها را دوست داشته باشی.",
  "لازم نیست الان این کارها را بلد باشی. نمونه‌ها را بخوان و تصور کن خودت داری انجامشان می‌دهی.</p>\n      <p class=\"dh-stage-hint\">اگر بعضی از کارهای یک گروه برایت جذاب است، می‌توانی آن را انتخاب کنی؛ لازم نیست همهٔ آن‌ها را دوست داشته باشی."
];
let normalized = app;
hints.forEach((hint, i) => {
  assert.equal(app.split(hint).length - 1, 1, 'Each approved stage hint appears once');
  normalized = normalized.replace(hint, 'COMMON_HINT_' + i);
});
const resultLabels = [
  ['فرستادن این نتیجه', 0],
  ['نتیجهٔ تو', 1],
  ['این نتیجه از جواب‌های همین آزمون آمده.', 1],
  ['نزدیک‌ترین رشته به جواب‌های تو:', 1],
  ['سبک فکری تو در این آزمون:', 1],
  ['حال‌وهوای این شغل', 1],
  ['این فضای کار این حرفه است، نه شخصیت تو.', 1],
  ['یک لحظهٔ خوش این شغل', 1],
  ['این توصیف از تجربهٔ شغلی این حرفه است، نه دربارهٔ تو.', 1],
  ['از سبک فکری شما، این ویژگی‌ها با این شغل هم‌خوانی دارد', 1],
  ['از ارزش‌های بنیادی شما، این ویژگی‌ها با این شغل تناسب دارد', 1]
];
resultLabels.forEach(([label, expectedCount], i) => {
  const count = normalized.split(label).length - 1;
  assert.equal(count, expectedCount, `Approved result label appears ${expectedCount} time(s)`);
  normalized = normalized.split(label).join('RESULT_LABEL_' + i);
});
// Full app fingerprint excludes only the reviewed stage guidance and result labels.
// The result-label contract is checked separately; all other app bytes remain pinned.
assert.equal(crypto.createHash('sha256').update(normalized).digest('hex'), '63e359cffd29a56ccb56ada87b2310d16eb5da0e3276261d0beb914c8311a3bf');
assert(fs.readFileSync('docs/index.html', 'utf8').includes('&r=290&next-step='));
console.log('PASS: approved common guidance; every other byte of app.js unchanged');
