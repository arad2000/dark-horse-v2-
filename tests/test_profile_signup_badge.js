'use strict';
/* The signup count must be on the profile TAB, before the tab is opened.
 *
 * The first version of this feature put the line inside the profile only, so
 * the admin had to open the tab to discover whether anything had happened.
 * The requirement is the opposite: the number is what tells the admin whether
 * opening the tab is worth it.
 *
 * Deliberately dependency-free — CI runs these with plain `node` — so this
 * uses the same hand-rolled mini-DOM approach as test_app_update_notice.js.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const BADGE_JS = read('docs/profile_signup_badge.js');
const PROFILE_JS = read('docs/profile_ux_v1.js');
const INDEX_HTML = read('docs/index.html');
const ALLOWLIST = JSON.parse(read('scripts/frontend/public_allowlist.json'));

/* ---------------- a very small DOM ---------------- */
function makeNode(tag) {
  const node = {
    tag: tag || 'div',
    id: '',
    type: '',
    disabled: false,
    onclick: null,
    parentNode: null,
    children: [],
    _text: '',
    _html: '',
    attrs: {},
    style: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k]; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); },
    appendChild(child) {
      if (child.parentNode) child.remove();
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      child.parentNode = this;
      const i = this.children.indexOf(ref);
      if (i < 0) this.children.push(child); else this.children.splice(i, 0, child);
      return child;
    },
    remove() {
      if (!this.parentNode) return;
      const i = this.parentNode.children.indexOf(this);
      if (i >= 0) this.parentNode.children.splice(i, 1);
      this.parentNode = null;
    },
    set textContent(v) { this._text = String(v); this._html = ''; },
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); },
    set innerHTML(v) { this._html = String(v); this.children = []; },
    get innerHTML() { return this._html; },
    querySelector(sel) { return query(node, sel, true); },
    querySelectorAll(sel) { return query(node, sel, false); },
    classList: null
  };
  const classes = new Set();
  node.classList = {
    add(c) { classes.add(c); },
    remove(c) { classes.delete(c); },
    contains(c) { return classes.has(c); },
    toggle(c) { classes.has(c) ? classes.delete(c) : classes.add(c); }
  };
  let classValue = '';
  Object.defineProperty(node, 'className', {
    get() { return classValue; },
    set(v) {
      classValue = String(v == null ? '' : v);
      classes.clear();
      classValue.split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
    }
  });
  Object.defineProperty(node, 'firstChild', { get() { return this.children[0] || null; } });
  return node;
}

/* Supports tag, .class, #id, [attr], [attr="value"] and simple compounds
 * such as `button[data-tab="profile"]` — the shape the real markup uses. */
function matches(node, sel) {
  if (!sel) return false;
  let rest = String(sel).trim();
  if (!rest) return false;

  // leading tag name, if any
  const tag = rest.match(/^[a-zA-Z][\w-]*/);
  if (tag) {
    if (node.tag !== tag[0]) return false;
    rest = rest.slice(tag[0].length);
  }

  // the remaining simple selectors, in any order
  const part = /\[([\w-]+)(?:="([^"]*)")?\]|\.([\w-]+)|#([\w-]+)/g;
  let m;
  let consumed = 0;
  while ((m = part.exec(rest))) {
    consumed += m[0].length;
    if (m[1]) { // [attr] or [attr="value"]
      if (!Object.prototype.hasOwnProperty.call(node.attrs, m[1])) return false;
      if (m[2] !== undefined && String(node.attrs[m[1]]) !== m[2]) return false;
    } else if (m[3]) { // .class
      if (!node.classList.contains(m[3])) return false;
    } else if (m[4]) { // #id
      if (node.id !== m[4]) return false;
    }
  }
  return consumed === rest.length;
}

function query(root, sel, first) {
  const found = [];
  (function walk(n) {
    n.children.forEach((c) => {
      if (matches(c, sel)) found.push(c);
      walk(c);
    });
  })(root);
  return first ? (found[0] || null) : found;
}

function makeTabbar() {
  const nav = makeNode('nav');
  nav.id = 'dh-tabbar';
  ['home', 'journey', 'spark', 'profile'].forEach((tab) => {
    const btn = makeNode('button');
    btn.setAttribute('data-tab', tab);
    const lbl = makeNode('span');
    lbl.className = 'lbl';
    lbl.textContent = tab;
    btn.appendChild(lbl);
    nav.appendChild(btn);
  });
  return nav;
}

