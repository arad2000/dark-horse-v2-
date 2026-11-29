'use strict';
/* "A newer version is ready" on the profile.
 *
 * The important contract is absence: when the phone's build matches the
 * published release, the message must not exist in the DOM at all - not be
 * hidden, not be empty. A notice that is merely hidden comes back as soon as
 * some other script toggles a class.
 *
 * Uses jsdom because the module inserts real nodes into a real tree.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let JSDOM;
try {
  JSDOM = require('jsdom').JSDOM;
} catch (e) {
  console.error('jsdom is required for this test');
  throw e;
}

const docs = path.join(__dirname, '..', 'docs');
const read = f => fs.readFileSync(path.join(docs, f), 'utf8');
const moduleSource = read('app_update_notice.js');
const release = JSON.parse(read('app_release.json'));
const swSource = read('sw.js');

const BUILT = (swSource.match(/CACHE\s*=\s*['"]([^'"]+)['"]/) || [])[1];

function profileHtml() {
  // Mirrors the shape shell.js produces, and the shape profile_ux_v1.js reflows to.
  return '<!DOCTYPE html><html><body><div id="app">' +
    '<div class="dh-home-wrap">' +
      '<div class="card">' +
        '<div class="dh-profile-avatar">A</div>' +
        '<h2 class="dh-prof-display-name">NAME</h2>' +
        '<div class="dh-stat-grid"></div>' +
        '<button id="dh-p-journey">j</button>' +
        '<button id="dh-p-buy">b</button>' +
        '<button id="dh-p-out">o</button>' +
      '</div>' +
    '</div>' +
  '</div></body></html>';
}

function run(opts) {
  const options = opts || {};
  const dom = new JSDOM(options.html || profileHtml(), { runScripts: 'outside-only', url: 'https://asbe-siah.ir/' });
  const w = dom.window;

  // Minimal XHR: the module reads sw.js and app_release.json synchronously.
  const requests = [];
  w.XMLHttpRequest = function () {
    this.status = 0;
    this.responseText = '';
    const self = this;
    this.open = function (method, url) { self._url = url; };
    this.setRequestHeader = function () {};
    this.send = function () {
      requests.push(self._url.split('?')[0]);
      if (self._url.indexOf('sw.js') === 0) {
        self.status = 200;
        self.responseText = 'const CACHE = ' + JSON.stringify(options.built || BUILT) + ';';
        return;
      }
      if (self._url.indexOf('app_release.json') === 0) {
        if (options.releaseOffline) return; // status stays 0
        self.status = 200;
        self.responseText = JSON.stringify(
          options.release || { version: release.version, cache: options.published || BUILT });
        return;
      }
    };
  };

  w.eval(moduleSource);
  return { dom, w, requests };
}

function notice(w) { return w.document.getElementById('dh-update-notice'); }

/* ---------- 1. equal versions: the message is never created ---------- */
{
  const { w } = run({ built: 'darkhorse-v82', published: 'darkhorse-v82' });
  assert.strictEqual(notice(w), null, 'equal versions must not create the notice');
  assert.strictEqual(w.document.querySelectorAll('.dh-update-notice').length, 0,
    'no element with the notice class exists anywhere');
  assert.strictEqual(w.document.body.textContent.indexOf('نسخهٔ تازه‌ای'),
    -1, 'the sentence is not in the document text at all');
}

/* ---------- 2. a different published version: exactly one notice, above the card ---------- */
{
  const { w } = run({ built: 'darkhorse-v82', published: 'darkhorse-v83' });
  const box = notice(w);
  assert(box, 'a different version must create the notice');
  assert.strictEqual(w.document.querySelectorAll('.dh-update-notice').length, 1,
    'exactly one notice, however often the profile repaints');

  assert.strictEqual(w.DHUpdateNotice.title,
    'نسخهٔ تازه‌ای از سامانه آماده است. برای دیدن اصلاحات، یک بار به‌روزرسانی کنید.');
  assert(box.textContent.indexOf('نسخهٔ تازه‌ای از سامانه آماده است') >= 0,
    'the required sentence is the one shown');

  const wrap = w.document.querySelector('.dh-home-wrap');
  assert.strictEqual(wrap.firstChild, box, 'the notice is the first thing above the profile card');
  assert.notStrictEqual(box.parentNode, null, 'it is attached');

  const btn = box.querySelector('button');
  assert.strictEqual(btn.textContent, 'به‌روزرسانی', 'one button, labelled به‌روزرسانی');
  assert.strictEqual(box.querySelectorAll('button').length, 1, 'only one button');

  const fine = box.querySelector('.dh-update-notice-fine');
  assert(fine, 'the fine print line exists');
  assert.strictEqual(fine.textContent,
    'اگر بعد از به‌روزرسانی هنوز تفاوتی ندیدید، اپ را یک بار حذف و دوباره نصب کنید.');
}

