/* Profile UX v1 — DOM-only hierarchy layer.
 * Deliberately does not alter scoring, quota calculation, consumption, or result data.
 */
(function (global) {
  'use strict';

  var INSTALLED = false;
  var WRAPPED = false;

  function el(id) { return document.getElementById(id); }
  function text(value) { return String(value == null ? '' : value); }
  function escapeHtml(value) {
    return text(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isAdmin(user) {
    return !!(user && (user.is_admin === true || user.role === 'admin'));
  }

  function authUser() {
    try {
      if (global.DHAuth && typeof global.DHAuth.getUser === 'function') return global.DHAuth.getUser();
    } catch (_) {}
    return null;
  }

  function clearLegacyProfileControls(card) {
    removeSignupAlarm();
    var home = card.querySelector('#dh-p-home');
    if (home) home.remove();
    var exit = card.querySelector('#dh-p-exit');
    if (exit) exit.remove();
  }

  function stripGuestLegacyProfileControls() {
    if (authUser()) return;
    var home = el('dh-p-home');
    if (home) home.remove();
    var exit = el('dh-p-exit');
    if (exit) exit.remove();
  }

  function readPhone(card, user) {
    var phone = user && user.phone ? text(user.phone) : '';
    if (phone) return phone;
    var nodes = card.querySelectorAll('p');
    for (var i = 0; i < nodes.length; i += 1) {
      var value = text(nodes[i].textContent).trim();
      if (/^09\d{9}$/.test(value)) return value;
    }
    return '';
  }

  function makeBuyButton() {
    var buy = document.createElement('button');
    buy.type = 'button';
    buy.id = 'dh-p-buy';
    buy.className = 'btn dh-profile-buy';
    buy.setAttribute('data-testid', 'purchase-pack-3');
    buy.setAttribute('data-role', 'profile-action');
    buy.textContent = 'خرید بسته ۳ تست';
    buy.onclick = function () {
      try {
        if (global.DHCommercialUI && typeof global.DHCommercialUI.showPurchase === 'function') {
          global.DHCommercialUI.showPurchase();
        }
      } catch (_) {}
    };
    return buy;
  }

  function makeSupportCard() {
    var box = document.createElement('section');
    box.className = 'dh-support-card';
    box.setAttribute('aria-label', 'پشتیبانی و حریم خصوصی');
    box.innerHTML =
      '<div class="dh-support-line">' +
        '<span class="dh-support-copy">سؤال یا مشکلی داری؟ تیم اسب سیاه در ایتا پاسخ‌گوست.</span>' +
        '<a class="dh-support-link" href="https://eitaa.com/" target="_blank" rel="noopener noreferrer">پشتیبانی در ایتا</a>' +
      '</div>' +
      '<div class="dh-support-foot">' +
        '<a class="dh-enamad-chip" href="https://enamad.ir/" target="_blank" rel="noopener noreferrer" aria-label="اینماد">اینماد</a>' +
        '<span class="dh-support-dot">·</span>' +
        '<a class="dh-privacy-link" href="#dh-privacy-note">حریم خصوصی</a>' +
      '</div>' +
      '<div id="dh-privacy-note" class="dh-privacy-note">نام و شماره موبایل برای مدیریت حساب استفاده می‌شود؛ خلاصه نتیجه سفر برای قابلیت‌های حساب نگهداری می‌شود. برای اطلاعات بیشتر یا پرسش درباره حریم خصوصی، از پشتیبانی ایتا استفاده کنید.</div>';
    return box;
  }

  // SIGNUP ALARM — admin profile only.
  // One line: how many registrations arrived since the admin's last «دیدم».
  // The bookmark is a server-side watermark; nothing is kept in localStorage.
  // Read once per profile render, never on a timer.
  var SIGNUP_ALARM_ID = 'dh-signup-alarm';

  function adminToken() {
    try {
      var session = global.DHAuth && typeof global.DHAuth.getSession === 'function'
        ? global.DHAuth.getSession()
        : null;
      return session && session.token ? String(session.token) : '';
    } catch (_) { return ''; }
  }

  function apiBase() {
    return text(global.API_BASE || 'https://api.asbe-siah.ir').replace(/\/$/, '');
  }

  function removeSignupAlarm() {
    var node = el(SIGNUP_ALARM_ID);
    if (node) node.remove();
  }

  function renderSignupAlarm(box, data) {
    if (!box) return;
    var count = data && Number(data.count) > 0 ? Number(data.count) : 0;
    if (!count) { box.remove(); return; }

    var names = (data.names || []).map(function (item) {
      return item && item.name ? text(item.name) : '';
    }).filter(Boolean);
    var nameText = names.join('، ');
    if (data.names_truncated) nameText += ' و بیشتر';

    box.classList.remove('hide');
    box.innerHTML =
      '<span class="dh-signup-alarm-text">' +
        escapeHtml(faDigits(count)) + ' نفر ثبت‌نام کرده' +
        (nameText ? ': ' + escapeHtml(nameText) : '') +
      '</span>' +
      '<button type="button" class="dh-signup-alarm-ack">دیدم</button>';

    var ack = box.querySelector('.dh-signup-alarm-ack');
    if (ack) {
      ack.onclick = function () {
        ack.disabled = true;
        acknowledgeSignupAlarm(box, data && data.newest_user_id);
      };
    }
  }

  function faDigits(value) {
    // Local on purpose: this build has no global dhFaNum, and the alarm must
    // still read as Persian digits rather than falling back to Latin.
    return String(value == null ? '' : value).replace(/\d/g, function (d) {
      return '۰۱۲۳۴۵۶۷۸۹'[Number(d)];
    });
  }

  function acknowledgeSignupAlarm(box, newestUserId) {
    var token = adminToken();
    if (!token) return;
    fetch(apiBase() + '/api/v1/admin/signups/alarm/ack', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      // Acknowledge exactly what was shown, so a signup that lands while the
      // profile is open is still counted next time.
      body: JSON.stringify({ up_to_user_id: newestUserId == null ? null : newestUserId })
    }).then(function (response) {
      if (!response.ok) throw new Error('status');
      return response.json();
    }).then(function (data) {
      renderSignupAlarm(box, data);
    }).catch(function () {
      var button = box.querySelector('.dh-signup-alarm-ack');
      if (button) button.disabled = false;
    });
  }

  function ensureSignupAlarmBox(shell) {
    // Sits above the header, so the count is read before scrolling —
    // «before opening» the profile details, not buried under them.
    var box = el(SIGNUP_ALARM_ID);
    if (box) return box;
    box = document.createElement('div');
    box.id = SIGNUP_ALARM_ID;
    box.className = 'dh-signup-alarm hide';
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    if (shell && shell.firstChild) shell.insertBefore(box, shell.firstChild);
    else if (shell) shell.appendChild(box);
    return box;
  }

  function loadSignupAlarm(shell) {
    if (!shell) return;
    var token = adminToken();
    if (!token) return;

    var box = ensureSignupAlarmBox(shell);

    fetch(apiBase() + '/api/v1/admin/signups/alarm', {
      headers: { Authorization: 'Bearer ' + token }
    }).then(function (response) {
      if (!response.ok) throw new Error('status');
      return response.json();
    }).then(function (data) {
      renderSignupAlarm(box, data);
      if (box.parentNode && box.classList.contains('hide') && Number(data && data.count) > 0) {
        box.classList.remove('hide');
      }
    }).catch(function () {
      box.remove();
    });
  }
  // END SIGNUP ALARM

  function makeAdminPanel() {
    var panel = document.createElement('section');
    panel.className = 'dh-admin-panel';
    panel.setAttribute('aria-label', 'خلاصه پنل مدیریت');
    panel.innerHTML =
      '<h3 class="dh-admin-title">پنل مدیریت</h3>' +
      '<div class="dh-admin-grid">' +
        '<div class="dh-admin-metric"><div class="n" data-admin-metric="users">—</div><div class="l">کاربران</div></div>' +
        '<div class="dh-admin-metric"><div class="n" data-admin-metric="feedback">—</div><div class="l">بازخورد</div></div>' +
        '<div class="dh-admin-metric"><div class="n" data-admin-metric="payments">—</div><div class="l">پرداخت‌ها</div></div>' +
      '</div>' +
      '<p class="dh-admin-status" data-admin-status>در حال دریافت آمار…</p>';
    return panel;
  }

  async function loadAdminStats(panel) {
    var status = panel.querySelector('[data-admin-status]');
    try {
      var session = global.DHAuth && typeof global.DHAuth.getSession === 'function'
        ? global.DHAuth.getSession()
        : null;
      var token = session && session.token ? String(session.token) : '';
      if (!token) throw new Error('auth');
      var base = text(global.API_BASE || 'https://api.asbe-siah.ir').replace(/\/$/, '');
      var response = await fetch(base + '/api/v1/admin/dashboard', {
        headers: { Authorization: 'Bearer ' + token }
      });
      var data = null;
      try { data = await response.json(); } catch (_) {}
      if (!response.ok) throw new Error('status');

      var users = panel.querySelector('[data-admin-metric="users"]');
      var feedback = panel.querySelector('[data-admin-metric="feedback"]');
      var payments = panel.querySelector('[data-admin-metric="payments"]');
      if (users) users.textContent = text(data && data.users_total != null ? data.users_total : '—');
      if (feedback) feedback.textContent = text(data && data.feedback_total != null ? data.feedback_total : '—');
      if (payments) payments.textContent = text(data && data.payments_total != null ? data.payments_total : '—');
      if (status) status.textContent = 'آمار سرور';
    } catch (_) {
      if (status) status.textContent = 'آمار موقتاً در دسترس نیست.';
    }
  }

  function scrollProfileToTop() {
    try {
      var scroller = document.scrollingElement || document.documentElement;
      if (typeof global.shellScrollTop !== 'number') global.shellScrollTop = Number(scroller.scrollTop || 0);
      requestAnimationFrame(function () {
        scroller.scrollTop = 0;
        document.documentElement.scrollTop = 0;
        if (document.body) document.body.scrollTop = 0;
      });
    } catch (_) {}
  }

  function reflowProfile() {
    var root = el('app');
    var user = authUser();
    if (!root || !user) return;

    var wrap = root.querySelector('.dh-home-wrap');
    var card = wrap && wrap.querySelector('.card');
    if (!wrap || !card || wrap.querySelector('.dh-profile-v2')) return;

    var avatar = card.querySelector('.dh-profile-avatar');
    var name = card.querySelector('.dh-prof-display-name');
    var date = card.querySelector('.dh-prof-date');
    var stats = card.querySelector('.dh-stat-grid');
    var last = card.querySelector('.dh-last-card');
    var journey = card.querySelector('#dh-p-journey');
    var share = card.querySelector('#dh-p-share');
    var legacyPrem = card.querySelector('#dh-p-prem');
    var logout = card.querySelector('#dh-p-out');

    if (!avatar || !name || !stats || !journey || !logout) return;

    clearLegacyProfileControls(card);

    var phone = readPhone(card, user);
    var hasResult = !!(last && !last.classList.contains('dh-last-empty'));

    var shell = document.createElement('div');
    shell.className = 'dh-profile-v2';

    var head = document.createElement('section');
    head.className = 'dh-profile-header';
    head.innerHTML =
      '<div class="dh-profile-avatar-v2">' + escapeHtml((user.name || '؟').trim().charAt(0) || '؟') + '</div>' +
      '<h2 class="dh-profile-name-v2">' + escapeHtml(user.name || 'مسافر') + '</h2>' +
      '<p class="dh-profile-meta-v2">' +
        (phone ? '<span dir="ltr">' + escapeHtml(phone) + '</span>' : '') +
        ((phone && date) ? ' · ' : '') +
        (date ? escapeHtml(date.textContent.trim()) : '') +
      '</p>';

    var statsBox = document.createElement('section');
    statsBox.className = 'dh-profile-stats';
    statsBox.appendChild(stats);

    var lastBox = null;
    if (hasResult) {
      lastBox = document.createElement('section');
      lastBox.className = 'dh-profile-last';
      lastBox.appendChild(last);
    } else if (last) {
      last.remove();
    }

    var actions = document.createElement('section');
    actions.className = 'dh-profile-actions';
    actions.setAttribute('aria-label', 'اقدامات پروفایل');
    journey.setAttribute('data-role', 'profile-action');
    journey.classList.add('dh-profile-journey');
    actions.appendChild(journey);

    actions.appendChild(makeBuyButton());

    if (hasResult && share) {
      share.classList.remove('btn-primary');
      share.classList.add('dh-profile-share');
      share.setAttribute('data-role', 'profile-action');
      actions.appendChild(share);
    } else if (share) {
      share.remove();
    }

    if (legacyPrem) {
      legacyPrem.remove();
    }

    var support = makeSupportCard();

    var account = document.createElement('section');
    account.className = 'dh-profile-account';
    account.appendChild(logout);

    var admin = null;
    if (isAdmin(user)) admin = makeAdminPanel();

    wrap.innerHTML = '';
    // The alarm is the first thing in the profile, before the header.
    if (admin) ensureSignupAlarmBox(shell);
    shell.appendChild(head);
    shell.appendChild(statsBox);
    if (lastBox) shell.appendChild(lastBox);
    shell.appendChild(actions);
    shell.appendChild(support);
    shell.appendChild(account);
    if (admin) shell.appendChild(admin);
    wrap.appendChild(shell);

    scrollProfileToTop();
    if (admin) {
      loadSignupAlarm(shell);
      loadAdminStats(admin);
    }
  }

  function install() {
    if (INSTALLED) return;
    INSTALLED = true;
    if (!global.DHShell || typeof global.DHShell.renderProfile !== 'function') return;
    if (WRAPPED) return;

    var original = global.DHShell.renderProfile;
    global.DHShell.renderProfile = function () {
      var result = original.apply(this, arguments);
      try {
        if (authUser()) reflowProfile();
        else stripGuestLegacyProfileControls();
      } catch (_) {}
      return result;
    };
    WRAPPED = true;
  }

  function boot() {
    install();
    if (global.__dhProfileUxObserverInstalled || !document.body || typeof MutationObserver === 'undefined') return;
    global.__dhProfileUxObserverInstalled = true;
    var observer = new MutationObserver(function () {
      if (global.DHShell && typeof global.DHShell.renderProfile === 'function') install();
      if (authUser()) {
        try { reflowProfile(); } catch (_) {}
      } else {
        stripGuestLegacyProfileControls();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})(window);
