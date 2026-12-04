/* Profile UX — user profile hierarchy + one admin panel.
 * The legacy support card is preserved as-is; only its channel navigation is repaired.
 * No scoring, quota calculation, or purchase semantics are changed.
 */
(function (global) {
  'use strict';

  var INSTALLED = false;
  var OBSERVER_INSTALLED = false;
  var EITAA_URL = 'https://eitaa.com/asbe_siah';

  function text(value) { return String(value == null ? '' : value); }

  function escapeHtml(value) {
    return text(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function authUser() {
    try {
      if (global.DHAuth && typeof global.DHAuth.isLoggedIn === 'function' && global.DHAuth.isLoggedIn() && typeof global.DHAuth.getUser === 'function') return global.DHAuth.getUser();
    } catch (_) {}
    return null;
  }

  function isAdmin(user) {
    // The API accepts both roles (ADMIN_ROLES = {"admin", "support"}), so a
    // support account must not be locked out of the panel the server grants it.
    return !!(user && (user.is_admin === true || user.role === 'admin' || user.role === 'support'));
  }

  function removeLegacyProfileControls(card) {
    if (!card) return;
    removeSignupAlarm();
    ['dh-p-home', 'dh-p-prem', 'dh-p-exit'].forEach(function (id) {
      var node = card.querySelector('#' + id);
      if (node) node.remove();
    });
  }

  function findLegacySupportCard(card) {
    if (!card) return null;
    var children = card.children || [];
    for (var i = 0; i < children.length; i += 1) {
      var child = children[i];
      if (child && child.classList && child.classList.contains('card')) return child;
    }
    return null;
  }

  function findProfileCard(wrap) {
    if (!wrap) return null;
    var card = wrap.querySelector('.card');
    if (!card) return null;
    return card.querySelector('#dh-p-journey') ? card : null;
  }

  function readPhone(card, user) {
    var phone = user && user.phone ? text(user.phone).trim() : '';
    if (phone) return phone;
    var nodes = card ? card.querySelectorAll('p') : [];
    for (var i = 0; i < nodes.length; i += 1) {
      var value = text(nodes[i].textContent).trim();
      if (/^09\d{9}$/.test(value)) return value;
    }
    return '';
  }

  function repairEitaaChannelLink(supportCard) {
    if (!supportCard) return;
    var links = supportCard.querySelectorAll('a[href*="eitaa.com"]');
    for (var i = 0; i < links.length; i += 1) {
      var link = links[i];
      if (text(link.textContent).indexOf('عضویت در کانال ایتا') < 0 &&
          text(link.getAttribute('href')).indexOf('/asbe_siah') < 0) continue;
      link.setAttribute('href', EITAA_URL);
      link.setAttribute('target', '_self');
      link.setAttribute('rel', 'noopener noreferrer');
      link.onclick = function (event) {
        try {
          if (event) event.preventDefault();
          global.location.assign(EITAA_URL);
        } catch (_) {
          try { global.location.href = EITAA_URL; } catch (_) {}
        }
        return false;
      };
      break;
    }
  }

  // SIGNUP ALARM — admin profile only.
  // One line at the very top of the profile: how many people registered since
  // the admin last pressed «دیدم», with their names.
  // The bookmark is a server-side watermark (admin_signup_seen), so it holds
  // across devices and survives clearing the browser cache. Nothing about it
  // is kept in localStorage. Read once per profile render, never on a timer.
  var SIGNUP_ALARM_ID = 'dh-signup-alarm';

  function signupAlarmToken() {
    try {
      var session = global.DHAuth && typeof global.DHAuth.getSession === 'function'
        ? global.DHAuth.getSession()
        : null;
      return session && session.token ? String(session.token) : '';
    } catch (_) { return ''; }
  }

  function signupAlarmBase() {
    return text(global.API_BASE || 'https://api.asbe-siah.ir').replace(/\/$/, '');
  }

  function faDigits(value) {
    // This build has no global dhFaNum, so convert locally rather than
    // falling back to Latin digits in a Persian UI.
    return String(value == null ? '' : value).replace(/\d/g, function (d) {
      return '۰۱۲۳۴۵۶۷۸۹'[Number(d)];
    });
  }

  function removeSignupAlarm() {
    var node = document.getElementById(SIGNUP_ALARM_ID);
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

  function acknowledgeSignupAlarm(box, newestUserId) {
    var token = signupAlarmToken();
    if (!token) return;
    fetch(signupAlarmBase() + '/api/v1/admin/signups/alarm/ack', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      // Acknowledge exactly what was shown, so a registration that arrives
      // while the profile is open is still counted next time.
      body: JSON.stringify({ up_to_user_id: newestUserId == null ? null : newestUserId })
    }).then(function (response) {
      if (!response.ok) throw new Error('status');
      return response.json();
    }).then(function (data) {
      renderSignupAlarm(box, data);
      // The tab badge carries the same number; clear it only now, on «دیدم»,
      // so the count on the tab cannot outlive the acknowledgement.
      try { if (global.DHSignupBadge) global.DHSignupBadge.clear(); } catch (_) {}
    }).catch(function () {
      var button = box.querySelector('.dh-signup-alarm-ack');
      if (button) button.disabled = false;
    });
  }

  function ensureSignupAlarmBox(shell) {
    // First child of the profile root: above avatar, name and stats, so the
    // count is read before any scrolling.
    var box = document.getElementById(SIGNUP_ALARM_ID);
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
    var token = signupAlarmToken();
    if (!token) return;
    var box = ensureSignupAlarmBox(shell);
    fetch(signupAlarmBase() + '/api/v1/admin/signups/alarm', {
      headers: { Authorization: 'Bearer ' + token }
    }).then(function (response) {
      if (!response.ok) throw new Error('status');
      return response.json();
    }).then(function (data) {
      renderSignupAlarm(box, data);
    }).catch(function () {
      box.remove();
    });
  }
  // END SIGNUP ALARM

  function makeAdminPanel() {
    var panel = document.createElement('section');
    panel.id = 'dh-admin-panel';
    panel.className = 'dh-admin-panel';
    panel.setAttribute('aria-label', 'پنل مدیریت');
    panel.innerHTML =
      '<h3 class="dh-admin-title">پنل مدیریت</h3>' +
      '<a class="dh-admin-link" href="admin_referrals.html">مدیریت کدهای معرف و پورسانت</a>' +
      '<div class="dh-admin-users" data-admin-users>' +
        '<p class="dh-admin-status" data-admin-status>در حال دریافت کاربران…</p>' +
      '</div>';
    return panel;
  }

  function adminUserId(user) {
    if (!user) return '';
    var id = user.user_id || user.id || user.userId || '';
    return text(id).trim();
  }

  function setAdminGrantUserId(userId, focus) {
    var id = text(userId).trim();
    if (!id) return false;

    /* Keep the latest selection so the grant UI can consume it even if it mounts a moment later. */
    global.__dhAdminGrantSelectedUserId = id;

    try {
      var input = document.getElementById('dh-admin-grant-user-id');
      if (!input) return false;
      input.value = id;
      try { input.dispatchEvent(new Event('input', { bubbles: true })); } catch (_) {}
      try { input.dispatchEvent(new Event('change', { bubbles: true })); } catch (_) {}
      if (focus !== false) {
        try {
          input.scrollIntoView({ behavior: 'smooth', block: 'center' });
          input.focus();
        } catch (_) {}
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function retryAdminGrantSelection(userId) {
    if (setAdminGrantUserId(userId, true)) return;
    var attempts = 0;
    var timer = setInterval(function () {
      attempts += 1;
      if (setAdminGrantUserId(userId, true) || attempts >= 12) {
        clearInterval(timer);
      }
    }, 250);
  }

  function copyAdminUserId(userId, button) {
    var id = text(userId).trim();
    if (!id) return;

    function done() {
      if (!button) return;
      var old = button.textContent;
      button.textContent = 'کپی شد';
      setTimeout(function () { button.textContent = old || 'کپی'; }, 1200);
    }

    try {
      if (global.navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(id).then(done).catch(function () {
          fallbackCopy();
        });
        return;
      }
    } catch (_) {}

    fallbackCopy();

    function fallbackCopy() {
      try {
        var ta = document.createElement('textarea');
        ta.value = id;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        ta.remove();
        done();
      } catch (_) {
        /* Clipboard is a convenience only; the visible ID remains selectable. */
      }
    }
  }

  function renderAdminUsers(panel, users) {
    var target = panel.querySelector('[data-admin-users]');
    if (!target) return;
    target.innerHTML = '';

    if (!Array.isArray(users) || users.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'dh-admin-status';
      empty.textContent = 'کاربری برای نمایش وجود ندارد.';
      target.appendChild(empty);
      return;
    }

    var tableWrap = document.createElement('div');
    tableWrap.className = 'dh-admin-users-table-wrap';
    tableWrap.setAttribute('role', 'region');
    tableWrap.setAttribute('aria-label', 'فهرست کاربران');
    tableWrap.tabIndex = 0;

    var table = document.createElement('table');
    table.className = 'dh-admin-users-table';
    table.dir = 'rtl';

    var thead = document.createElement('thead');
    var headerRow = document.createElement('tr');
    ['شناسه', 'نام', 'شماره تماس', 'وضعیت', 'عملیات'].forEach(function (label) {
      var th = document.createElement('th');
      th.scope = 'col';
      th.textContent = label;
      headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    users.forEach(function (user) {
      var row = document.createElement('tr');
      var userId = adminUserId(user);

      var idCell = document.createElement('td');
      idCell.dir = 'ltr';
      idCell.style.fontVariantNumeric = 'tabular-nums';

      if (userId) {
        var idWrap = document.createElement('div');
        idWrap.style.cssText = 'display:flex;align-items:center;gap:6px;direction:ltr;justify-content:flex-start;';

        var code = document.createElement('code');
        code.textContent = userId;
        code.style.cssText = 'user-select:text;font-size:.82rem;color:#e8d79d;';

        var copy = document.createElement('button');
        copy.type = 'button';
        copy.textContent = 'کپی';
        copy.setAttribute('aria-label', 'کپی شناسه ' + userId);
        copy.style.cssText = 'padding:5px 8px;border-radius:8px;border:1px solid rgba(212,175,55,.28);background:transparent;color:#d9c27d;font:inherit;cursor:pointer;';
        copy.addEventListener('click', function () { copyAdminUserId(userId, copy); });

        idWrap.appendChild(code);
        idWrap.appendChild(copy);
        idCell.appendChild(idWrap);
      } else {
        idCell.textContent = '—';
      }
      row.appendChild(idCell);

      var name = document.createElement('td');
      name.textContent = text(user && user.name ? user.name : '—');
      row.appendChild(name);

      var phone = document.createElement('td');
      phone.dir = 'ltr';
      phone.textContent = text(user && user.phone ? user.phone : '—');
      row.appendChild(phone);

      var status = document.createElement('td');
      var statusMap = { active: 'فعال', suspended: 'تعلیق‌شده', disabled: 'غیرفعال' };
      status.textContent = statusMap[user && user.status] || text(user && user.status ? user.status : '—');
      row.appendChild(status);

      var actions = document.createElement('td');
      if (userId) {
        var grant = document.createElement('button');
        grant.type = 'button';
        grant.textContent = 'اعطا';
        grant.setAttribute('aria-label', 'اعطای اعتبار به کاربر ' + userId);
        grant.style.cssText = 'padding:6px 10px;border-radius:8px;border:1px solid rgba(126,200,163,.35);background:transparent;color:#9fe3a2;font:inherit;font-weight:700;cursor:pointer;';
        grant.addEventListener('click', function () {
          retryAdminGrantSelection(userId);
        });
        actions.appendChild(grant);
      } else {
        actions.textContent = '—';
      }
      row.appendChild(actions);

      tbody.appendChild(row);
    });

    table.appendChild(tbody);
    tableWrap.appendChild(table);
    target.appendChild(tableWrap);

    var meta = document.createElement('p');
    meta.className = 'dh-admin-status';
    meta.textContent = users.length + ' کاربر اخیر';
    target.appendChild(meta);

    /* A prior row selection is preserved across async admin-feedback mount/re-render. */
    if (global.__dhAdminGrantSelectedUserId) {
      retryAdminGrantSelection(global.__dhAdminGrantSelectedUserId);
    }
  }

  async function loadAdminUsers(panel) {
    var status = panel.querySelector('[data-admin-status]');
    try {
      var session = global.DHAuth && typeof global.DHAuth.getSession === 'function'
        ? global.DHAuth.getSession()
        : null;
      var token = session && session.token ? String(session.token) : '';
      if (!token) throw new Error('auth');

      var base = text(global.API_BASE || 'https://api.asbe-siah.ir').replace(/\/$/, '');
      var response = await fetch(base + '/api/v1/admin/users?limit=100', {
        headers: { Authorization: 'Bearer ' + token }
      });
      var data = null;
      try { data = await response.json(); } catch (_) {}
      if (!response.ok) throw new Error('status');

      renderAdminUsers(panel, data);
      if (status) status.remove();
    } catch (_) {
      if (status) status.textContent = 'فهرست کاربران موقتاً در دسترس نیست.';
    }
  }

  function reflowProfile(wrap, card) {
    var user = authUser();
    if (!user || !wrap || !card || wrap.querySelector('.dh-profile-v2')) return;

    var avatar = card.querySelector('.dh-profile-avatar');
    var name = card.querySelector('.dh-prof-display-name');
    var date = card.querySelector('.dh-prof-date');
    var stats = card.querySelector('.dh-stat-grid');
    var last = card.querySelector('.dh-last-card');
    var journey = card.querySelector('#dh-p-journey');
    var share = card.querySelector('#dh-p-share');
    var buy = card.querySelector('#dh-p-buy');
    var invite = card.querySelector('#dh-p-invite');
    var logout = card.querySelector('#dh-p-out');
    var support = findLegacySupportCard(card);

    if (!avatar || !name || !stats || !journey || !buy || !logout) return;

    removeLegacyProfileControls(card);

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
    journey.classList.add('dh-profile-journey');
    actions.appendChild(journey);

    buy.classList.remove('btn-primary');
    buy.classList.add('dh-profile-buy');
    actions.appendChild(buy);

    // The shareable-code button rides along with the buy button; reflowing the
    // profile rebuilds the card, so it has to be re-appended here or it would
    // silently disappear for every signed-in user.
    if (invite) {
      invite.classList.remove('btn-primary');
      invite.classList.add('dh-profile-invite');
      actions.appendChild(invite);
    }

    if (hasResult && share) {
      share.classList.remove('btn-primary');
      share.classList.add('dh-profile-share');
      actions.appendChild(share);
    } else if (share) {
      share.remove();
    }

    var account = document.createElement('section');
    account.className = 'dh-profile-account';
    account.appendChild(logout);

    var admin = isAdmin(user) ? makeAdminPanel() : null;

    wrap.innerHTML = '';
    // The alarm is the first thing in the profile, before the header.
    if (admin) ensureSignupAlarmBox(shell);
    shell.appendChild(head);
    shell.appendChild(statsBox);
    if (lastBox) shell.appendChild(lastBox);
    shell.appendChild(actions);
    shell.appendChild(account);
    if (support) {
      shell.appendChild(support);
      repairEitaaChannelLink(support);
    }
    if (admin) shell.appendChild(admin);
    wrap.appendChild(shell);

    if (admin) {
      loadSignupAlarm(shell);
      loadAdminUsers(admin);
    }
  }

  function ensureAdminPanel() {
    var user = authUser();
    var app = document.getElementById('app');
    var wrap = app && app.querySelector('.dh-home-wrap');
    if (!wrap) return;

    var profile = wrap.querySelector('.dh-profile-v2');
    if (!profile) {
      var card = findProfileCard(wrap);
      if (card && user) {
        try { reflowProfile(wrap, card); } catch (_) {}
        profile = wrap.querySelector('.dh-profile-v2');
      }
    }

    var existing = document.getElementById('dh-admin-panel');
    if (!user || !isAdmin(user) || !profile) {
      if (existing) existing.remove();
      return;
    }

    if (existing && existing.parentNode === profile) return;
    if (existing) existing.remove();

    var panel = makeAdminPanel();
    profile.appendChild(panel);
    loadAdminUsers(panel);
  }

  function cleanupLegacyControlsEverywhere() {
    var app = document.getElementById('app');
    if (!app) return;
    var home = app.querySelector('#dh-p-home');
    if (home && !findProfileCard(app.querySelector('.dh-home-wrap'))) home.remove();
    var prem = app.querySelector('#dh-p-prem');
    if (prem) prem.remove();
    var exit = app.querySelector('#dh-p-exit');
    if (exit) exit.remove();
  }

  function install() {
    if (INSTALLED) return;
    INSTALLED = true;
    if (!global.DHShell || typeof global.DHShell.renderProfile !== 'function') return;

    var original = global.DHShell.renderProfile;
    global.DHShell.renderProfile = function () {
      var result = original.apply(this, arguments);
      try { ensureAdminPanel(); } catch (_) {}
      return result;
    };
  }

  function boot() {
    cleanupLegacyControlsEverywhere();
    install();
    if (OBSERVER_INSTALLED || !document.body || typeof MutationObserver === 'undefined') return;
    OBSERVER_INSTALLED = true;
    var observer = new MutationObserver(function () {
      try {
        cleanupLegacyControlsEverywhere();
        ensureAdminPanel();
      } catch (_) {}
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})(window);
