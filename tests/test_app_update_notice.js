'use strict';
/* "A newer version is ready" on the profile.
 *
 * The important contract is absence: when the phone's build matches the
 * published release, the message must not exist in the DOM at all - not be
 * hidden, not be empty. A notice that is merely hidden comes back as soon as
 * some other script toggles a class.
 *
 * Deliberately dependency-free: CI runs these files with plain `node`, so this
 * uses the same hand-rolled mini-DOM approach as the other frontend tests.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const docs = path.join(__dirname, '..', 'docs');
const read = f => fs.readFileSync(path.join(docs, f), 'utf8');
const moduleSource = read('app_update_notice.js');
const release = JSON.parse(read('app_release.json'));
const swSource = read('sw.js');

const BUILT = (swSource.match(/CACHE\s*=\s*['"]([^'"]+)['"]/) || [])[1];

/* ---------------- a very small DOM ---------------- */
function makeNode(tag) {
  const node = {
    tag: tag || 'div',
    id: '',
    className: '',
    type: '',
    disabled: false,
    onclick: null,
    parentNode: null,
    children: [],
    _text: '',
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k]; },
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
    insertBefore(child, ref) {
      child.parentNode = this;
      const i = this.children.indexOf(ref);
      if (i < 0) this.children.push(child); else this.children.splice(i, 0, child);
      return child;
    },
    removeChild(child) {
      const i = this.children.indexOf(child);
      if (i >= 0) this.children.splice(i, 1);
      child.parentNode = null;
      return child;
    },
    get firstChild() { return this.children[0] || null; },
    get firstElementChild() { return this.children[0] || null; },
    get textContent() {
      let out = this._text;
      for (const c of this.children) out += c.textContent;
      return out;
    },
    set textContent(v) { this._text = String(v); this.children = []; },
    matches(sel) {
      if (sel === '.dh-home-wrap') return String(this.className).split(/\s+/).indexOf('dh-home-wrap') >= 0;
      if (sel === '.dh-update-notice') return this.id === 'dh-update-notice';
      if (sel === '.dh-update-notice-fine') return String(this.className).split(/\s+/).indexOf('dh-update-notice-fine') >= 0;
      if (sel === 'button') return this.tag === 'button';
      if (sel === '.card') return String(this.className).split(/\s+/).indexOf('card') >= 0;
      return false;
    },
    querySelector(sel) {
      for (const c of this.children) {
        if (c.matches(sel)) return c;
        const deep = c.querySelector(sel);
        if (deep) return deep;
      }
      return null;
    },
    querySelectorAll(sel, acc) {
      const out = acc || [];
      for (const c of this.children) {
        if (c.matches(sel)) out.push(c);
        c.querySelectorAll(sel, out);
      }
      return out;
    }
  };
  return node;
}

function makeDocument(profileFirstChildIsHeader) {
  const body = makeNode('body');
  const app = makeNode('div'); app.id = 'app';
  const wrap = makeNode('div'); wrap.className = 'dh-home-wrap';
  const card = makeNode('div');
  card.className = profileFirstChildIsHeader ? 'dh-profile-header' : 'card';
  card.id = 'profile-card';
  card._text = 'card';
  wrap.appendChild(card);
  app.appendChild(wrap);
  body.appendChild(app);

  const byId = new Map([
    ['app', app],
    ['profile-card', card]
  ]);
  const document = {
    readyState: 'complete',
    body,
    documentElement: makeNode('html'),
    createElement: tag => makeNode(tag),
    createTextNode: t => { const n = makeNode('#text'); n._text = String(t); return n; },
    getElementById(id) {
      if (byId.has(id)) return byId.get(id);
      const found = body.querySelectorAll('*').concat([body]).filter(n => n.id === id)[0];
      return found || null;
    },
    addEventListener() {}
  };
  // register the notice id so getElementById can find it after insertion
  const origAppend = wrap.insertBefore.bind(wrap);
  wrap.insertBefore = function (node, ref) {
    const r = origAppend(node, ref);
    if (node.id) byId.set(node.id, node);
    return r;
  };
  return { document, app, wrap, card, byId };
}