function makeDocument() {
  const body = makeNode('body');
  const app = makeNode('div');
  app.id = 'app';
  body.appendChild(app);
  const listeners = {};
  return {
    body,
    readyState: 'complete',
    visibilityState: 'visible',
    documentElement: makeNode('html'),
    getElementById(id) { return query(body, '#' + id, true); },
    createElement: makeNode,
    querySelector(sel) { return query(body, sel, true); },
    querySelectorAll(sel) { return query(body, sel, false); },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    _fire(type) { (listeners[type] || []).forEach((fn) => fn({})); }
  };
}

/* An observer that records the callback so the test can drive it. */
function makeObserver() {
  const observers = [];
  function MutationObserver(cb) { this.cb = cb; observers.push(this); }
  MutationObserver.prototype.observe = function () {};
  MutationObserver._fire = () => observers.forEach((o) => o.cb([]));
  return MutationObserver;
}

/* ---------------- harness ---------------- */
function boot({ role = 'admin', count = 3, token = 'tok-123', withTabbar = true, users = [] }) {
  const document = makeDocument();
  const calls = [];
  const storageWrites = [];
  const MutationObserver = makeObserver();

  if (withTabbar) document.body.appendChild(makeTabbar());

  const fakeStorage = (name) => ({
    setItem(k) { storageWrites.push([name, k]); },
    getItem() { return null; },
    removeItem() {}
  });

  const user = { name: 'Admin', role, user_id: 7 };
  const window = {
    document,
    location: { href: '', assign() {}, replace() {} },
    navigator: { clipboard: null },
    MutationObserver,
    setTimeout() { throw new Error('the badge must not schedule a timer'); },
    setInterval() { throw new Error('the badge must not poll'); },
    localStorage: fakeStorage('localStorage'),
    sessionStorage: fakeStorage('sessionStorage'),
    API_BASE: 'https://api.example',
    DHAuth: {
      isLoggedIn: () => true,
      getUser: () => user,
      getSession: () => (token ? { token, user } : null)
    },
    DHShell: { renderProfile() {} },
    fetch(url, opts) {
      calls.push({ url: String(url), method: (opts && opts.method) || 'GET' });
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          count, names: [], names_truncated: false,
          newest_user_id: 903, last_seen_user_id: 900, seen_at: null
        })
      });
    }
  };
  window.window = window;
  window.global = window;

  vm.runInContext(BADGE_JS, vm.createContext(window));
  return { window, document, calls, storageWrites, MutationObserver, user };
}

const flush = () => new Promise((r) => setImmediate(r));