/* ---------- 3. repainting the profile must not stack notices ---------- */
{
  const { w } = run({ built: 'darkhorse-v82', published: 'darkhorse-v83' });
  for (let i = 0; i < 5; i++) w.DHUpdateNotice.render();
  assert.strictEqual(w.document.querySelectorAll('.dh-update-notice').length, 1,
    'repeated renders keep a single notice');
}

/* ---------- 4. the notice is removed if the version catches up ---------- */
{
  const { w } = run({ built: 'darkhorse-v82', published: 'darkhorse-v83' });
  assert(notice(w), 'starts visible');
  // simulate the app having been updated: the published value now equals ours
  w.XMLHttpRequest = function () {
    const self = this;
    this.status = 0; this.responseText = '';
    this.open = function (m, u) { self._url = u; };
    this.setRequestHeader = function () {};
    this.send = function () {
      self.status = 200;
      self.responseText = self._url.indexOf('sw.js') === 0
        ? 'const CACHE = "darkhorse-v82";'
        : JSON.stringify({ version: '1.0.2', cache: 'darkhorse-v82' });
    };
  };
  w.eval(moduleSource); // reload the module against the new answers
  assert.strictEqual(notice(w), null, 'once versions match, the old notice is removed');
}

/* ---------- 5. no published value, no message (never guess) ---------- */
{
  const { w } = run({ built: 'darkhorse-v82', releaseOffline: true });
  assert.strictEqual(notice(w), null, 'if the release file cannot be read, say nothing');
}

/* ---------- 6. the button's contract ---------- */
{
  const src = moduleSource;
  // account and journey live in localStorage and must survive
  assert(!/localStorage\.(removeItem|clear)/.test(src),
    'the update must not clear localStorage: the session and journey live there');
  // app caches and this origin's service worker are what get cleared
  assert(/caches\.keys\(\)/.test(src) && /caches\.delete\(/.test(src),
    'all app caches are deleted');
  assert(/serviceWorker\.getRegistrations\(\)/.test(src) && /unregister\(\)/.test(src),
    'this origin service worker registrations are removed');
  assert(/location\.reload\(\)/.test(src), 'the page reloads once');
  // uninstalling the app must never be a button
  assert(!/(uninstall|حذف اپ)[^\n]*onclick/i.test(src),
    'uninstalling the app is not a button');
  assert(src.indexOf('حذف و دوباره نصب') > 0, 'it appears only as the fine-print line');
}

/* ---------- 7. the release file is network-first and never migrated ---------- */
{
  assert(/const CACHE = 'darkhorse-v82'/.test(swSource), 'cache version bumped');
  assert(/\/app_release\\\.json\$\/i\.test\(url\.pathname\)[\s\S]{0,120}cache: 'no-store'/.test(swSource),
    'app_release.json is fetched with no-store, never from cache');
  const fetchBranch = swSource.slice(swSource.indexOf("app_release"));
  assert(fetchBranch.indexOf('return;') > -1,
    'the release branch returns before any cache-first handling');
  // and it must not be swept into the new cache by the migration either
  assert(/isDocumentRequest\(req\)/.test(swSource),
    'migration still filters non-asset entries');
}

/* ---------- 8. the release file itself ---------- */
{
  assert(release.version && /^\d+\.\d+\.\d+$/.test(release.version), 'release has a semver version');
  assert.strictEqual(release.cache, BUILT,
    'the published cache id must match the build id, or every reader sees a false update');
}

console.log('PASS update notice: absent when versions match, shown above the card when they differ, one button');
