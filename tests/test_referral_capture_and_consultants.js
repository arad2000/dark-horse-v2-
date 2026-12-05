'use strict';
/* Referral capture + consultant page contracts.
 *
 * What is locked here, and why:
 *  1. A ?ref= link must survive to signup/purchase, otherwise a counsellor can
 *     only hand out a code that the student has to type correctly.
 *  2. The capture script must stay passive: no API call, no account, no
 *     commission, no quota/payment/result mutation.
 *  3. A typed code must never be overwritten.
 *  4. Paid commission is offered only to independent counsellors. The page must
 *     say plainly that school employees get no money, and must not offer a
 *     sales code to that group.
 *  5. The application form must never mint a code by itself.
 */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const path = require('path');

const docs = path.join(__dirname, '..', 'docs');
const read = f => fs.readFileSync(path.join(docs, f), 'utf8');

/* ---------- helpers: a small DOM good enough for this script ---------- */

function makeStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
    __map: map
  };
}

function makeInput(id) {
  return { id, value: '' };
}

function makeDocument(inputs) {
  const map = new Map(inputs.map(el => [el.id, el]));
  return {
    readyState: 'complete',
    body: { id: 'body' },
    getElementById: id => map.get(id) || null,
    addEventListener: () => {},
    __inputs: map
  };
}

function loadCapture(opts) {
  const src = read('referral_code_capture_v1.js');
  const storage = makeStorage();
  if (opts.stored) storage.setItem('dh_ref_code_v1', JSON.stringify(opts.stored));
  const document = makeDocument(opts.inputs || []);
  const timers = [];
  const window = {
    localStorage: storage,
    document,
    location: { search: opts.search || '' },
    MutationObserver: function (cb) { this.observe = function () { timers.push(cb); }; }
  };
  // The script's IIFE argument is `typeof window !== 'undefined' ? window : this`,
  // so the context's global object must be the same object that carries the DOM.
  // URLSearchParams is a Node global, not a vm global — hand it to the context.
  const sandbox = Object.assign(window, { globalThis: window, URLSearchParams });
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'referral_code_capture_v1.js' });
  return { window, storage, document, flush: () => timers.forEach(cb => cb()) };
}

/* ---------- 1. the link code reaches the signup field ---------- */
{
  const signup = makeInput('dh-c-ref');
  const buy = makeInput('dh-buy-ref');
  const ctx = loadCapture({ search: '?ref=abc123&x=1', inputs: [signup, buy] });
  assert.strictEqual(signup.value, 'ABC123', 'signup field must be pre-filled from ?ref=');
  assert.strictEqual(buy.value, 'ABC123', 'purchase field must be pre-filled too');
  const saved = JSON.parse(ctx.storage.getItem('dh_ref_code_v1'));
  assert.strictEqual(saved.code, 'ABC123');
  assert.ok(Date.now() - saved.at < 60000, 'stored with a timestamp');
}

/* ---------- 2. a code typed by the user is never overwritten ---------- */
{
  const typed = makeInput('dh-c-ref');
  typed.value = 'MYOWN';
  const ctx = loadCapture({ search: '?ref=ZZZZ99', inputs: [typed] });
  assert.strictEqual(typed.value, 'MYOWN', 'a user-typed code must win');
  assert.strictEqual(ctx.window.DHReferralCapture.get(), 'ZZZZ99',
    'the link code is what gets remembered for later');
}

/* ---------- 3. a stored code comes back on a later visit ---------- */
{
  const signup = makeInput('dh-c-ref');
  loadCapture({
    search: '',
    stored: { code: 'STORE1', at: Date.now() - 24 * 60 * 60 * 1000 },
    inputs: [signup]
  });
  assert.strictEqual(signup.value, 'STORE1', 'a stored code is reapplied inside the window');
}

/* ---------- 4. the window expires, and junk is ignored ---------- */
{
  const stale = makeInput('dh-c-ref');
  const ctx = loadCapture({
    search: '',
    stored: { code: 'OLDONE', at: Date.now() - 61 * 24 * 60 * 60 * 1000 },
    inputs: [stale]
  });
  assert.strictEqual(stale.value, '', 'a code older than 60 days must not be applied');
  assert.strictEqual(ctx.storage.getItem('dh_ref_code_v1'), null, 'expired entry is dropped');

  for (const bad of ['', 'ab', '%20', 'has space', 'a'.repeat(33)]) {
    const input = makeInput('dh-c-ref');
    loadCapture({ search: '?ref=' + encodeURIComponent(bad), inputs: [input] });
    assert.strictEqual(input.value, '', 'rejected ?ref= must not fill anything: ' + bad);
  }
}