function run(opts) {
  const options = opts || {};
  const dom = makeDocument(!!options.headerFirstChild);
  const requests = [];
  const w = {
    document: dom.document,
    navigator: {},
    location: {
      reload() { w.reloads += 1; },
      replace(u) { w.reloads += 1; w.replacedWith = String(u); },
      /* Navigation has to be observable, but which method a browser uses is
       * not the contract — only that the reader lands on a new document. */
      assign(u) { w.reloads += 1; w.replacedWith = String(u); },
      href: 'https://asbe-siah.ir/?x=1',
      search: '?x=1'
    },
    reloads: 0,
    replacedWith: null,
    URL: URL,
    caches: {
      deleted: [],
      keys() { return Promise.resolve(['darkhorse-v82', 'darkhorse-v83']); },
      delete(k) { w.caches.deleted.push(k); return Promise.resolve(true); }
    },
    serviceWorkerNoop: null,
    XMLHttpRequest: function () {
      const self = this;
      this.status = 0;
      this.responseText = '';
      this.open = function (m, url) { self._url = url; };
      this.setRequestHeader = function () {};
      this.send = function () {
        requests.push(String(self._url).split('?')[0]);
        if (self._url.indexOf('sw.js') === 0) {
          self.status = 200;
          self.responseText = 'const CACHE = ' + JSON.stringify(options.built || BUILT) + ';';
          return;
        }
        if (self._url.indexOf('app_release.json') === 0) {
          if (options.releaseOffline) return;
          self.status = 200;
          self.responseText = JSON.stringify(
            options.release || { version: release.version, cache: options.published || BUILT });
        }
      };
    },
    setTimeout: (fn) => { fn(); return 0; },
    Promise
  };
  w.navigator.serviceWorker = {
    unregistered: 0,
    getRegistrations() {
      return Promise.resolve([
        { unregister() { w.navigator.serviceWorker.unregistered += 1; return Promise.resolve(true); } }
      ]);
    }
  };
  w.MutationObserver = undefined; // boot() then renders once, no observer loop
  if (options.webview) w.navigator.userAgent = 'Mozilla/5.0 (Linux; Android 13; SM-G991B wv) AppleWebKit/537.36';
  w.window = w;
  vm.createContext(w);
  vm.runInContext(moduleSource, w);
  return { w, dom, requests };
}

const notice = (run_) => run_.dom.byId.get('dh-update-notice') || null;

/* Tests 7b and 7c resolve promises. They are collected here and awaited at the
 * end, so a failure inside a callback fails the run instead of vanishing. */
const pendingTests = [];
function later(promise) { pendingTests.push(Promise.resolve(promise)); }

/* ---------- 1. equal versions: the message is never created ---------- */
{
  const r = run({ built: 'darkhorse-v83', published: 'darkhorse-v83' });
  assert.strictEqual(notice(r), null, 'equal versions must not create the notice');
  assert.strictEqual(r.dom.document.body.querySelectorAll('.dh-update-notice').length, 0,
    'no element with the notice class exists anywhere');
  assert.strictEqual(r.dom.document.body.textContent.indexOf('نسخهٔ تازه‌ای'), -1,
    'the sentence is not in the document text at all');
}

/* ---------- 2. a different version: one notice, immediately above the card ---------- */
for (const headerFirstChild of [false, true]) {
  const r = run({ built: 'darkhorse-v82', published: 'darkhorse-v83', headerFirstChild });
  const box = notice(r);
  const shape = headerFirstChild ? 'reflowed (dh-profile-header)' : 'shell (.card)';
  assert(box, shape + ': a different version must create the notice');
  assert.strictEqual(r.dom.wrap.querySelectorAll('.dh-update-notice').length, 1,
    shape + ': exactly one notice');
  assert.strictEqual(r.dom.wrap.children[0], box, shape + ': the notice is above the card');
  assert.strictEqual(box.parentNode, r.dom.wrap, shape + ': attached to the profile wrap');
  assert.strictEqual(r.dom.card.children.length, 0, shape + ': the card is not invaded');

  assert.strictEqual(r.w.DHUpdateNotice.title,
    'نسخهٔ تازه‌ای از سامانه آماده است. برای دیدن اصلاحات، یک بار به‌روزرسانی کنید.');
  assert(box.textContent.indexOf('نسخهٔ تازه‌ای از سامانه آماده است') >= 0,
    shape + ': the required sentence is the one shown');

  const buttons = box.querySelectorAll('button');
  assert.strictEqual(buttons.length, 1, shape + ': exactly one button');
  assert.strictEqual(buttons[0].textContent, 'به‌روزرسانی', shape + ': the button is labelled به‌روزرسانی');

  const fine = box.querySelector('.dh-update-notice-fine');
  assert(fine, shape + ': the fine print exists');
  assert.strictEqual(fine.textContent,
    'اگر بعد از به‌روزرسانی هنوز تفاوتی ندیدید، اپ را یک بار حذف و دوباره نصب کنید.');
  assert.strictEqual(box.querySelectorAll('.dh-update-notice-fine').length, 1,
    shape + ': the uninstall advice appears exactly once');
}

