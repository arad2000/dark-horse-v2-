/**
 * Dark Horse — Tactile Journey Physics, Keyboard Flow & Story Card Export
 * Pure client-side UX layer — zero impact on scoring formulas, catalog, or quota contracts.
 */
(function () {
  'use strict';

  function haptic(ms) {
    try {
      if (navigator && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms || 12);
      }
    } catch (_) {}
  }

  function isInteractiveTarget(el) {
    if (!el || typeof el.closest !== 'function') return false;
    return Boolean(el.closest('button, a, summary, details, input, select, textarea'));
  }

  // ==================== 1. 60-FPS Pointer Drag & Tilt on #dh-swipe-card ====================
  function bindSwipeGestureDelegation() {
    var root = document.getElementById('app');
    if (!root || root.__dhSwipeGestureBound) return;
    root.__dhSwipeGestureBound = true;

    var drag = null;

    root.addEventListener('pointerdown', function (e) {
      if (e.button && e.button !== 0) return;
      if (isInteractiveTarget(e.target)) return;
      var card = e.target && typeof e.target.closest === 'function'
        ? e.target.closest('#dh-swipe-card')
        : null;
      if (!card) return;

      drag = {
        pointerId: e.pointerId,
        card: card,
        startX: e.clientX,
        startY: e.clientY,
        dx: 0,
        dy: 0,
        locked: null, // 'x' | 'y'
        likeStamp: card.querySelector('.dh-swipe-stamp--like'),
        skipStamp: card.querySelector('.dh-swipe-stamp--skip')
      };
    }, { passive: true });

    root.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.pointerId) return;
      var dx = e.clientX - drag.startX;
      var dy = e.clientY - drag.startY;
      drag.dx = dx;
      drag.dy = dy;

      if (!drag.locked) {
        if (Math.abs(dx) < 9 && Math.abs(dy) < 9) return;
        drag.locked = Math.abs(dx) > Math.abs(dy) * 1.15 ? 'x' : 'y';
        if (drag.locked === 'x') {
          drag.card.classList.add('is-dragging');
          try { drag.card.setPointerCapture(e.pointerId); } catch (_) {}
        }
      }
      if (drag.locked !== 'x') return;

      var rot = Math.max(-13, Math.min(13, dx * 0.055));
      var lift = Math.min(18, Math.abs(dx) * 0.08);
      drag.card.style.transform = 'translate3d(' + dx.toFixed(1) + 'px,' + (-lift * 0.35).toFixed(1) + 'px,0) rotate(' + rot.toFixed(2) + 'deg)';

      var ratio = Math.min(1, Math.abs(dx) / 72);
      if (drag.likeStamp) drag.likeStamp.style.opacity = dx > 12 ? String(ratio.toFixed(2)) : '0';
      if (drag.skipStamp) drag.skipStamp.style.opacity = dx < -12 ? String(ratio.toFixed(2)) : '0';
    }, { passive: true });

    function finishDrag(cancelled) {
      if (!drag) return;
      var cur = drag;
      drag = null;
      var card = cur.card;
      card.classList.remove('is-dragging');

      if (!cancelled && cur.locked === 'x' && Math.abs(cur.dx) >= 72 && typeof window.likeCard === 'function') {
        var liked = cur.dx > 0;
        var exitX = liked ? 360 : -360;
        var exitRot = liked ? 18 : -18;
        haptic(14);
        card.style.transition = 'transform 0.19s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.19s ease';
        card.style.transform = 'translate3d(' + exitX + 'px, -12px, 0) rotate(' + exitRot + 'deg)';
        card.style.opacity = '0.25';
        setTimeout(function () {
          card.style.transition = '';
          card.style.transform = '';
          card.style.opacity = '';
          if (cur.likeStamp) cur.likeStamp.style.opacity = '0';
          if (cur.skipStamp) cur.skipStamp.style.opacity = '0';
          window.likeCard(liked);
        }, 175);
        return;
      }

      card.style.transition = 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)';
      card.style.transform = '';
      if (cur.likeStamp) cur.likeStamp.style.opacity = '0';
      if (cur.skipStamp) cur.skipStamp.style.opacity = '0';
      setTimeout(function () {
        if (card) card.style.transition = '';
      }, 290);
    }

    root.addEventListener('pointerup', function (e) {
      if (drag && e.pointerId === drag.pointerId) finishDrag(false);
    });
    root.addEventListener('pointercancel', function (e) {
      if (drag && e.pointerId === drag.pointerId) finishDrag(true);
    });
  }

  // ==================== 2. Smart Keyboard Flow for Desktop & Power Users ====================
  function bindKeyboardShortcuts() {
    if (window.__dhJourneyKeysBound) return;
    window.__dhJourneyKeysBound = true;

    document.addEventListener('keydown', function (e) {
      if (!window.__dhInJourney || !window.state) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      var st = window.state;
      if (st.stage === 'swipe' && document.getElementById('dh-swipe-card')) {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          haptic(10);
          window.likeCard(true);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          haptic(8);
          window.likeCard(false);
        } else if (e.key === 'Backspace' && typeof window.previousCard === 'function') {
          e.preventDefault();
          window.previousCard();
        }
      } else if (st.stage === 'strategies' && typeof window.answerStrategy === 'function') {
        var n = parseInt(e.key, 10);
        if (n >= 1 && n <= 5) {
          e.preventDefault();
          haptic(10);
          window.answerStrategy(n - 1);
        }
      } else if (st.stage === 'values' && typeof window.answerValue === 'function') {
        var q = st.valueQuestions && st.valueQuestions[st.currentValueQuestion];
        if (!q || !Array.isArray(q.options) || q.options.length < 2) return;
        if (e.key === '1' || e.key === 'ArrowRight') {
          e.preventDefault();
          haptic(10);
          window.answerValue(q.options[0].code);
        } else if (e.key === '2' || e.key === 'ArrowLeft') {
          e.preventDefault();
          haptic(10);
          window.answerValue(q.options[1].code);
        }
      }
    });
  }

  // ==================== 3. 3-Step Animated Reveal Loader Ticker ====================
  var revealTimer = null;
  function startRevealTickerIfPresent() {
    var stepEl = document.getElementById('dh-reveal-step-text');
    if (!stepEl) {
      if (revealTimer) { clearInterval(revealTimer); revealTimer = null; }
      return;
    }
    if (revealTimer) return;
    var messages = [
      '۱ از ۳ · در حال خوانش جرقه‌های انرژی درونی تو...',
      '۲ از ۳ · ترکیب با سبک حل مسئله و دوراهی‌های ارزشی...',
      '۳ از ۳ · تطبیق دقیق با کاتالوگ رشته‌ها و محاسبهٔ هم‌خوانی...'
    ];
    var idx = 0;
    revealTimer = setInterval(function () {
      var el = document.getElementById('dh-reveal-step-text');
      if (!el) {
        clearInterval(revealTimer);
        revealTimer = null;
        return;
      }
      idx = (idx + 1) % messages.length;
      el.textContent = messages[idx];
    }, 1150);
  }

  function boot() {
    bindSwipeGestureDelegation();
    bindKeyboardShortcuts();
    if (typeof MutationObserver !== 'undefined') {
      var appEl = document.getElementById('app');
      if (appEl && !appEl.__dhRevealObserver) {
        appEl.__dhRevealObserver = new MutationObserver(startRevealTickerIfPresent);
        appEl.__dhRevealObserver.observe(appEl, { childList: true });
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