/* ---------- 5. modals built later still get the code ---------- */
{
  const signup = makeInput('dh-c-ref');
  const ctx = loadCapture({ search: '?ref=LATER7', inputs: [] });
  const injected = makeInput('dh-c-ref');
  ctx.document.__inputs.set('dh-c-ref', injected);
  ctx.flush();
  assert.strictEqual(injected.value, 'LATER7', 'a repainted input is filled on mutation');
}

/* ---------- 6. the script stays passive ---------- */
{
  const src = read('referral_code_capture_v1.js');
  assert(!/fetch\s*\(/.test(src), 'capture must not call fetch');
  assert(!/XMLHttpRequest/.test(src), 'capture must not call XHR');
  assert(!/referral-code/.test(src), 'capture must not write a code to the server');
  // Strip comments first: the header explains what it does NOT do, and those
  // words must not be mistaken for calls.
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert(!/quota|payment|consume-test|analyse|analyze|DHAuth|\/api\//i.test(code),
    'capture must not touch quota, payment or results');
  assert(/localStorage/.test(src) && /dh-c-ref/.test(src) && /dh-buy-ref/.test(src));
}

/* ---------- 7. the consultant page: money goes to the right group ---------- */
{
  const page = read('consultants.html');
  assert(page.includes('همکاری با اسب سیاه'), 'page states what it is');
  // The independent-counsellor tier is the only one with a commission.
  assert(/برای مشاور مستقل/.test(page), 'independent counsellor tier exists');
  assert(/کارمزد/.test(page), 'commission is named');
  // School employees are explicitly excluded from paid commission.
  assert(/کارمندان مدرسه‌های دولتی/.test(page),
    'page says school employees are excluded from paid referrals');
  assert(/بدون کارمزد و بدون کد فروش/.test(page),
    'the school tier states it is paid nothing');
  // The form must not hand out a code or a rate.
  assert(!/generateCode|createCode|issueCode/i.test(page),
    'the form must never mint a code by itself');
  assert(page.includes('/api/v1/consultant-applications'), 'it posts an application');
  assert(page.includes('novalidate') === false || page.includes('required'),
    'required fields are declared');
  // Conflict-of-interest disclosure is part of the terms, not a footnote.
  assert(/افشای اجباری تعارض منفعت/.test(page), 'disclosure is stated as a condition');
  // Delay and manual settlement must not be promised away.
  assert(/۳۰ روز/.test(page), 'the attribution/payout delay is stated');
}

/* ---------- 7b. nothing may claim the application was stored ---------- */
{
  const page = read('consultants.html');
  // The supervisor's rule, in three parts: the page says the programme is not
  // open, it never says "درخواست ثبت شد" without the server confirming storage,
  // and the fallback says plainly that nothing was saved.
  assert(/برنامه هنوز باز نیست/.test(page),
    'the page must state that the programme is not open yet');
  assert(!/درخواست برای بررسی ثبت شد/.test(page),
    'the fallback must not claim the application is being reviewed');
  assert(/هنوز جایی ذخیره نشده/.test(page),
    'the fallback must say the application was not stored');
  assert(/data\.stored !== true/.test(page) || /body\.stored !== true/.test(page),
    'a 2xx alone must not count as stored');
  assert(/در حال حاضر فرم به سرور وصل نیست/.test(page),
    'the form must say it is not connected to the server');
  // The one sentence that is allowed to say "ثبت شد" must be behind stored===true.
  const okLine = page.indexOf('درخواست ثبت شد');
  const storeCheck = page.indexOf('.stored !== true');
  assert(okLine > -1, 'the confirmed sentence still exists');
  assert(storeCheck > -1 && storeCheck < okLine,
    'the storage check must run before the confirmed sentence can be shown');
  assert(!/کارمزد، پنل مشاور و بسته‌ها هنوز فعال نشده/.test(page) === false,
    'the banner lists what is not active');
}

/* ---------- 8. the form validates before it posts ---------- */
{
  const page = read('consultants.html');
  assert(/\/\^09\\d\{9\}\$\//.test(page), 'phone pattern is enforced client-side');
  assert(/not_government_employee/.test(page), 'consent travels with the payload');
  assert(/cf-consent/.test(page), 'the consent checkbox exists');
}

/* ---------- 9. the public artifact builder allows the new page ---------- */
{
  const builder = read(path.join('..', 'scripts', 'frontend', 'build_public_artifact.py'));
  assert(builder.includes('"consultants.html"'),
    'build_public_artifact.py must allowlist consultants.html or the deploy fails');
  const allow = JSON.parse(read(path.join('..', 'scripts', 'frontend', 'public_allowlist.json')));
  assert(allow.files.includes('consultants.html'), 'allowlist must ship the page');
  assert(allow.files.includes('referral_code_capture_v1.js'), 'allowlist must ship the capture script');
}

console.log('PASS referral capture + consultant page: link survives, capture is passive, '
  + 'paid commission is limited to independent counsellors, form never mints a code');