/* ---------- 3. repainting the profile must not stack notices ---------- */
{
  const r = run({ built: 'darkhorse-v82', published: 'darkhorse-v83' });
  for (let i = 0; i < 5; i++) r.w.DHUpdateNotice.render();
  assert.strictEqual(r.dom.wrap.querySelectorAll('.dh-update-notice').length, 1,
    'repeated renders keep a single notice and do not insert around themselves');
}

/* ---------- 4. the notice disappears when the versions catch up ---------- */
{
  const r = run({ built: 'darkhorse-v82', published: 'darkhorse-v83' });
  assert(notice(r), 'starts visible');
  r.w.XMLHttpRequest = function () {
    const self = this;
    this.status = 0; this.responseText = '';
    this.open = function (m, url) { self._url = url; };
    this.setRequestHeader = function () {};
    this.send = function () {
      self.status = 200;
      self.responseText = self._url.indexOf('sw.js') === 0
        ? 'const CACHE = "darkhorse-v83";'
        : JSON.stringify({ version: '1.0.2', cache: 'darkhorse-v83' });
    };
  };
  vm.runInContext(moduleSource, r.w); // fresh module, new answers
  assert.strictEqual(r.dom.wrap.querySelectorAll('.dh-update-notice').length, 0,
    'once versions match, the stale notice is removed');
}

/* ---------- 5. no published value, no message (never guess) ---------- */
{
  const r = run({ built: 'darkhorse-v83', releaseOffline: true });
  assert.strictEqual(notice(r), null, 'if the release file cannot be read, say nothing');
}