(async () => {
  /* ---------------- source-level contracts ---------------- */
  const code = BADGE_JS
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/[^\n]*/g, ' ');

  assert.strictEqual(code.indexOf('setInterval'), -1, 'the badge must not poll');
  assert.strictEqual(code.indexOf('setTimeout'), -1, 'the badge must not schedule a timer');
  assert.ok(!/\b(local|session)Storage\s*\./.test(code),
    'the count must not be kept in browser storage');

  /* The role guard must run before fetch, so a normal user causes no request. */
  assert.ok(BADGE_JS.indexOf('isAlarmAdmin(currentUser())') < BADGE_JS.indexOf('fetch('),
    'the admin check must come before the request');

  /* Loaded on boot, not from the profile render path. */
  assert.ok(INDEX_HTML.indexOf('profile_signup_badge.js?v=') !== -1,
    'the badge script must be loaded by index.html');
  assert.ok(INDEX_HTML.indexOf('shell.js?v=') < INDEX_HTML.indexOf('profile_signup_badge.js'),
    'the badge needs the tab bar, so it must load after shell.js');

  /* The deploy allowlist decides what actually reaches the site. */
  assert.ok(ALLOWLIST.files.indexOf('profile_signup_badge.js') !== -1,
    'the badge script must be in the deploy allowlist or production never gets it');
  assert.ok(ALLOWLIST.files.indexOf('profile_ux_v1.js') !== -1,
    'the profile script must stay in the deploy allowlist');

  /* ---------------- admin: number on the tab ---------------- */
  const admin = boot({ count: 3 });
  await flush();

  const tab = admin.document.querySelector('[data-tab="profile"]');
  const badge = tab.querySelector('.dh-profile-signup-badge');
  assert.ok(badge, 'an admin must see the count on the profile tab');
  assert.strictEqual(badge.textContent, '۳',
    'the tab must show the count in Persian digits, got: ' + badge.textContent);
  assert.strictEqual(admin.document.getElementById('dh-profile-signup-badge'), badge,
    'the badge is addressable by id');

  /* Number only — no names leak onto the tab. */
  assert.strictEqual(badge.children.length, 0, 'the badge is a number, not a list');

  /* One request on boot, and it never repeats on its own. */
  assert.strictEqual(admin.calls.length, 1, 'exactly one request on boot');
  assert.ok(/\/api\/v1\/admin\/signups\/alarm$/.test(admin.calls[0].url),
    'the boot request goes to the alarm endpoint');

  /* ---------------- the tab bar is rebuilt: badge comes back ---------------- */
  const fresh = makeTabbar();
  const old = admin.document.getElementById('dh-tabbar');
  old.remove();
  admin.document.body.appendChild(fresh);
  admin.MutationObserver._fire();
  const readded = fresh.querySelector('.dh-profile-signup-badge');
  assert.ok(readded, 'the badge must be re-attached when shell.js rebuilds the tab bar');
  assert.strictEqual(readded.textContent, '۳', 'the re-attached badge keeps the count');

  /* Re-attaching must not trigger another request. */
  assert.strictEqual(admin.calls.length, 1, 'redrawing the tab bar is not a re-read');

  /* Redrawing must settle: a paint that rewrites an unchanged badge replaces
   * a text node, the observer sees that mutation, and the page spins forever.
   * Repeating the tick must therefore leave the DOM untouched. */
  let writes = 0;
  const settledText = readded.textContent;
  Object.defineProperty(readded, 'textContent', {
    configurable: true,
    get() { return settledText; },
    set(v) { writes += 1; this._text = v; }
  });
  for (let i = 0; i < 5; i += 1) admin.MutationObserver._fire();
  assert.strictEqual(writes, 0,
    'an unchanged badge must not be rewritten — that is an observer loop');

  /* ---------------- zero: no badge ---------------- */
  const zero = boot({ count: 0 });
  await flush();
  assert.strictEqual(zero.document.querySelector('.dh-profile-signup-badge'), null,
    'with no new registrations there must be no badge');

  /* ---------------- ordinary user: nothing at all ---------------- */
  const guest = boot({ role: 'user' });
  await flush();
  assert.strictEqual(guest.document.querySelector('.dh-profile-signup-badge'), null,
    'an ordinary user must never see the count');
  assert.strictEqual(guest.calls.length, 0,
    'an ordinary user must cause zero requests');

  /* support accounts are admins on the API side, so they get the count too */
  const support = boot({ role: 'support' });
  await flush();
  assert.ok(support.document.querySelector('.dh-profile-signup-badge'),
    'a support account is an admin on the API and must see the count');

  /* ---------------- «دیدم» clears the tab ---------------- */
  const cleared = boot({ count: 2 });
  await flush();
  assert.ok(cleared.document.querySelector('.dh-profile-signup-badge'), 'badge present first');
  cleared.window.DHSignupBadge.clear();
  assert.strictEqual(cleared.document.querySelector('.dh-profile-signup-badge'), null,
    'clearing removes the badge from the tab');
  assert.strictEqual(cleared.window.DHSignupBadge.count, 0, 'the stored count resets');

  /* The profile must call that hook from «دیدم», not from anywhere else. */
  const ackAt = PROFILE_JS.indexOf('DHSignupBadge.clear');
  assert.ok(ackAt !== -1, '«دیدم» must clear the tab badge');
  assert.ok(PROFILE_JS.indexOf('signups/alarm/ack') < ackAt,
    'the clear happens in the acknowledgement handler');

  /* ---------------- no bookmark in browser storage ---------------- */
  assert.deepStrictEqual(
    admin.storageWrites.filter(([, k]) => /alarm|signup|seen|badge/i.test(k)), [],
    'the count must not be cached in browser storage'
  );

  console.log('PASS signup badge: number on the profile tab before opening it, '
    + 'one request on boot, admin-only, no polling, «دیدم» clears it');
})();
