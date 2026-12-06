/**
 * آزمایشگاه جرقه — نمونهٔ تصادفی خرده‌انگیزه‌ها از فایل‌های استاتیک همین سایت
 * روی سفر اصلی هیچ نمی‌نویسد: نه likedCodes، نه سهمیه.
 * ورودی UI: window.DHSparkGame.open()؛ مستقل از session، سهمیه و پرداخت سفر.
 */
(function () {
  'use strict';

  var LAB_KEY = 'dh_spark_lab_v1';
  var TARGET_CARDS = 6;
  var WAVE_SIZE = 3;   // "every 3 sparks" — progress that only grows
  var motivesCache = null;
  var overlay = null;
  var loadGeneration = 0;

  function $(id) { return document.getElementById(id); }

  function loadLab() {
    try { return JSON.parse(localStorage.getItem(LAB_KEY) || '{}'); } catch (e) { return {}; }
  }
  function saveLab(o) {
    try { localStorage.setItem(LAB_KEY, JSON.stringify(o)); } catch (e) {}
  }

  function ensureStyles() {
    if ($('dh-spark-lab-css')) return;
    var s = document.createElement('style');
    s.id = 'dh-spark-lab-css';
    s.textContent = [
      '#dh-spark-lab{position:fixed;inset:0;z-index:9999;background:rgba(12,14,20,.95);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);overflow:auto;padding:16px 14px calc(100px + env(safe-area-inset-bottom, 0px));font-family:Vazirmatn,sans-serif;color:#f5efe2;direction:rtl}',
      '#dh-spark-lab .lab-wrap{max-width:440px;margin:0 auto}',
      '#dh-spark-lab .lab-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}',
      '#dh-spark-lab .lab-title{font-size:1.08rem;font-weight:800;color:#f5efe2}',
      '#dh-spark-lab .lab-close{min-height:38px;background:#171a25;border:1px solid rgba(255,255,255,.14);color:#c8c3b7;border-radius:999px;padding:6px 15px;font-family:inherit;cursor:pointer}',
      '#dh-spark-lab .lab-note{font-size:.85rem;line-height:1.78;color:#b8b3a6;margin:0 0 14px;text-align:center}',
      // No countdown: progress accumulates and is never taken away.
      '#dh-spark-lab .lab-meter{text-align:center;font-size:.86rem;font-weight:700;color:#f0c040;margin:2px 0 10px;letter-spacing:.02em}',
      '#dh-spark-lab .lab-wrap-full{display:flex;flex-direction:column;min-height:calc(100vh - 130px);min-height:calc(100dvh - 130px)}',
      '#dh-spark-lab .lab-card-full{flex:1;display:flex;flex-direction:column;justify-content:center;min-height:46vh;padding:28px 20px}',
      '#dh-spark-lab .lab-question{font-size:.85rem!important;color:#b8b3a6!important;margin-bottom:16px!important}',
      '#dh-spark-lab .lab-spark{font-size:1.16rem!important;line-height:2!important;color:#f5efe2!important;font-weight:600}',
      // Two choices, equal weight. Neither is painted as the correct answer.
      '#dh-spark-lab .lab-actions-equal{gap:12px}',
      '#dh-spark-lab .btn-choice{flex:1;min-height:54px;padding:14px 12px;border-radius:16px;font-family:inherit;font-size:.95rem;font-weight:700;cursor:pointer;background:#1b1f2b;color:#e8e3d6;border:1px solid rgba(240,192,64,.32)!important;box-shadow:none}',
      '#dh-spark-lab .btn-choice:active{background:#232838}',
      '#dh-spark-lab .lab-card{background:#171a25;border:1px solid rgba(255,255,255,.1);border-radius:18px;padding:22px 18px;margin-bottom:14px;box-shadow:0 8px 24px rgba(0,0,0,.3)}',
      '#dh-spark-lab .lab-card p{margin:0;color:#f5efe2;font-size:1.02rem;line-height:1.9;text-align:center}',
      '#dh-spark-lab .lab-meta{text-align:center;font-size:.77rem;color:#9d988c;margin-top:12px}',
      '#dh-spark-lab .lab-actions{display:flex;gap:10px}',
      '#dh-spark-lab .lab-actions button{flex:1;min-height:48px;padding:12px;border-radius:14px;font-family:inherit;font-size:.95rem;font-weight:700;cursor:pointer;border:none}',
      '#dh-spark-lab .lab-progress{height:5px;background:#232736;border-radius:99px;margin-bottom:12px;overflow:hidden}',
      '#dh-spark-lab .lab-progress i{display:block;height:100%;background:linear-gradient(90deg,#d4af37,#f0c040);width:0%;transition:width .25s}',
      '#dh-spark-lab .lab-result{background:#151824;border:1px solid rgba(255,255,255,.09);border-radius:16px;padding:15px;margin:10px 0;text-align:right}',
      '#dh-spark-lab .lab-result h3{margin:0 0 8px;color:#f5d472;font-size:.98rem}',
      '#dh-spark-lab .lab-result ul{margin:0;padding-right:18px;color:#d6d1c4;line-height:1.85;font-size:.88rem}',
      '#dh-spark-lab .lab-empty{text-align:center;color:#b8b3a6;line-height:1.8;padding:20px}',
      '#dh-spark-lab .lab-cta{display:block;width:100%;min-height:48px;margin-top:12px;padding:12px;border-radius:14px;border:none;background:linear-gradient(135deg,#d4af37,#f0c040);color:#15130b;font-family:inherit;font-weight:700;font-size:.95rem;cursor:pointer}',
      '#dh-spark-lab .lab-ghost{display:block;width:100%;min-height:46px;margin-top:8px;padding:10px;border-radius:14px;border:1px solid rgba(255,255,255,.12);background:#171a25;color:#c8c3b7;font-family:inherit;cursor:pointer}',
      '#dh-spark-lab .lab-owned{color:#f5d472;text-align:center;font-size:.86rem;line-height:1.9;margin:0 0 10px}',
      '#dh-spark-lab .lab-chain{border-top:1px solid rgba(255,255,255,.08);padding:10px 0}',
      '#dh-spark-lab .lab-chain:first-of-type{border-top:0;padding-top:0}',
      '#dh-spark-lab .lab-chain-step{position:relative;padding-right:16px;margin:5px 0;line-height:1.8}',
      '#dh-spark-lab .lab-chain-label{display:inline-block;min-width:62px;font-size:.72rem;color:#8f8878}',
      '#dh-spark-lab .lab-chain-value{font-size:.87rem;color:#e8e3d6}',
      '#dh-spark-lab .lab-chain-spark .lab-chain-value{color:#f5d472;font-weight:600}',
      '#dh-spark-lab .lab-map-caption{font-size:.78rem;color:#9d988c;text-align:center;margin:0 0 8px}',
      '#dh-spark-lab .lab-map{display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:8px;margin:0 0 14px}',
      '#dh-spark-lab .lab-map-tile{background:#1a1d29;border:1px solid rgba(255,255,255,.06);border-radius:12px;padding:9px 8px;text-align:center;opacity:.45}',
      '#dh-spark-lab .lab-map-tile.is-on{background:linear-gradient(160deg,rgba(240,192,64,.14),rgba(240,192,64,.04));border-color:rgba(240,192,64,.55);opacity:1}',
      '#dh-spark-lab .lab-map-name{display:block;font-size:.8rem;font-weight:700;color:#c9c3b5}',
      '#dh-spark-lab .lab-map-tile.is-on .lab-map-name{color:#f5d472}',
      '#dh-spark-lab .lab-map-subs{display:block;margin-top:5px}',
      '#dh-spark-lab .lab-map-chip{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.66rem;line-height:1.9;color:#b9b3a6}',
      '#dh-spark-lab .lab-path-spark{font-size:.82rem;line-height:1.85;color:#b9b3a6;margin:4px 0}'
    ].join('');
    document.head.appendChild(s);
  }

  /** فیلتر صریح خرده‌انگیزه‌های متعلق به مسیرهای فعال و motive_driven (بدون تغییر وزن موتور) */
  function filterMotiveDrivenSparks(all, pathIndex) {
    var list = Array.isArray(all) ? all : [];
    var idx = pathIndex || buildPathIndex();
    return list.filter(function (item) {
      if (!item || !item.code || !item.description_fa) return false;
      return completeHits(item.code, idx).length > 0;
    });
  }

  function fetchMotives() {
    if (motivesCache) return Promise.resolve(motivesCache);
    // Same-origin Pages asset only: no credentials, redirects or API fallback.
    var timer;
    var deadline = new Promise(function (_, reject) {
      timer = setTimeout(function () { reject(new Error('Static spark timeout')); }, 10000);
    });
    var request = fetch('data/micro_motives.json', {
      mode: 'same-origin', credentials: 'omit', redirect: 'error'
    })
      .then(function (r) {
        if (!r.ok) throw new Error('Static spark data unavailable');
        return r.json();
      })
      .then(function (arr) {
        if (!Array.isArray(arr)) throw new Error('Invalid static spark data');
        return filterMotiveDrivenSparks(arr);
      });
    return Promise.race([request, deadline]).then(function (items) {
      motivesCache = items;
      return items;
    }).finally(function () { clearTimeout(timer); });
  }

  // Locked UI labels: independent of app.js, API and journey initialization.
  var REALM_TITLES = {
    healer: 'درمان و زندگی', builder: 'ساختن و مهندسی', explorer: 'کشف و دانش',
    thinker: 'اندیشه و جامعه', artist: 'خلق و هنر', speaker: 'واژه و فرهنگ'
  };

  function realmTitle(realmId) {
    return Object.prototype.hasOwnProperty.call(REALM_TITLES, realmId)
      ? 'محلهٔ ' + REALM_TITLES[realmId] : '';
  }

  // The city has six neighborhoods. The order is fixed here so the map never
  // rearranges itself between two rounds and never reads as a ranking.
  var REALM_ORDER = ['healer', 'builder', 'explorer', 'thinker', 'artist', 'speaker'];

  function displayTitle(item) {
    return (item && (String(item.name || '').trim() || String(item.motto || '').trim())) || '';
  }

  /** پیشوند کد: MED-001 → MED- */
  function codePrefix(code) {
    if (!code) return '';
    var i = String(code).indexOf('-');
    if (i < 0) return String(code);
    return String(code).slice(0, i + 1);
  }

  /**
   * نگاشت پیشوند → مسیر باریک / گذر / محله
   * از NARROW_PATHS + SUB_REALMS + REALMS (data.js)
   */
  function buildPathIndex() {
    var index = {}; // prefix -> [{path, sub, realm}]
    var realmById = {};
    if (typeof REALMS !== 'undefined' && Array.isArray(REALMS)) {
      REALMS.forEach(function (r) { realmById[r.id] = r; });
    }
    var subById = {};
    if (typeof SUB_REALMS !== 'undefined') {
      Object.keys(SUB_REALMS).forEach(function (rid) {
        (SUB_REALMS[rid] || []).forEach(function (s) {
          subById[s.id] = { sub: s, realmId: rid };
        });
      });
    }
    if (typeof NARROW_PATHS === 'undefined') return index;
    Object.keys(NARROW_PATHS).forEach(function (subId) {
      var paths = NARROW_PATHS[subId] || [];
      var meta = subById[subId] || {};
      var realm = realmById[meta.realmId] || null;
      paths.forEach(function (p) {
        (p.majorCodes || []).forEach(function (pref) {
          if (!index[pref]) index[pref] = [];
          index[pref].push({
            pathId: p.id,
            pathName: displayTitle(p),
            pathIcon: p.icon || '',
            subId: subId,
            subName: displayTitle(meta.sub),
            realmId: meta.realmId || '',
            realmName: realmTitle(meta.realmId),
            realmIcon: (realm && realm.icon) || ''
          });
        });
      });
    });
    return index;
  }

  function resolveCode(code, index) {
    var pref = codePrefix(code);
    var hits = index[pref] || [];
    // اگر دقیق نبود، طولانی‌ترین پیشوند مطابق
    if (!hits.length) {
      Object.keys(index).forEach(function (k) {
        if (code && String(code).indexOf(k) === 0) hits = hits.concat(index[k]);
      });
    }
    return hits;
  }

  function completeHits(code, index) {
    return resolveCode(code, index).filter(function (hit) {
      return Boolean(realmTitle(hit.realmId) &&
        String(hit.subName || '').trim() && String(hit.pathName || '').trim());
    });
  }

  /** ۵–۶ نمونه متنوع از پیشوندهای مختلف */
  function sampleDiverse(all, n) {
    if (!all || !all.length) return [];
    var byPref = {};
    all.forEach(function (m) {
      var p = codePrefix(m.code);
      if (!byPref[p]) byPref[p] = [];
      byPref[p].push(m);
    });
    var prefs = Object.keys(byPref);
    // shuffle prefixes
    for (var i = prefs.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = prefs[i]; prefs[i] = prefs[j]; prefs[j] = t;
    }
    var out = [];
    var used = {};
    // یک از هر پیشوند تا n
    for (var k = 0; k < prefs.length && out.length < n; k++) {
      var list = byPref[prefs[k]];
      var pick = list[Math.floor(Math.random() * list.length)];
      if (pick && !used[pick.code]) {
        used[pick.code] = true;
        out.push(pick);
      }
    }
    // اگر کم بود از باقی
    if (out.length < n) {
      var rest = all.filter(function (m) { return !used[m.code]; });
      for (var r = rest.length - 1; r > 0; r--) {
        var j2 = Math.floor(Math.random() * (r + 1));
        var tmp = rest[r]; rest[r] = rest[j2]; rest[j2] = tmp;
      }
      for (var x = 0; x < rest.length && out.length < n; x++) out.push(rest[x]);
    }
    return out;
  }

  function closeLab() {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
    if (window.DHShell && typeof window.DHShell.restoreSparkTab === 'function') {
      window.DHShell.restoreSparkTab();
    }
  }

  /**
   * The six neighborhoods of the city, drawn small above the routes.
   *
   * It shows only what this round touched. There is no counter, no percentage
   * and no "what is left" — a map that scores the learner is a rank in
   * disguise, and ranks are not allowed here. Neighborhoods this round did
   * not reach stay quiet: dim, named, with nothing said about them.
   */
  function renderNeighborhoodMap(selectedItems, index) {
    var touched = {}; // realmId -> passage names, in the order they were met
    selectedItems.forEach(function (item) {
      var hit = completeHits(item.code, index)[0];
      if (!hit || !hit.realmId || !realmTitle(hit.realmId)) return;
      if (!touched[hit.realmId]) touched[hit.realmId] = [];
      var sub = String(hit.subName || '').trim();
      if (sub && touched[hit.realmId].indexOf(sub) < 0) touched[hit.realmId].push(sub);
    });
    if (!Object.keys(touched).length) return '';
    var html = '<p class="lab-map-caption">محله‌هایی که در این دور لمس کردی</p>' +
      '<div class="lab-map" role="list">';
    REALM_ORDER.forEach(function (id) {
      if (!Object.prototype.hasOwnProperty.call(REALM_TITLES, id)) return;
      var subs = touched[id];
      html += '<div class="lab-map-tile' + (subs ? ' is-on' : '') + '" role="listitem">' +
        '<span class="lab-map-name">' + escapeHtml(REALM_TITLES[id]) + '</span>';
      if (subs && subs.length) {
        // One clipped line per passage: the full name is in the route below,
        // so nothing is lost and the tile stays a tile.
        html += '<span class="lab-map-subs">' + subs.map(function (name) {
          return '<span class="lab-map-chip">' + escapeHtml(name) + '</span>';
        }).join('') + '</span>';
      }
      html += '</div>';
    });
    return html + '</div>';
  }

  function renderResult(state) {
    var index = buildPathIndex();
    // Revalidate before rendering as well: incomplete chains never reach results.
    var selectedItems = state.likedItems.filter(function (item) {
      return completeHits(item.code, index).length > 0;
    });
    var selectedCodes = selectedItems.map(function (item) { return item.code; });
    var html = '<div class="lab-wrap">';
    html += '<div class="lab-top"><div class="lab-title">✦ نتیجهٔ یهویی</div>';
    html += '<button type="button" class="lab-close" id="dh-lab-x">بستن</button></div>';

    if (!selectedCodes.length) {
      html += '<div class="lab-empty">این بار چیزی را انتخاب نکردی.<br>می‌توانی دوباره امتحان کنی.</div>';
    } else {
      html += '<p class="lab-note lab-owned">این ' + selectedCodes.length +
        ' جرقه را خودت انتخاب کردی؛ هیچ‌کدام تصادفی به تو نسبت داده نشد.</p>';

      // The map first: where in the city these six sparks actually sit.
      html += renderNeighborhoodMap(selectedItems, index);

      // One entry route per spark, in the order the journey itself is walked:
      // neighborhood → passage → narrow path → the spark. A learner has to know
      // where to start from, and a narrow path on its own does not say that.
      html += '<div class="lab-result"><h3>از کجا وارد شوی</h3>';
      selectedItems.forEach(function (item) {
        var hit = completeHits(item.code, index)[0];
        if (!hit) return; // no complete chain → this spark does not appear
        html += '<div class="lab-chain">' +
          '<div class="lab-chain-step"><span class="lab-chain-label">محله</span>' +
            '<span class="lab-chain-value">' + (hit.realmIcon || '') + ' ' +
              escapeHtml(hit.realmName || realmTitle(hit.realmId)) + '</span></div>' +
          '<div class="lab-chain-step"><span class="lab-chain-label">گذر</span>' +
            '<span class="lab-chain-value">' + escapeHtml(hit.subName || '') + '</span></div>' +
          '<div class="lab-chain-step"><span class="lab-chain-label">مسیر باریک</span>' +
            '<span class="lab-chain-value">' + (hit.pathIcon || '') + ' ' +
              escapeHtml(hit.pathName || '') + '</span></div>' +
          '<div class="lab-chain-step lab-chain-spark"><span class="lab-chain-label">جرقه</span>' +
            '<span class="lab-chain-value">' + escapeHtml(item.description_fa || '') + '</span></div>' +
        '</div>';
      });
      html += '</div>';

    }

    html += '<button type="button" class="lab-ghost" id="dh-lab-again">یک دور دیگر جرقه‌یابی ↻</button>';
    html += '<button type="button" class="lab-ghost" id="dh-lab-done">بازگشت به صفحه اول</button>';
    html += '</div>';

    overlay.innerHTML = html;
    $('dh-lab-x').onclick = closeLab;
    $('dh-lab-done').onclick = closeLab;
    $('dh-lab-again').onclick = function () { startSession(); };

    // Nothing is awarded here. The six sparks the learner recognised as their
    // own are the whole result; there is no tally to collect.

    saveLab({
      lastAt: Date.now(),
      likedCodes: selectedCodes,
      paths: selectedItems.map(function (item) {
        var hit = completeHits(item.code, index)[0];
        return hit ? hit.pathId : null;
      }).filter(Boolean)
    });
  }

  function escapeHtml(t) {
    return String(t || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function startSession() {
    ensureStyles();
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'dh-spark-lab';
      document.body.appendChild(overlay);
    }
    overlay.innerHTML = '<div class="lab-wrap"><p class="lab-empty">در حال بارگذاری جرقه‌ها از فایل‌های سایت…</p>' +
      '<button type="button" class="lab-close" id="dh-lab-x">بستن</button></div>';
    $('dh-lab-x').onclick = closeLab;

    var sessionOverlay = overlay;
    var generation = ++loadGeneration;
    fetchMotives().then(function (all) {
      if (overlay !== sessionOverlay || generation !== loadGeneration) return;
      all = filterMotiveDrivenSparks(all);
      if (!all.length) {
        overlay.innerHTML = '<div class="lab-wrap"><p class="lab-empty">بارگذاری خرده‌انگیزه‌ها ممکن نشد.</p>' +
          '<button type="button" class="lab-ghost" id="dh-lab-x">بستن</button></div>';
        $('dh-lab-x').onclick = closeLab;
        return;
      }

      var deck = sampleDiverse(all, TARGET_CARDS);
      var state = {
        deck: deck,
        index: 0,
        liked: [],
        likedItems: []
      };

      function paint() {
        if (state.index >= state.deck.length) {
          renderResult(state);
          return;
        }
        var card = state.deck[state.index];
        var pct = Math.round((state.index / state.deck.length) * 100);
        var waves = Math.floor(state.liked.length / WAVE_SIZE);
        var waveLabel = state.liked.length
          ? (state.liked.length + ' جرقه' + (waves ? ' · ' + waves + ' موج' : ''))
          : 'شروع کن';
        overlay.innerHTML =
          '<div class="lab-wrap lab-wrap-full">' +
            '<div class="lab-top">' +
              '<div class="lab-title">✦ یهویی</div>' +
              '<button type="button" class="lab-close" id="dh-lab-x">بستن</button>' +
            '</div>' +
            // Progress only ever grows. There is no clock to beat.
            '<div class="lab-meter" id="dh-lab-meter">' + waveLabel + '</div>' +
            '<div class="lab-progress"><i style="width:' + pct + '%"></i></div>' +
            '<div class="lab-card lab-card-full">' +
              '<p class="lab-question">چقدر دلت می‌خواهد این کار را بکنی؟</p>' +
              '<p class="lab-spark">' + escapeHtml(card.description_fa || '') + '</p>' +
              '<div class="lab-meta">' + (state.index + 1) + ' از ' + state.deck.length + '</div>' +
            '</div>' +
            // Equal visual weight: neither choice is painted as the right one.
            '<div class="lab-actions lab-actions-equal">' +
              '<button type="button" class="btn-choice" id="dh-lab-skip">به من نمی‌خورد</button>' +
              '<button type="button" class="btn-choice" id="dh-lab-like">دلم می‌خواهد</button>' +
            '</div>' +
          '</div>';

        $('dh-lab-x').onclick = closeLab;
        $('dh-lab-like').onclick = function () {
          if (typeof window.dhHaptic === 'function') window.dhHaptic('success');
          state.liked.push(card.code);
          state.likedItems.push(card);
          state.index++;
          paint();
        };
        $('dh-lab-skip').onclick = function () {
          if (typeof window.dhHaptic === 'function') window.dhHaptic('light');
          state.index++;
          paint();
        };
      }

      paint();
    }).catch(function () {
      if (overlay !== sessionOverlay || generation !== loadGeneration) return;
      overlay.innerHTML = '<div class="lab-wrap"><p class="lab-empty">خطا در بارگذاری.</p>' +
        '<button type="button" class="lab-ghost" id="dh-lab-retry">تلاش مجدد</button>' +
        '<button type="button" class="lab-ghost" id="dh-lab-x">بستن</button></div>';
      $('dh-lab-retry').onclick = startSession;
      var x = $('dh-lab-x');
      if (x) x.onclick = closeLab;
    });
  }

  window.DHSparkGame = {
    open: function (opts) {
      if (overlay && overlay.parentNode) return;
      if (!opts || !opts.fromPopState) {
        if (typeof window.dhPushSubView === 'function') window.dhPushSubView('spark');
      }
      startSession();
      if (window.DHShell && typeof window.DHShell.setActiveTab === 'function') {
        window.DHShell.setActiveTab('spark');
      }
    },
    peek: function () {
      var saved = loadLab();
      var cnt = (saved && Array.isArray(saved.likedCodes)) ? saved.likedCodes.length : 0;
      return { likedCount: cnt, played: Boolean(saved && saved.lastAt) };
    },
    close: closeLab,
    filterMotiveDrivenSparks: filterMotiveDrivenSparks,
    buildPathIndex: buildPathIndex,
    isOpen: function () { return Boolean(overlay && overlay.parentNode); }
  };
})();
