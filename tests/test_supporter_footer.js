'use strict';
/* Infrastructure supporter line.
 *
 * Contract:
 *   - present once, at the bottom of each public page, linking to liara.ir;
 *   - absent from the admin pages;
 *   - hidden while a journey is running, restored afterwards;
 *   - the link survives the shell rebuilding #app;
 *   - nothing else is touched.
 */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const path = require('path');

const docs = path.join(__dirname, '..', 'docs');
const read = f => fs.readFileSync(path.join(docs, f), 'utf8');

const LINE = 'حامی زیرساختی:';
const LINK = 'https://liara.ir';

/* ---------- 1. the line exists in the public pages, once each ---------- */
for (const page of ['index.html', 'privacy.html']) {
  const html = read(page);
  const count = (html.match(/class="dh-support-foot"/g) || []).length;
  assert.strictEqual(count, 1, page + ' must carry exactly one supporter footer');
  assert(html.includes(LINE), page + ' must show the supporter line');
  assert(html.includes(LINK), page + ' must link to liara.ir');
  assert(/rel="noopener noreferrer"/.test(html), page + ': external link is rel-safe');
  assert(/target="_blank"/.test(html), page + ': external link opens away from the app');
  // the credit is small and muted, not a button
  assert(/\.dh-support-foot\s*\{[^}]*font-size:\.72rem/.test(html.replace(/\s+/g, ' ')) ||
         /\.dh-support-foot \{ margin-top[^}]*font-size:\.72rem/.test(html),
         page + ': the line is small');
}

/* ---------- 2. it must NOT appear in the admin panels ---------- */
for (const page of ['admin_referrals.html', 'admin.html']) {
  const html = read(page);
  assert(!html.includes('dh-support-foot'), page + ' must not show the supporter footer');
  assert(!html.includes('liara.ir'), page + ' must not reference liara.ir');
}

/* ---------- 3. the footer is outside #app, so view swaps cannot remove it ---------- */
{
  const html = read('index.html');
  const appOpen = html.indexOf('<div class="container" id="app">');
  const appClose = html.indexOf('</div>', html.lastIndexOf('</main>'));
  const foot = html.indexOf('id="dh-support-foot"');
  assert(appOpen > -1 && foot > -1, 'both markers exist');
  assert(foot > appClose, 'footer sits after #app closes, not inside it');
}

/* ---------- 4. the script hides the line during a journey ---------- */
function harness(opts) {
  const options = opts || {};
  const root = {
    classList: {
      _set: new Set(),
      toggle(name, on) { if (on) this._set.add(name); else this._set.delete(name); },
      contains(name) { return this._set.has(name); }
    }
  };
  let observerCb = null;
  const link = {
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k]; },
    onclick: null
  };
  const footer = {
    querySelector(sel) { return sel.indexOf('liara.ir') >= 0 ? link : null; }
  };
  const app = { id: 'app' };
  const bodyChildren = [footer];
  let attached = true;
  const document = {
    readyState: 'complete',
    documentElement: root,
    addEventListener() {},
    body: {
      appendChild(node) { bodyChildren.push(node); if (node.id === 'dh-support-foot') attached = true; }
    },
    createElement(tag) {
      return {
        tag, id: '', className: '', textContent: '', children: [],
        setAttribute() {},
        appendChild(child) { this.children.push(child); return child; }
      };
    },
    createTextNode(t) { return { text: t }; },
    getElementById(id) {
      if (id === 'dh-support-foot') return attached ? footer : null;
      if (id === 'app') return app;
      return null;
    }
  };
  const opened = [];
  const ctx = {
    __dhInJourney: !!options.journey,
    document,
    navigator: { userAgent: options.ua || 'Mozilla/5.0 (X11; Linux) Chrome/120' },
    matchMedia: () => ({ matches: false }),
    open(url) { opened.push(url); return {}; },
    location: { href: '' },
    MutationObserver: options.mutationObserver === false ? undefined : function (cb) { observerCb = cb; }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('site_footer_v1.js'), ctx);
  return {
    ctx, root, link, opened, bodyChildren,
    // a hostile rewrite: the footer is gone from the DOM
    dropFooter() { attached = false; },
    isAttached() { return attached; },
    fireRender(nextJourney) {
      ctx.__dhInJourney = nextJourney;
      if (observerCb) observerCb();
    }
  };
}

