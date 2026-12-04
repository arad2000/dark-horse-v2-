'use strict';
/* The admin signup alarm must actually reach an admin's eyes.
 *
 * This test exists because the backend shipped without its UI: the alarm
 * endpoint was live while main's profile_ux_v1.js never called it, so no admin
 * could see anything. A backend-only test would have passed the whole time.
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
const PROFILE_JS = read('docs/profile_ux_v1.js');
const INDEX_HTML = read('docs/index.html');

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
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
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
    set innerHTML(v) { this._html = String(v); this.children = parseHtml(String(v), this); },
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
  // Real DOM: assigning className also defines the classList entries.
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
  Object.defineProperty(node, 'firstElementChild', { get() { return this.children[0] || null; } });
  return node;
}

/* Parse the two markup shapes this feature produces. */
function parseHtml(html, parent) {
  const out = [];
  const re = /<span class="([^"]*)"[^>]*>([\s\S]*?)<\/span>|<button[^>]*class="([^"]*)"[^>]*>([\s\S]*?)<\/button>/g;
  let m;
  while ((m = re.exec(html))) {
    const el = makeNode(m[1] ? 'span' : 'button');
    (m[1] || m[3] || '').split(/\s+/).filter(Boolean).forEach((c) => el.classList.add(c));
    el.textContent = m[2] != null ? m[2] : m[4];
    el.parentNode = parent || null;
    out.push(el);
  }
  return out;
}

function matches(node, sel) {
  if (!sel) return false;
  if (sel[0] === '.') return node.classList.contains(sel.slice(1));
  if (sel[0] === '#') return node.id === sel.slice(1);
  if (sel[0] === '[') {
    const attr = sel.slice(1, -1).split('=')[0];
    return Object.prototype.hasOwnProperty.call(node.attrs, attr);
  }
  return node.tag === sel;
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

function makeDocument() {
  const body = makeNode('body');
  const app = makeNode('div');
  app.id = 'app';
  body.appendChild(app);
  const byId = {};
  return {
    body,
    readyState: 'complete',
    documentElement: makeNode('html'),
    getElementById(id) {
      if (byId[id]) return byId[id];
      return query(body, '#' + id, true);
    },
    createElement: makeNode,
    querySelector(sel) { return query(body, sel, true); },
    querySelectorAll(sel) { return query(body, sel, false); },
    addEventListener() {},
    _register(node) { byId[node.id] = node; }
  };
}

/* ---------------- profile fixture ---------------- */
function profileCard() {
  const wrap = makeNode('div');
  wrap.className = 'dh-home-wrap';
  const card = makeNode('div');
  card.className = 'card';
  const mk = (tag, cls, id) => {
    const n = makeNode(tag);
    if (cls) n.className = cls;
    if (id) n.id = id;
    card.appendChild(n);
    return n;
  };
  mk('div', 'dh-profile-avatar');
  mk('h2', 'dh-prof-display-name').textContent = 'Admin';
  mk('p', 'dh-prof-date').textContent = '2026';
  mk('div', 'dh-stat-grid');
  const last = mk('div', 'dh-last-card dh-last-empty');
  mk('button', '', 'dh-p-journey');
  mk('button', '', 'dh-p-buy');
  mk('button', '', 'dh-p-out');
  wrap.appendChild(card);
  return { wrap, card, last };
}

function boot({ role = 'admin', alarm, users = [] }) {
  const document = makeDocument();
  const calls = [];
  const ackBodies = [];
  const storageWrites = [];

  const fakeStorage = (name) => ({
    setItem(k, v) { storageWrites.push([name, k]); },
    getItem() { return null; },
    removeItem() {}
  });

  const window = {
    document,
    location: { href: '', assign() {}, replace() {} },
    navigator: { clipboard: null },
    setTimeout() { throw new Error('the alarm must not schedule a timer'); },
    setInterval() { throw new Error('the alarm must not poll'); },
    requestAnimationFrame(fn) { return fn && fn(); },
    localStorage: fakeStorage('localStorage'),
    sessionStorage: fakeStorage('sessionStorage'),
    API_BASE: 'https://api.example',
    DHAuth: {
      isLoggedIn: () => true,
      getUser: () => ({ name: 'Admin', role, user_id: 7 }),
      getSession: () => ({ token: 'tok-123' })
    },
    DHShell: { renderProfile() {} },
    fetch(url, opts) {
      const u = String(url);
      const method = (opts && opts.method) || 'GET';
      calls.push({ url: u, method });
      if (u.indexOf('/signups/alarm/ack') !== -1) {
        ackBodies.push(JSON.parse(opts.body));
        return Promise.resolve({ ok: true, json: () => Promise.resolve({
          count: 0, names: [], names_truncated: false, newest_user_id: null,
          last_seen_user_id: 999, seen_at: '2026-01-01T00:00:00Z'
        }) });
      }
      if (u.indexOf('/signups/alarm') !== -1) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(alarm) });
      }
      if (u.indexOf('/admin/users') !== -1) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(users) });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    }
  };
  window.window = window;
  window.global = window;

  const context = vm.createContext(window);
  vm.runInContext(PROFILE_JS, context);

  const { wrap } = profileCard();
  // The profile lives inside #app, exactly as the shell mounts it.
  document.getElementById('app').appendChild(wrap);
  document._register(wrap);

  window.DHShell.renderProfile();
  return { window, document, calls, ackBodies, storageWrites, wrap };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