/* ---------- 6. the button's contract ---------- */
{
  const src = moduleSource;
  assert(!/localStorage\.(removeItem|clear)/.test(src),
    'the update must not clear localStorage: the session and journey live there');
  assert(/caches\.keys\(\)/.test(src) && /caches\.delete\(/.test(src),
    'all app caches are deleted');
  assert(/serviceWorker\.getRegistrations\(\)/.test(src) && /unregister\(\)/.test(src),
    'this origin service worker registrations are removed');
  assert(/location\.reload\(\)/.test(src), 'the page reloads once');
  assert(!/(uninstall|حذف اپ)[^\n]*onclick/i.test(src),
    'uninstalling the app is not a button');
  assert(src.indexOf('حذف و دوباره نصب') > 0, 'it appears only as the fine-print line');
}

/* ---------- 7. pressing the button clears caches + SW and reloads once ---------- */
{
  const r = run({ built: 'darkhorse-v82', published: 'darkhorse-v83' });
  const btn = notice(r).querySelector('button');
  btn.onclick({ preventDefault() {}, stopPropagation() {} });
  later(Promise.resolve().then(() => new Promise(res => setTimeout(res, 0))).then(() => {
    assert.deepStrictEqual(r.w.caches.deleted.sort(), ['darkhorse-v82', 'darkhorse-v83'],
      'every app cache is deleted');
    assert.strictEqual(r.w.navigator.serviceWorker.unregistered, 1,
      'this origin service worker is unregistered');
    assert.strictEqual(r.w.reloads, 1, 'the page reloads exactly once');
    assert.strictEqual(btn.disabled, true, 'the button cannot be pressed twice');
    afterButton();
  }));
}

/* ---------- 7b. the button really lands on a fresh document ---------- */
{
  const r = run({ built: 'darkhorse-v82', published: 'darkhorse-v83' });
  const btn = notice(r).querySelector('button');
  btn.onclick({ preventDefault() {}, stopPropagation() {} });
  later(Promise.resolve().then(() => new Promise(res => setTimeout(res, 0))).then(() => {
    const landed = r.w.replacedWith || r.w.location.href;
    assert(landed && landed !== 'https://asbe-siah.ir/?x=1',
      'the update navigates to a different document, not to the cached one');
    assert(/dhv=\d+/.test(landed),
      'the new URL carries a parameter the worker has never cached — a plain reload can serve the old build');
    assert.strictEqual(r.w.reloads, 1, 'exactly one navigation');
    assert.strictEqual(r.w.caches.deleted.length, 2, 'every app cache is cleared first');
  }));
}

/* ---------- 7c. in a WebView the banner must not pretend ---------- */
{
  const r = run({ built: 'darkhorse-v82', published: 'darkhorse-v83', webview: true });
  const box = notice(r);
  assert(box, 'the reader is still told a newer version exists');
  assert.strictEqual(box.querySelector('button'), null,
    'a WebView cannot update itself by clearing a cache, so it must not offer a button that does nothing');
  assert(/نسخهٔ تازه/.test(box.textContent), 'the text still names the situation');
  assert(/نصب کنید|مرورگر/.test(box.textContent), 'and says what actually works: a new install, or the browser');
  assert(!/به‌روزرسانی کنید/.test(box.textContent), 'it must not claim an in-place update');
}

/* ---------- 8. the release file is network-first and never cached ---------- */
function afterButton() {
  assert(/const CACHE = 'darkhorse-v83'/.test(swSource), 'cache version bumped');

/* The release plumbing has to be wired end to end, or no device ever hears
 * about an update: the published cache, the worker's cache and the URL the
 * worker is registered under must all name the same version. */
{
  const fs = require('fs');
  const path = require('path');
  const root = path.join(__dirname, '..', 'docs');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const boot = fs.readFileSync(path.join(root, 'pwa-boot.js'), 'utf8');
  const release = JSON.parse(fs.readFileSync(path.join(root, 'app_release.json'), 'utf8'));
  const built = (sw.match(/const CACHE = '([^']+)'/) || [])[1];
  assert.ok(built, 'sw.js declares its cache version');
  assert.strictEqual(release.cache, built,
    'app_release.json must publish the cache the worker actually builds — otherwise every installed app believes it is up to date and never offers the update');
  const registered = (boot.match(/sw\.js\?v=(\d+)/) || [])[1];
  assert.strictEqual('v' + registered, built.replace('darkhorse-', ''),
    'pwa-boot.js must register the worker under the current cache version');
  assert.match(release.released_at, /^\d{4}-\d{2}-\d{2}$/, 'released_at is a plain date');

  /* The registration itself is a ?v= script, and the worker serves ?v= scripts
   * cache-first. If index.html points at an older boot file, installed apps keep
   * executing the old registration and never learn about the new worker. */
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const bootInHtml = (html.match(/pwa-boot\.js\?v=(\d+)/) || [])[1];
  assert.strictEqual(bootInHtml, '84',
    'index.html must load the current pwa-boot.js, or the new worker is never registered');
  assert.ok(Number(bootInHtml) > 80, 'the boot script version must be bumped with the worker, never left behind');
}
  const branch = swSource.slice(swSource.indexOf('app_release'));
  assert(/cache: 'no-store'/.test(branch.slice(0, 200)),
    'app_release.json is fetched with no-store, never from cache');
  assert(branch.indexOf('return;') > -1 && branch.indexOf('return;') < 200,
    'the release branch returns before any cache-first handling');

  /* ---------- 9. the release file itself ---------- */
  assert(release.version && /^\d+\.\d+\.\d+$/.test(release.version), 'release has a semver version');
  assert.strictEqual(release.cache, BUILT,
    'the published cache id must match the build id, or every reader sees a false update');

  console.log('PASS update notice: absent when versions match, shown above the card when they differ, one button');
}

Promise.all(pendingTests).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