{
  const idle = harness({ journey: false });
  assert(!idle.root.classList.contains('dh-journey-running'), 'idle: line is visible');
}
{
  const running = harness({ journey: true });
  assert(running.root.classList.contains('dh-journey-running'),
    'journey: the line is hidden by html.dh-journey-running');
}
{
  const h = harness({ journey: false });
  h.fireRender(true);
  assert(h.root.classList.contains('dh-journey-running'), 'entering the journey hides the line');
  h.fireRender(false);
  assert(!h.root.classList.contains('dh-journey-running'), 'leaving the journey restores the line');
}

/* ---------- 4b. pinned just above the bottom bar, in the required colour ---------- */
{
  for (const page of ['index.html', 'privacy.html']) {
    const html = read(page);
    const rule = html.slice(html.indexOf('.dh-support-foot {') >= 0
      ? html.indexOf('.dh-support-foot {')
      : html.indexOf('.dh-support-foot{'));
    const block = rule.slice(0, rule.indexOf('}'));
    assert(/position:\s*fixed/.test(block), page + ': the line is pinned, not in flow');
    assert(/bottom:\s*calc\(64px \+ env\(safe-area-inset-bottom,0px\)\)/.test(block),
      page + ': it sits exactly above the 64px bottom bar');
    assert(/#c4b48a/.test(block), page + ': colour is #c4b48a');
    assert(/html\.dh-journey-running \.dh-support-foot\s*\{[^}]*display:none!important/.test(html),
      page + ': the journey rule is present on this page too');
  }
}

/* ---------- 5. the CSS rule that does the hiding is real ---------- */
{
  const html = read('index.html');
  assert(/html\.dh-journey-running \.dh-support-foot\s*\{\s*display:none!important/.test(html),
    'the hiding rule is present and specific');
}

/* ---------- 5b. the line is restored if another render removes it ---------- */
{
  const h = harness({ journey: false });
  assert(h.isAttached(), 'starts attached');
  h.dropFooter();
  assert.strictEqual(h.ctx.document.getElementById('dh-support-foot'), null,
    'precondition: a rewrite removed the footer');
  h.fireRender(false); // any repaint re-checks presence
  assert(h.isAttached(), 'the script puts the line back after a hostile rewrite');
  const reAdded = h.bodyChildren[h.bodyChildren.length - 1];
  assert.strictEqual(reAdded.className, 'dh-support-foot', 'restored node keeps the styling hook');
}

/* ---------- 6. the link is armed once and goes out through the app contract ---------- */
{
  const h = harness({ journey: false });
  assert(h.link.getAttribute('data-dh-armed') === '1', 'link is armed on boot');
  const event = {
    prevented: false,
    preventDefault() { this.prevented = true; },
    stopPropagation() {},
    stopImmediatePropagation() {}
  };
  h.link.onclick(event);
  assert(event.prevented, 'the handler claims the click');
  assert.deepStrictEqual(h.opened, [LINK], 'the click opens liara.ir exactly once');
}

/* ---------- 7. nothing scientific, financial or referral-related was touched ---------- */
{
  // Comments are stripped first: the header explains what is NOT touched, and
  // naming a subsystem in prose is not the same as depending on it.
  const code = read('site_footer_v1.js')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
  for (const forbidden of ['credit', 'quota', 'order', 'zarin', 'commission',
                           'referral', 'engine', 'weight', 'hybrid', 'consume',
                           'localStorage', 'fetch']) {
    assert(!new RegExp(forbidden, 'i').test(code),
      'site_footer_v1.js must not use ' + forbidden + ' in executable code');
  }
}

console.log('PASS supporter line: on public pages only, hidden during the journey, admin panels untouched');