(async () => {
  /* ---------------- source-level contracts ---------------- */
  const start = PROFILE_JS.indexOf('// SIGNUP ALARM');
  const end = PROFILE_JS.indexOf('// END SIGNUP ALARM');
  assert.ok(start !== -1 && end !== -1, 'the signup alarm block must exist');
  const block = PROFILE_JS.slice(start, end);
  const code = block.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, ' ');

  assert.ok(!/\b(local|session)Storage\s*\./.test(code),
    'the alarm must not keep its bookmark in browser storage');
  assert.ok(code.indexOf('setInterval') === -1, 'the alarm must not poll');
  assert.ok(code.indexOf('setTimeout') === -1, 'the alarm must not schedule');
  assert.ok(block.indexOf("' نفر ثبت‌نام کرده'") !== -1,
    'the line must read "N نفر ثبت‌نام کرده"');
  assert.ok(PROFILE_JS.indexOf('ensureSignupAlarmBox(shell);') < PROFILE_JS.indexOf('shell.appendChild(head);'),
    'the alarm must be inserted before the profile header');
  assert.ok(PROFILE_JS.indexOf('function renderAdminUsers(') !== -1,
    'the existing admin user list must remain');
  assert.ok(/profile_ux_v1\.js\?v=\d+/.test(INDEX_HTML), 'the script must stay versioned');

  /* ---------------- admin sees it ---------------- */
  const alarm = {
    count: 3,
    names: [{ name: 'سارا' }, { name: 'رضا' }, { name: 'مینا' }],
    names_truncated: false,
    newest_user_id: 903,
    last_seen_user_id: 900,
    seen_at: null
  };
  const admin = boot({ alarm, users: [{ user_id: 7, name: 'Admin', phone: '0900', status: 'active' }] });
  await flush();

  const shell = admin.wrap.querySelector('.dh-profile-v2');
  assert.ok(shell, 'the profile shell must be built for an admin');
  const box = admin.document.getElementById('dh-signup-alarm');
  assert.ok(box, 'an admin must see the signup alarm');
  assert.strictEqual(shell.children[0].id, 'dh-signup-alarm',
    'the alarm must be the first element of the profile, above the header');
  assert.strictEqual(shell.children[1].className, 'dh-profile-header',
    'the header must come after the alarm');

  assert.ok(/۳ نفر ثبت‌نام کرده/.test(box.textContent),
    'the line must read "۳ نفر ثبت‌نام کرده", got: ' + box.textContent);
  ['سارا', 'رضا', 'مینا'].forEach((n) => {
    assert.ok(box.textContent.indexOf(n) !== -1, 'name must be shown: ' + n);
  });
  assert.ok(!/09\d{9}/.test(box.innerHTML), 'no phone number may appear in the alarm');

  const alarmGets = admin.calls.filter((c) => c.url.indexOf('/signups/alarm') !== -1 && c.method === 'GET');
  assert.strictEqual(alarmGets.length, 1, 'exactly one alarm request per render');

  /* the existing admin panel is still there */
  const panel = admin.document.getElementById('dh-admin-panel');
  assert.ok(panel, 'the existing admin panel must still mount');

  /* «دیدم» clears, and posts what was shown */
  const ack = box.querySelector('.dh-signup-alarm-ack');
  assert.ok(ack, 'the ack button must exist');
  assert.strictEqual(ack.textContent.trim(), 'دیدم');
  ack.disabled = false;
  ack.onclick();
  await flush();
  assert.strictEqual(admin.ackBodies.length, 1, 'ack must be posted once');
  assert.strictEqual(admin.ackBodies[0].up_to_user_id, 903,
    'ack must send the newest id that was shown');
  assert.strictEqual(admin.document.getElementById('dh-signup-alarm'), null,
    'the line must disappear after «دیدم»');

  assert.deepStrictEqual(
    admin.storageWrites.filter(([, k]) => /alarm|signup|seen/i.test(k)), [],
    'the alarm must not write a bookmark to browser storage'
  );

  /* ---------------- zero: no line ---------------- */
  const zero = boot({ alarm: { count: 0, names: [], newest_user_id: null, last_seen_user_id: 900 } });
  await flush();
  assert.strictEqual(zero.document.getElementById('dh-signup-alarm'), null,
    'with no new registrations there must be no line');

  /* ---------------- ordinary user: nothing ---------------- */
  const guest = boot({ role: 'user', alarm });
  await flush();
  assert.strictEqual(guest.document.getElementById('dh-signup-alarm'), null,
    'an ordinary user must never see the alarm');
  assert.strictEqual(guest.document.getElementById('dh-admin-panel'), null,
    'an ordinary user must not get the admin panel');
  assert.strictEqual(guest.calls.filter((c) => c.url.indexOf('signups/alarm') !== -1).length, 0,
    'an ordinary user must cause zero alarm requests');

  console.log('PASS admin signup alarm UI: above header, count+names only, one GET, '
    + 'ack clears and stays cleared, no browser storage, admin-only');
})();
