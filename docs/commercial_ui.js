/* commercial_ui.js v45 — charged journey UUID persistence + enforced commercial entry */
(function (global) {
  'use strict';
  if (global.__dhCommercialUIReady) return;
  var USER_KEY='dh_local_user_v1',QUOTA_KEY='dh_local_quota_v1',PENDING_SESSION_KEY='dh_pending_journey_session_id',CHARGED_SESSION_KEY='dh_quota_charged_session_v1',CONSUMED_SESSIONS_KEY='dh_consumed_journey_sessions_v1',JOURNEY_KEY='darkhorse_session_v2',BUSY=false;
  var SERVER_GATE={token:'',remaining:null,authorizedSessionId:'',consumedSessions:Object.create(null)};
  function readPersistedConsumedMap(){
    try {
      var raw = JSON.parse(localStorage.getItem(CONSUMED_SESSIONS_KEY) || 'null');
      return raw && typeof raw === 'object' ? raw : {};
    } catch (_) { return {}; }
  }
  function hasConsumedSession(sid){
    var clean = String(sid || '').trim();
    if (!clean) return false;
    if (SERVER_GATE.consumedSessions[clean] === true) return true;
    var map = readPersistedConsumedMap();
    if (map[clean] === true) {
      SERVER_GATE.consumedSessions[clean] = true;
      return true;
    }
    return false;
  }
  function markConsumedSession(sid){
    var clean = String(sid || '').trim();
    if (!clean) return;
    SERVER_GATE.consumedSessions[clean] = true;
    try {
      var map = readPersistedConsumedMap();
      map[clean] = true;
      var keys = Object.keys(map);
      if (keys.length > 120) {
        var trimmed = {};
        keys.slice(-120).forEach(function (k) { trimmed[k] = true; });
        map = trimmed;
      }
      localStorage.setItem(CONSUMED_SESSIONS_KEY, JSON.stringify(map));
    } catch (_) {}
  }
  function unmarkConsumedSession(sid){
    var clean = String(sid || '').trim();
    if (!clean) return;
    delete SERVER_GATE.consumedSessions[clean];
    try {
      var map = readPersistedConsumedMap();
      if (Object.prototype.hasOwnProperty.call(map, clean)) {
        delete map[clean];
        localStorage.setItem(CONSUMED_SESSIONS_KEY, JSON.stringify(map));
      }
    } catch (_) {}
  }
  function purgeFinishedSessionMarkers(finishedSid){
    var clean = String(finishedSid || '').trim();
    if (clean) markConsumedSession(clean);
    try { localStorage.removeItem(CHARGED_SESSION_KEY); } catch (_) {}
    try { localStorage.removeItem(PENDING_SESSION_KEY); } catch (_) {}
    try { localStorage.removeItem('dh_quota_p0_charge_v1'); } catch (_) {}
    try {
      if (global.DHQuotaEnforcement && typeof global.DHQuotaEnforcement.resetJourneyChargeState === 'function') {
        global.DHQuotaEnforcement.resetJourneyChargeState(clean);
      }
    } catch (_) {}
  }
  function currentAuthToken(){try{return global.DHAuth&&typeof global.DHAuth.token==='function'?String(global.DHAuth.token()||'').trim():'';}catch(_){return '';}}
  function syncGateToken(){var t=currentAuthToken();if(t!==SERVER_GATE.token){SERVER_GATE.token=t;SERVER_GATE.remaining=null;SERVER_GATE.authorizedSessionId='';SERVER_GATE.consumedSessions=Object.create(null);}return t;}
  function el(id){return document.getElementById(id);} function text(v){return String(v==null?'':v);} function digits(v){return text(v).replace(/[۰-۹]/g,function(d){return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d));});} function escapeHtml(v){return text(v).replace(/&/g,'&').replace(/</g,'<').replace(/>/g,'>').replace(/"/g,'"');}
  function saveLocalUser(u){try{localStorage.setItem(USER_KEY,JSON.stringify(u||null));}catch(_){}} function clearLocalUser(){try{localStorage.removeItem(USER_KEY);}catch(_){}}
  function setLocalQuota(q){
    try{
      var payload=(typeof q==='number'&&Number.isFinite(q))
        ?{remaining:Math.max(0,q),serverRemaining:Math.max(0,q),updatedAt:Date.now()}
        :(q&&typeof q==='object'?q:{});
      localStorage.setItem(QUOTA_KEY,JSON.stringify(payload));
    }catch(_){}
  }
  function setBusy(b,t,n,x){if(!b)return;b.disabled=!!x;b.textContent=x?t:n;b.style.opacity=x?'.72':'';}
  function addStyles(){if(el('dh-commercial-styles'))return;var s=document.createElement('style');s.id='dh-commercial-styles';s.textContent='.dh-commercial-overlay{position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.78);display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(9px)}.dh-commercial-modal{width:100%;max-width:440px;background:#161622;border:1px solid rgba(212,175,55,.45);border-radius:22px;padding:22px;box-shadow:0 25px 80px rgba(0,0,0,.62);color:#eee;max-height:92vh;overflow:auto}.dh-commercial-title{color:#f0c040;text-align:center;margin:0 0 8px;font-size:1.4rem;font-weight:850}.dh-commercial-sub{color:#b7ad98;text-align:center;font-size:.88rem;line-height:1.9;margin:0 0 14px}.dh-commercial-label{display:block;color:#d7caa9;font-size:.82rem;margin:10px 2px 5px;text-align:right}.dh-commercial-field{position:relative}.dh-commercial-input{width:100%;box-sizing:border-box;padding:13px 14px;border-radius:12px;border:1px solid #353545;background:#0f0f18;color:#fff;font:inherit;outline:none}.dh-commercial-input:focus{border-color:rgba(240,192,64,.78);box-shadow:0 0 0 3px rgba(240,192,64,.1)}.dh-commercial-input.has-toggle{padding-left:48px}.dh-commercial-toggle{position:absolute;left:8px;top:50%;transform:translateY(-50%);width:34px;height:34px;border:0;border-radius:9px;background:transparent;color:#b8ad94;cursor:pointer}.dh-commercial-actions{display:flex;gap:9px;margin-top:16px}.dh-commercial-actions .btn{flex:1;margin:0;min-height:48px}.dh-commercial-error{color:#ff8787;min-height:1.45em;font-size:.83rem;line-height:1.7;margin-top:8px;text-align:right}.dh-commercial-note{color:#8f845f;font-size:.77rem;line-height:1.8;margin-top:11px;text-align:center}.dh-commercial-price{font-size:2rem;color:#f0c040;font-weight:850;text-align:center;margin:6px 0}.dh-commercial-pack{background:#10101a;border:1px solid rgba(212,175,55,.22);border-radius:14px;padding:14px;margin:12px 0;color:#cbb98a;line-height:2.05;text-align:center}.dh-commercial-tiers{display:flex;flex-direction:column;gap:8px;margin:10px 0 4px}.dh-commercial-tier{display:flex;align-items:center;gap:10px;padding:13px 14px;border-radius:13px;border:1px solid #353545;background:#10101a;color:#e6dcc6;font-size:.92rem;cursor:pointer;line-height:1.7}.dh-commercial-tier:has(input:checked){border-color:rgba(240,192,64,.7);background:rgba(240,192,64,.08)}.dh-commercial-tier input{accent-color:#f0c040;width:18px;height:18px}.dh-commercial-pack .badge{display:inline-block;padding:4px 10px;border-radius:999px;background:rgba(240,192,64,.1);border:1px solid rgba(240,192,64,.22);font-size:.72rem;color:#e0c876;margin-bottom:5px}.dh-commercial-link{background:none;border:0;color:#d4af37;text-decoration:underline;cursor:pointer;font:inherit;padding:6px}.dh-commercial-divider{height:1px;background:rgba(255,255,255,.07);margin:14px 0 10px}.dh-commercial-status{display:flex;align-items:center;justify-content:center;gap:8px;font-size:.8rem;color:#9f957f;margin-top:10px}.dh-commercial-spinner{width:14px;height:14px;border:2px solid rgba(240,192,64,.2);border-top-color:#f0c040;border-radius:50%;animation:dhspin .8s linear infinite}.dh-otp-box{display:flex;gap:8px;justify-content:center;direction:ltr;margin:14px 0}.dh-otp-box input{width:46px;height:54px;text-align:center;font-size:1.35rem;font-weight:800;border-radius:12px}@keyframes dhspin{to{transform:rotate(360deg)}}';document.head.appendChild(s);}
  function closeModal(){var o=el('dh-commercial-overlay');if(o)o.remove();}
  function showModal(html){
    if(!document||!document.body) throw new Error('auth-ui-dom-not-ready');
    addStyles();
    closeModal();
    var o=document.createElement('div');
    if(!o) throw new Error('auth-ui-overlay-create-failed');
    o.id='dh-commercial-overlay';
    o.className='dh-commercial-overlay';
    o.innerHTML='<div class="dh-commercial-modal">'+String(html||'')+'</div>';
    var modal=o.querySelector('.dh-commercial-modal');
    if(!modal) throw new Error('auth-ui-modal-root-missing');
    o.addEventListener('click',function(e){if(e.target===o&&!BUSY)closeModal();});
    document.body.appendChild(o);
    return o;
  }
  function addPasswordToggle(i,b){var input=el(i),btn=el(b);if(!input||!btn)return;btn.onclick=function(){var v=input.type==='text';input.type=v?'password':'text';btn.textContent=v?'◉':'◉̸';};}
  function showOtpModal(reg){var o=showModal('<h2 class="dh-commercial-title">تأیید شماره موبایل</h2><p class="dh-commercial-sub">کد ۶ رقمی ارسال‌شده به شماره <strong dir="ltr">'+escapeHtml(reg.phone)+'</strong> را وارد کنید.</p><div class="dh-otp-box">'+[1,2,3,4,5,6].map(function(i){return '<input id="dh-otp-'+i+'" class="dh-commercial-input" inputmode="numeric" maxlength="1" autocomplete="one-time-code">';}).join('')+'</div><div id="dh-otp-err" class="dh-commercial-error"></div><div id="dh-otp-timer" class="dh-otp-timer">اعتبار کد: ۵:۰۰</div><div class="dh-commercial-actions"><button type="button" class="btn btn-primary" id="dh-otp-submit">تأیید و ساخت حساب</button><button type="button" class="btn" id="dh-otp-cancel">انصراف</button></div><p class="dh-commercial-note">کد یک‌بارمصرف ۵ دقیقه معتبر است و تلاش‌های ناموفق محدود هستند.</p>');var fs=[1,2,3,4,5,6].map(function(i){return el('dh-otp-'+i);});fs.forEach(function(f,i){f.addEventListener('input',function(){f.value=digits(f.value).replace(/\D/g,'').slice(0,1);if(f.value&&fs[i+1])fs[i+1].focus();});f.addEventListener('keydown',function(e){if(e.key==='Backspace'&&!f.value&&fs[i-1])fs[i-1].focus();});});fs[0].focus();var n=Number(reg.expires_in||300),tm=el('dh-otp-timer'),iv=setInterval(function(){n--;if(n<=0){clearInterval(iv);if(tm)tm.textContent='کد منقضی شده است.';}else if(tm)tm.textContent='اعتبار کد: '+Math.floor(n/60)+':'+String(n%60).padStart(2,'0');},1000);el('dh-otp-cancel').onclick=function(){clearInterval(iv);closeModal();};el('dh-otp-submit').onclick=async function(){if(BUSY)return;BUSY=true;var b=el('dh-otp-submit'),err=el('dh-otp-err');setBusy(b,'در حال تأیید…','تأیید و ساخت حساب',true);var code=fs.map(function(f){return f.value;}).join('');if(code.length!==6){if(err)err.textContent='کد ۶ رقمی را کامل وارد کنید.';BUSY=false;setBusy(b,'','تأیید و ساخت حساب',false);return;}try{var d=await global.DHAuth.verifyRegistration(reg.challenge_id,code);if(d&&d.user)saveLocalUser(d.user);if(d&&typeof d.quota==='number')setLocalQuota({remaining:d.quota});clearInterval(iv);closeModal();await continueAfterAuth();}catch(e){if(err)err.textContent=text(e&&e.message?e.message:e)||'تأیید کد ناموفق بود.';BUSY=false;setBusy(b,'','تأیید و ساخت حساب',false);}};}
  function showAuthModal(initial){
    try {
      var mode=initial==='login'?'login':'register',o=showModal('');
      var modalRoot=o&&o.querySelector('.dh-commercial-modal');
      if(!modalRoot) throw new Error('auth-ui-modal-root-missing');
      function paint(){
        var title=mode==='login'?'ورود به حساب':'ساخت حساب',action=mode==='login'?'ورود':'ثبت‌نام';
        modalRoot.innerHTML='<h2 class="dh-commercial-title">'+title+'</h2><p class="dh-commercial-sub">'+(mode==='login'?'با شماره موبایل و رمز عبور وارد حساب خود شوید.':'برای ساخت حساب، شماره موبایل خود را با کد پیامکی تأیید کنید.')+'</p>'+(mode==='register'?'<label class="dh-commercial-label" for="dh-c-name">نام و نام خانوادگی</label><input id="dh-c-name" class="dh-commercial-input" autocomplete="name" placeholder="نام و نام خانوادگی">':'')+(mode==='register'?'<label class="dh-commercial-label" for="dh-c-ref">کد معرف (اختیاری)</label><input id="dh-c-ref" class="dh-commercial-input" style="direction:ltr;text-align:left;" maxlength="64" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="اگر کسی کد داده وارد کنید">':'')+'<label class="dh-commercial-label" for="dh-c-phone">شماره موبایل</label><input id="dh-c-phone" class="dh-commercial-input" type="tel" inputmode="numeric" dir="ltr" placeholder="09xxxxxxxxx" autocomplete="tel"><label class="dh-commercial-label" for="dh-c-pass">رمز عبور</label><div class="dh-commercial-field"><input id="dh-c-pass" class="dh-commercial-input has-toggle" type="password" placeholder="حداقل ۸ کاراکتر" autocomplete="current-password"><button type="button" class="dh-commercial-toggle" id="dh-c-pass-toggle" aria-label="نمایش رمز عبور">◉</button></div><div id="dh-c-err" class="dh-commercial-error"></div><div class="dh-commercial-actions"><button type="button" class="btn btn-primary" id="dh-c-submit">'+action+'</button><button type="button" class="btn" id="dh-c-close">انصراف</button></div><p class="dh-commercial-note">احراز هویت و اعتباردهی در سرور انجام می‌شود.</p><div style="text-align:center;margin-top:4px"><button type="button" class="dh-commercial-link" id="dh-c-switch">'+(mode==='login'?'ساخت حساب جدید':'حساب دارم؛ ورود')+'</button></div>';addPasswordToggle('dh-c-pass','dh-c-pass-toggle');el('dh-c-close').onclick=function(){if(!BUSY)closeModal();};el('dh-c-switch').onclick=function(){if(!BUSY){mode=mode==='login'?'register':'login';paint();}};el('dh-c-submit').onclick=async function(){if(BUSY)return;BUSY=true;var b=el('dh-c-submit'),err=el('dh-c-err');setBusy(b,mode==='login'?'در حال ورود…':'در حال ارسال کد…',action,true);var phone=digits(el('dh-c-phone').value).replace(/\s+/g,''),pass=el('dh-c-pass').value,name=mode==='register'?el('dh-c-name').value.trim():'';if(mode==='register'&&name.length<2){if(err)err.textContent='نام را کامل وارد کنید.';BUSY=false;setBusy(b,'',action,false);return;}if(!/^09\d{9}$/.test(phone)){if(err)err.textContent='شماره موبایل را به‌صورت 09xxxxxxxxx وارد کنید.';BUSY=false;setBusy(b,'',action,false);return;}if(pass.length<8){if(err)err.textContent='رمز عبور باید حداقل ۸ کاراکتر باشد.';BUSY=false;setBusy(b,'',action,false);return;}try{if(mode==='login'){var d=await global.DHAuth.login(phone,pass);if(d.user)saveLocalUser(d.user);if(typeof d.quota==='number')setLocalQuota({remaining:d.quota});closeModal();await continueAfterAuth();}else{var refEl=el('dh-c-ref');var refCode=refEl?String(refEl.value||'').trim():'';var c=await global.DHAuth.register(name,phone,pass,refCode);closeModal();showOtpModal({phone:phone,challenge_id:c.challenge_id,expires_in:c.expires_in});}}catch(e){if(err)err.textContent=text(e&&e.message?e.message:e)||'خطا در ارتباط با سرور.';}finally{BUSY=false;if(el('dh-c-submit'))setBusy(el('dh-c-submit'),'',action,false);};};}paint();
    } catch (e) {
      try { console.error('[DarkHorse][AuthUI] showAuthModal failed', e); } catch (_) {}
      try {
        var host=document.getElementById('dh-p-auth-runtime-error');
        if(!host && document.body){
          host=document.createElement('div');
          host.id='dh-p-auth-runtime-error';
          host.setAttribute('role','alert');
          host.style.cssText='margin:10px 0;padding:11px 13px;border-radius:10px;border:1px solid rgba(255,100,100,.42);background:rgba(120,20,20,.16);color:#ffb0b0;font-size:.8rem;line-height:1.8;text-align:right;';
          (document.querySelector('.dh-profile-v2')||document.querySelector('.dh-home-wrap')||document.getElementById('app')||document.body).appendChild(host);
        }
        if(host) host.textContent='خطای رابط ورود: '+String(e&&e.message?e.message:e||'خطای ناشناخته')+' — کنسول مرورگر را برای جزئیات بررسی کنید.';
      } catch (_) {}
      return false;
    }
  }
  function paymentErrorText(e){var m=text(e&&e.message?e.message:e);if(/merchant|not configured|credential|authority/i.test(m))return 'درگاه هنوز آماده تراکنش نیست؛ وضعیت Merchant ID و فعال‌سازی زرین‌پال را بررسی کنید.';if(/timeout|network|failed to fetch/i.test(m))return 'ارتباط با درگاه برقرار نشد؛ اتصال شبکه یا وضعیت سرویس زرین‌پال را بررسی کنید.';return m||'ایجاد درخواست پرداخت ناموفق بود.';}
  function isEmbeddedAndroid(){
    var ua=String(navigator.userAgent||'');
    if(!/Android/i.test(ua))return false;
    var st=false;
    try{st=!!(window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches);}catch(_){}
    if(navigator.standalone)st=true;
    return st||/; wv\)/i.test(ua)||/WebView/i.test(ua)||/Version\/4\.0 Chrome/i.test(ua);
  }
  function isZarinpalPaymentUrl(url){
    try{
      var parsed=new URL(String(url),window.location.href);
      var host=String(parsed.hostname||'').toLowerCase();
      return parsed.protocol==='https:' && (
        host==='zarinpal.com' ||
        host==='www.zarinpal.com' ||
        host==='sandbox.zarinpal.com' ||
        host==='payment.zarinpal.com' ||
        host==='www.payment.zarinpal.com'
      );
    }catch(_){return false;}
  }
  function siteHopPayUrl(paymentUrl){
    return 'https://asbe-siah.ir/?dh_pay='+encodeURIComponent(String(paymentUrl));
  }
  function chromeHopUrl(paymentUrl){
    return siteHopPayUrl(paymentUrl)+'&dh_chrome=1';
  }
  function handlePaymentHop(){
    try{
      var params=new URLSearchParams(window.location.search||'');
      var raw=params.get('dh_pay');
      if(!raw)return false;
      var decoded;
      try{decoded=decodeURIComponent(raw);}catch(_){return false;}
      if(!isZarinpalPaymentUrl(decoded))return false;
      var dhChrome=params.get('dh_chrome')==='1';
      if(isEmbeddedAndroid()&&!dhChrome){
        var chromeHop=chromeHopUrl(decoded);
        try{window.location.href=chromeIntent(chromeHop,chromeHop);return true;}catch(_){}
      }
      window.location.replace(decoded);
      return true;
    }catch(_){return false;}
  }
  function chromeIntent(url,fallbackUrl){
    var target=String(url);
    var fallback=String(fallbackUrl||target);
    var hostpath=target.replace(/^https?:\/\//,'');
    return 'intent://'+hostpath+'#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;package=com.android.chrome;S.browser_fallback_url='+encodeURIComponent(fallback)+';end';
  }
  function openExternalPay(url){
    if(!url)return false;
    var raw=String(url);
    if(!isZarinpalPaymentUrl(raw))return false;
    if(!isEmbeddedAndroid()){
      try{window.location.replace(raw);return true;}catch(_){}
      return false;
    }
    // Android embedded: Chrome must open the same-origin site hop first; do not launch ZarinPal directly from the app.
    var fallback=chromeHopUrl(raw);
    try{window.location.href=chromeIntent(fallback,fallback);return true;}catch(_){}
    try{window.location.href=fallback;return true;}catch(_){}
    return false;
  }

  function showPayFallback(url){
    var e=el('dh-buy-err');
    if(!e)return;
    var hop=String(url);
    e.style.color='#f0c040';
    e.innerHTML=
      '<div style="text-align:center;line-height:1.7;margin-bottom:6px">انتقال به درگاه انجام نشد؛ دوباره تلاش کنید:</div>'+
      '<button type="button" id="dh-pay-retry" class="btn btn-primary" style="width:100%;margin-top:8px;padding:14px;font-weight:800">باز کردن درگاه</button>'+
      '<button type="button" id="dh-pay-copy" class="btn" style="width:100%;margin-top:8px;padding:12px">کپی لینک پرداخت</button>'+
      '<textarea id="dh-pay-url" readonly style="width:100%;margin-top:10px;min-height:70px;font-size:11px;direction:ltr;text-align:left;padding:8px;border-radius:10px;background:#0d0d14;color:#d7caa9;border:1px solid rgba(212,175,55,.35)"></textarea>'+
      '<div style="margin-top:6px;font-size:.78rem;color:#b7ad98;text-align:center">در صورت باز نشدن درگاه، لینک مستقیم زرین‌پال را کپی کنید.</div>';
    var ta=el('dh-pay-url');
    if(ta)ta.value=hop;
    var retry=el('dh-pay-retry');if(retry)retry.onclick=function(ev){if(ev){ev.preventDefault();ev.stopPropagation();}openExternalPay(url);};
    var b3=el('dh-pay-copy');if(b3)b3.onclick=function(ev){if(ev){ev.preventDefault();ev.stopPropagation();}var done=false;try{if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(hop).then(function(){alert('لینک کپی شد.');});done=true;}}catch(_){}if(!done){try{var t=el('dh-pay-url');if(t){t.focus();t.select();document.execCommand('copy');alert('لینک کپی شد.');done=true;}}catch(__){}}if(!done)alert('لینک پایین را نگه دارید و Copy کنید.');};
  }

  // Every signed-in account can share its own code (exchange-style invite).
  // The code is minted server-side on first use, so no admin step is needed.
  function openInviteModal(){
    BUSY=false;
    try{closeModal();}catch(_){}
    if(!global.DHAuth||typeof global.DHAuth.isLoggedIn!=='function'||!global.DHAuth.isLoggedIn()){
      showAuthModal('login');
      return;
    }
    showModal(
      '<h2 class="dh-commercial-title">کد معرف شما</h2>'+
      '<p class="dh-commercial-sub">این کد را به دوستانت بده. هر کسی با این کد ثبت‌نام کند، به نام تو ثبت می‌شود.</p>'+
      '<div id="dh-invite-body" class="dh-commercial-sub" style="text-align:center;">در حال دریافت کد…</div>'+
      '<div class="dh-commercial-actions"><button type="button" class="btn" id="dh-invite-close">بستن</button></div>'
    );
    el('dh-invite-close').onclick=function(ev){if(ev){ev.preventDefault();ev.stopPropagation();}closeModal();};
    if(!global.DHAuth||typeof global.DHAuth.myReferralCode!=='function'){
      var noBody=el('dh-invite-body');
      if(noBody)noBody.textContent='این قابلیت هنوز روی سرور فعال نشده است.';
      return;
    }
    global.DHAuth.myReferralCode().then(function(data){
      var body=el('dh-invite-body');
      if(!body)return;
      if(!data||!data.code){body.textContent='کد شما در دسترس نیست.';return;}
      var code=escapeHtml(String(data.code));
      var count=Number(data.signups||0);
      var countFa=String(isFinite(count)?count:0).replace(/\d/g,function(d){return '۰۱۲۳۴۵۶۷۸۹'[Number(d)];});
      body.innerHTML=
        '<div style="margin:12px 0;text-align:center;">'+
          '<span id="dh-invite-code" style="display:inline-block;direction:ltr;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:1.5rem;letter-spacing:3px;color:#f0c040;background:rgba(240,192,64,.1);border:1px solid rgba(240,192,64,.38);border-radius:12px;padding:10px 20px;user-select:text;">'+code+'</span>'+
        '</div>'+
        '<div style="margin-bottom:10px;">تاکنون '+countFa+' نفر با کد شما ثبت‌نام کرده‌اند.</div>'+
        '<div class="dh-commercial-actions"><button type="button" class="btn btn-primary" id="dh-invite-copy">کپی کد</button></div>';
      var copyBtn=el('dh-invite-copy');
      if(copyBtn){
        copyBtn.onclick=function(ev){
          if(ev){ev.preventDefault();ev.stopPropagation();}
          var done=function(){copyBtn.textContent='کپی شد ✓';};
          try{
            if(global.navigator&&global.navigator.clipboard&&global.navigator.clipboard.writeText){
              global.navigator.clipboard.writeText(String(data.code)).then(done,done);
              return;
            }
          }catch(_){}
          try{
            var input=el('dh-invite-code');
            var range=document.createRange();
            range.selectNodeContents(input);
            var sel=global.getSelection();
            sel.removeAllRanges();sel.addRange(range);
            document.execCommand('copy');
            done();
          }catch(_){}
        };
      }
    }).catch(function(x){
      var body=el('dh-invite-body');
      if(body)body.textContent=(x&&x.message)?x.message:'دریافت کد ناموفق بود.';
    });
  }

  function openPurchaseModal(reason){
    BUSY=false;
    try{closeModal();}catch(_){}
    var exhaustedMsg=(typeof reason==='string'&&reason.trim())
      ?reason.trim()
      :((SERVER_GATE.remaining!==null&&Number(SERVER_GATE.remaining)<=0)
        ?'اعتبار سفر اکتشافی شما به پایان رسیده است. برای شروع یا ادامهٔ سفر جدید، بستهٔ اعتبار تهیه کنید.'
        :'');
    var alertHtml=exhaustedMsg
      ?'<div id="dh-quota-exhausted-alert" role="alert" style="margin:0 0 12px;padding:11px 13px;border-radius:12px;border:1px solid rgba(240,192,64,.42);background:rgba(240,192,64,.1);color:#f5dfa0;font-size:.84rem;line-height:1.85;text-align:right;">'+escapeHtml(exhaustedMsg)+'</div>'
      :'';
    // The price and the credit count live in the server's plan table. The page
    // asks for them instead of printing a number it cannot keep in sync: a
    // hardcoded price here once meant the page and the gateway could disagree.
    var tiersHtml='<div id="dh-buy-tiers" class="dh-commercial-tiers" role="radiogroup" aria-label="انتخاب بستهٔ اعتبار"><p class="dh-commercial-status" style="margin:2px 0 10px"><span class="dh-commercial-spinner"></span><span id="dh-buy-tiers-text">در حال دریافت بسته‌ها…</span></p></div>';
    showModal(
      '<h2 class="dh-commercial-title">خرید اعتبار سفر</h2>'+
      '<p class="dh-commercial-sub">پرداخت امن از طریق زرین‌پال</p>'+
      alertHtml+
      tiersHtml+
      '<p class="dh-commercial-sub" style="margin-top:2px">مبلغ نهایی فقط از سمت سرور تعیین می‌شود.</p>'+
      '<label class="dh-commercial-label" for="dh-buy-ref">کد معرف (اختیاری)</label>'+
      '<input id="dh-buy-ref" class="dh-commercial-input" style="direction:ltr;text-align:left;" type="text" maxlength="64" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="کد ندارید؟ خالی بگذارید">'+
      '<p id="dh-buy-ref-msg" role="status" aria-live="polite" hidden style="margin:6px 2px 0;font-size:.8rem;line-height:1.8;text-align:right;"></p>'+
      '<div id="dh-buy-err" class="dh-commercial-error"></div>'+
      '<div id="dh-buy-status" class="dh-commercial-status" hidden><span class="dh-commercial-spinner" id="dh-buy-spin"></span><span id="dh-buy-status-text">در حال دریافت لینک پرداخت…</span></div>'+
      '<div class="dh-commercial-actions">'+
        '<button type="button" class="btn btn-primary" id="dh-buy-now">پرداخت</button>'+
        '<button type="button" class="btn" id="dh-buy-close">بستن</button>'+
      '</div>'+
      '<p class="dh-commercial-note">اعتبار پس از پرداخت موفق به حساب اضافه می‌شود و تاریخ انقضا ندارد.</p>'
    );
    // Selected plan code. Empty means "whatever the server sells by default",
    // which keeps this dialog working against an API that has one plan only.
    var SELECTED_PLAN='';
    function faDigits(v){return String(v==null?'':v).replace(/[0-9]/g,function(d){return '۰۱۲۳۴۵۶۷۸۹'[Number(d)];});}
    function faMoney(minor){
      var n=Number(minor);
      if(!Number.isFinite(n)||n<=0)return '';
      var toman=Math.round(n/10); // amounts are IRR minor units (rial x100)
      return faDigits(String(toman).replace(/\B(?=(\d{3})+(?!\d))/g,'٬'));
    }
    function paintTiers(packs){
      var box=el('dh-buy-tiers');
      if(!box)return;
      if(!Array.isArray(packs)||packs.length===0){
        box.innerHTML='<p class="dh-commercial-status" style="margin:0">بستهٔ اعتبار در حال حاضر از این صفحه قابل انتخاب نیست؛ پرداخت با بستهٔ پیش‌فرض ادامه می‌یابد.</p>';
        return;
      }
      var rows=packs.map(function(p,i){
        var code=String((p&&(p.code||p.plan_code))||'');
        var credits=Number(p&&(p.credits||p.credits_granted||(p.features&&p.features.tests)))||0;
        var price=faMoney(p&&(p.price_minor||p.amount_minor));
        var label=(credits>0?faDigits(credits)+' سفر':'اعتبار سفر')+(price?' · '+price+' تومان':'');
        var checked=i===0?' checked':'';
        return '<label class="dh-commercial-tier"><input type="radio" name="dh-buy-plan" value="'+escapeHtml(code)+'"'+checked+'>'+
               '<span>'+label+'</span></label>';
      }).join('');
      box.innerHTML=rows;
      SELECTED_PLAN=String((packs[0]&&(packs[0].code||packs[0].plan_code))||'');
      Array.prototype.forEach.call(box.querySelectorAll('input[name="dh-buy-plan"]'),function(radio){
        radio.onchange=function(){if(radio.checked)SELECTED_PLAN=radio.value;};
      });
    }
    try{
      if(global.DHAuth&&typeof global.DHAuth.packs==='function'){
        global.DHAuth.packs().then(function(d){
          var list=d&&(d.packs||d.plans||(Array.isArray(d)?d:null));
          paintTiers(list);
        }).catch(function(){paintTiers(null);});
      }else{paintTiers(null);}
    }catch(_){paintTiers(null);}
    function unlock(){BUSY=false;try{var b=el('dh-buy-now');if(b){b.disabled=false;setBusy(b,'','پرداخت',false);}}catch(_){}try{var s=el('dh-buy-status');if(s)s.hidden=true;}catch(_){}
    }
    el('dh-buy-close').onclick=function(ev){if(ev){ev.preventDefault();ev.stopPropagation();}unlock();closeModal();};
    el('dh-buy-now').onclick=async function(ev){
      if(ev){ev.preventDefault();ev.stopPropagation();}
      if(BUSY)return;
      var b=el('dh-buy-now'),e=el('dh-buy-err'),s=el('dh-buy-status');
      if(e)e.textContent='';
      if(!global.DHAuth||!global.DHAuth.isLoggedIn()){closeModal();showAuthModal('login');return;}
      var payUrl=null;
      BUSY=true;
      if(s){s.hidden=false;s.style.color='';var st=el('dh-buy-status-text');if(st)st.textContent='در حال اتصال…';}
      setBusy(b,'…','پرداخت',true);
      // Referral attribution is optional and best-effort: a blank code, a bad
      // code or a network error is reported here and the purchase continues.
      var refEl=el('dh-buy-ref'),refMsg=el('dh-buy-ref-msg');
      var refCode=refEl?String(refEl.value||'').trim():'';
      if(refMsg){refMsg.hidden=true;refMsg.textContent='';}
      if(refCode&&global.DHAuth&&typeof global.DHAuth.setReferralCode==='function'){
        try{
          var ref=await global.DHAuth.setReferralCode(refCode);
          if(refMsg){
            refMsg.hidden=false;
            if(ref&&ref.status==='applied'){refMsg.style.color='#8fe0a8';refMsg.textContent='کد معرف ثبت شد.';}
            else{refMsg.style.color='#f0c040';refMsg.textContent='این کد معتبر نبود؛ پرداخت به‌صورت مستقیم ادامه می‌یابد.';}
          }
        }catch(_){
          if(refMsg){refMsg.hidden=false;refMsg.style.color='#f0c040';refMsg.textContent='ثبت کد معرف انجام نشد؛ پرداخت به‌صورت مستقیم ادامه می‌یابد.';}
        }
      }
      try{
        var p=await global.DHAuth.createPayment(SELECTED_PLAN);
        payUrl=(p&&(p.payment_url||p.paymentUrl||p.url))||'';
        if(!payUrl)throw new Error('آدرس درگاه از سرور نیامد.');
        if(s)s.hidden=true;
        openExternalPay(payUrl);
        unlock();
        showPayFallback(payUrl);
      }catch(x){if(e)e.textContent=paymentErrorText(x);if(s)s.hidden=true;unlock();}
    };
  }

  function readCommercialJourney() {
    try { return JSON.parse(localStorage.getItem('darkhorse_session_v2') || 'null'); }
    catch (_) { return null; }
  }

  function isResumableCommercialJourney() {
    var journey = readCommercialJourney();
    var stages = ['splash', 'realm', 'subRealm', 'narrowPath', 'introSwipe', 'swipe',
      'introStrategies', 'strategies', 'introValues', 'values', 'choice'];
    return !!(journey && !journey.journeyFinished && stages.indexOf(journey.stage) >= 0);
  }

  function createCommercialJourneyId(excludeId) {
    var blocked = String(excludeId || '').trim();
    for (var attempt = 0; attempt < 8; attempt++) {
      var candidate = '';
      try {
        if (global.crypto && typeof global.crypto.randomUUID === 'function') candidate = String(global.crypto.randomUUID() || '');
      } catch (_) {}
      if (!candidate || candidate === blocked || hasConsumedSession(candidate)) {
        candidate = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
          var r = Math.random() * 16 | 0;
          var v = c === 'x' ? r : (r & 0x3 | 0x8);
          return v.toString(16);
        });
      }
      if (candidate && candidate !== blocked && !hasConsumedSession(candidate)) return candidate;
    }
    return 'dh-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function prepareCommercialJourneyId() {
    var journey = readCommercialJourney();
    var priorId = journey && journey.sessionId ? String(journey.sessionId) : '';
    var finished = !!(journey && journey.journeyFinished);
    var pendingSessionId = '';
    var chargedSessionId = '';
    try { pendingSessionId = String(localStorage.getItem(PENDING_SESSION_KEY) || ''); } catch (_) {}
    try { chargedSessionId = String(localStorage.getItem(CHARGED_SESSION_KEY) || ''); } catch (_) {}

    var resumable = isResumableCommercialJourney();
    var resumableSessionId = resumable && journey && journey.sessionId ? String(journey.sessionId) : '';
    if (resumableSessionId && hasConsumedSession(resumableSessionId)) {
      resumable = false;
      resumableSessionId = '';
    }

    if (finished || !resumable) {
      // Starting a new journey after completion MUST deterministically purge
      // CHARGED + pending markers of the finished session and mint a brand-new UUID.
      if (finished || hasConsumedSession(chargedSessionId) || (!resumable && chargedSessionId && pendingSessionId !== chargedSessionId)) {
        purgeFinishedSessionMarkers(finished ? (priorId || chargedSessionId) : chargedSessionId);
        chargedSessionId = '';
        pendingSessionId = '';
      }
    }

    if (!finished && pendingSessionId && pendingSessionId === chargedSessionId &&
        !hasConsumedSession(pendingSessionId)) {
      return pendingSessionId;
    }

    var sessionId = '';
    if (resumable && chargedSessionId && !hasConsumedSession(chargedSessionId) &&
        (!resumableSessionId || resumableSessionId === chargedSessionId)) {
      sessionId = String(chargedSessionId);
    } else if (resumable && resumableSessionId) {
      sessionId = resumableSessionId;
    } else if (!finished && pendingSessionId && !hasConsumedSession(pendingSessionId)) {
      sessionId = pendingSessionId;
    } else {
      sessionId = createCommercialJourneyId(priorId);
    }
    try { localStorage.setItem(PENDING_SESSION_KEY, sessionId); } catch (_) {}
    return sessionId;
  }

  function persistPreparedJourneySession(sessionId) {
    var stableId = String(sessionId || '');
    if (!stableId) stableId = createCommercialJourneyId();
    var journey = readCommercialJourney() || {};
    var priorId = journey && journey.sessionId ? String(journey.sessionId) : '';
    var resetFromFinished = !!(journey.journeyFinished ||
      (priorId && priorId !== stableId && hasConsumedSession(priorId)) ||
      (typeof state !== 'undefined' && state && state.journeyFinished));
    if (resetFromFinished) {
      if (typeof fullResetState === 'function') {
        try { fullResetState(true); } catch (_) {}
      }
      journey = { sessionId: stableId, stage: 'splash', journeyFinished: false };
      if (typeof state !== 'undefined' && state) {
        state.stage = 'splash';
        state.journeyFinished = false;
        state.majorsResult = null;
        state.branchesResult = null;
      }
      global.__dhJourneyFinished = false;
      global.__dhHasSavedSession = false;
    } else {
      journey.sessionId = stableId;
    }
    if (typeof state !== 'undefined' && state) {
      state.sessionId = stableId;
    }
    try {
      localStorage.setItem(JOURNEY_KEY, JSON.stringify(journey));
      localStorage.setItem(PENDING_SESSION_KEY, stableId);
    } catch (_) {}
    return stableId;
  }

  function recordServerConsume(sessionUuid, quotaBody) {
    syncGateToken();
    var sid = String(sessionUuid || '').trim();
    if (sid) markConsumedSession(sid);
    var rem = Number(quotaBody && quotaBody.credits_remaining);
    if (Number.isFinite(rem) && rem >= 0) {
      SERVER_GATE.remaining = rem;
      setLocalQuota(rem);
    }
  }

  function recordConsumeFailure(sessionUuid, status, quotaExhausted) {
    syncGateToken();
    var sid = String(sessionUuid || '').trim();
    if (sid) unmarkConsumedSession(sid);
    if (quotaExhausted || Number(status) === 402) {
      SERVER_GATE.remaining = 0;
      SERVER_GATE.authorizedSessionId = '';
      setLocalQuota(0);
      try {
        if (sid && String(localStorage.getItem(CHARGED_SESSION_KEY) || '') === sid) {
          localStorage.removeItem(CHARGED_SESSION_KEY);
        }
      } catch (_) {}
    } else if (Number(status) === 403 && sid) {
      SERVER_GATE.authorizedSessionId = '';
      try {
        if (String(localStorage.getItem(CHARGED_SESSION_KEY) || '') === sid) {
          localStorage.removeItem(CHARGED_SESSION_KEY);
        }
      } catch (_) {}
    }
  }

  function isActiveStageAuthorized(sessionUuid, isFinished, targetStage) {
    if (!global.DHAuth || typeof global.DHAuth.isLoggedIn !== 'function' || !global.DHAuth.isLoggedIn()) {
      return false;
    }
    syncGateToken();
    var sid = String(sessionUuid || '').trim();
    if (!sid) return false;
    var stg = String(targetStage || '').trim();
    var isPostExplorationStage = stg === 'choice' || stg === 'results';
    if (isFinished) {
      return hasConsumedSession(sid) && isPostExplorationStage;
    }
    if (SERVER_GATE.authorizedSessionId === sid &&
        !hasConsumedSession(sid) &&
        Number.isFinite(SERVER_GATE.remaining) && SERVER_GATE.remaining > 0) {
      return true;
    }
    if (hasConsumedSession(sid) && isPostExplorationStage) {
      return true;
    }
    return false;
  }

  function isSessionConsumedLocallyOrServer(sessionUuid) {
    syncGateToken();
    var sid = String(sessionUuid || '').trim();
    if (!sid) return false;
    if (hasConsumedSession(sid)) return true;
    try {
      return String(localStorage.getItem(CHARGED_SESSION_KEY) || '') === sid;
    } catch (_) {
      return false;
    }
  }

  function knownServerRemaining() {
    syncGateToken();
    if (SERVER_GATE.remaining !== null && Number.isFinite(Number(SERVER_GATE.remaining))) {
      return Number(SERVER_GATE.remaining);
    }
    try {
      var cached = JSON.parse(localStorage.getItem(QUOTA_KEY) || 'null');
      if (cached && Number.isFinite(Number(cached.serverRemaining))) {
        return Number(cached.serverRemaining);
      }
    } catch (_) {}
    return null;
  }

  async function verifySessionAlreadyServerConsumed(sessionUuid, quotaPayload) {
    var sid = String(sessionUuid || '').trim();
    if (!sid) return false;
    if (quotaPayload && typeof quotaPayload.already_consumed === 'boolean') {
      if (quotaPayload.already_consumed) {
        SERVER_GATE.consumedSessions[sid] = true;
        return true;
      }
      try {
        if (String(localStorage.getItem(CHARGED_SESSION_KEY) || '') === sid) {
          localStorage.removeItem(CHARGED_SESSION_KEY);
        }
      } catch (_) {}
      return false;
    }
    if (SERVER_GATE.consumedSessions[sid] === true) return true;
    var localCharged = '';
    try { localCharged = String(localStorage.getItem(CHARGED_SESSION_KEY) || ''); } catch (_) {}
    if (!localCharged || localCharged !== sid) return false;
    if (global.DHAuth && typeof global.DHAuth.consumeTest === 'function') {
      try {
        var check = await global.DHAuth.consumeTest(sid);
        if (check && (check.already_consumed === true || check.consumed === 1)) {
          recordServerConsume(sid, check);
          return true;
        }
      } catch (err) {
        var st = Number(err && err.status || 0);
        var msg = text(err && err.message ? err.message : err);
        if (st === 400 || st === 402 || st === 403 || st === 409 || st === 422 || /credit|quota|remaining|uuid|session|اعتبار|سهمیه/i.test(msg)) {
          try { localStorage.removeItem(CHARGED_SESSION_KEY); } catch (_) {}
          return false;
        }
        throw err;
      }
      return false;
    }
    SERVER_GATE.consumedSessions[sid] = true;
    return true;
  }

  async function ensureCanEnterJourney(options) {
    var opts = options || {};
    var forceNew = opts.mode === 'new';
    if (!global.DHAuth || typeof global.DHAuth.isLoggedIn !== 'function' || !global.DHAuth.isLoggedIn()) {
      global.__dhInJourney = false;
      try {
        if (global.DHShell && typeof global.DHShell.renderHome === 'function' &&
            !(typeof state !== 'undefined' && state && state.stage === 'results')) {
          global.DHShell.renderHome();
        }
      } catch (_) {}
      showAuthModal('login');
      return false;
    }
    syncGateToken();
    try {
      var q = await global.DHAuth.quota();
      var remaining = Number(q && q.credits_remaining);
      if (!Number.isFinite(remaining) || remaining < 0) remaining = 0;
      SERVER_GATE.remaining = remaining;
      setLocalQuota(remaining);

      var journey = readCommercialJourney();
      var candidateSessionId = String(opts.sessionId || (journey && !journey.journeyFinished && journey.sessionId) || '');
      if (forceNew) candidateSessionId = '';

      if (remaining <= 0) {
        var alreadyConsumed = false;
        if (!forceNew && candidateSessionId) {
          alreadyConsumed = await verifySessionAlreadyServerConsumed(candidateSessionId, q);
        }
        if (!alreadyConsumed) {
          SERVER_GATE.authorizedSessionId = '';
          if (forceNew) {
            try { localStorage.removeItem(PENDING_SESSION_KEY); } catch (_) {}
          }
          try {
            var staleCharged = String(localStorage.getItem(CHARGED_SESSION_KEY) || '').trim();
            if (staleCharged && SERVER_GATE.consumedSessions[staleCharged] !== true) {
              localStorage.removeItem(CHARGED_SESSION_KEY);
            }
          } catch (_) {}
          var stayingOnResults = typeof state !== 'undefined' && state && state.stage === 'results' &&
            !!(state.majorsResult || state.branchesResult);
          if (!stayingOnResults) {
            global.__dhInJourney = false;
            try {
              if (global.DHShell && typeof global.DHShell.renderHome === 'function') {
                global.DHShell.renderHome();
              }
            } catch (_) {}
          }
          await openPurchaseModal('اعتبار سفر اکتشافی شما به پایان رسیده است. برای شروع یا ادامهٔ سفر جدید، بستهٔ اعتبار تهیه کنید.');
          return false;
        }
      }

      if (forceNew) {
        var priorFinishedId = String((journey && journey.sessionId) || '');
        purgeFinishedSessionMarkers(priorFinishedId);
      }

      var approvedId = candidateSessionId || (forceNew ? createCommercialJourneyId(journey && journey.sessionId) : prepareCommercialJourneyId());
      if (remaining > 0) {
        SERVER_GATE.authorizedSessionId = approvedId;
      }
      if (typeof opts.onAuthorized === 'function') {
        await opts.onAuthorized(approvedId, remaining);
      }
      return true;
    } catch (e) {
      var m = text(e && e.message ? e.message : e);
      if (/401|authentication/i.test(m)) {
        global.__dhInJourney = false;
        global.DHAuth.logout();
        clearLocalUser();
        showAuthModal('login');
        return false;
      }
      if (/402|403|409|insufficient|quota|credit|remaining|سهمیه|اعتبار/i.test(m)) {
        global.__dhInJourney = false;
        await openPurchaseModal('اعتبار کافی برای ورود به سفر اکتشافی وجود ندارد. لطفاً بستهٔ اعتبار تهیه کنید.');
        return false;
      }
      showModal('<h2 class="dh-commercial-title">خطا</h2><p class="dh-commercial-sub">' + escapeHtml(m) + '</p><div class="dh-commercial-actions"><button type="button" class="btn btn-primary" id="dh-error-close">باشه</button></div>');
      if (el('dh-error-close')) el('dh-error-close').onclick = closeModal;
      return false;
    }
  }

  function showFriendlyJourneyRecoveryModal(){
    showModal(
      '<h2 class="dh-commercial-title">آماده‌سازی ورود به شهر رؤیاها</h2>' +
      '<p class="dh-commercial-sub">در همگام‌سازی شروع سفر وقفهٔ کوتاهی پیش آمد. می‌توانی دوباره وارد سفر شوی یا بسته‌های اعتبار را ببینی.</p>' +
      '<div class="dh-commercial-actions">' +
        '<button type="button" class="btn btn-primary" id="dh-retry-journey">تلاش مجدد برای شروع سفر</button>' +
        '<button type="button" class="btn" id="dh-open-packs-fallback">مشاهدهٔ بسته‌های اعتبار</button>' +
        '<button type="button" class="btn" id="dh-error-close">بستن</button>' +
      '</div>'
    );
    if (el('dh-retry-journey')) {
      el('dh-retry-journey').onclick = function () {
        closeModal();
        continueAfterAuth();
      };
    }
    if (el('dh-open-packs-fallback')) {
      el('dh-open-packs-fallback').onclick = function () {
        openPurchaseModal();
      };
    }
    if (el('dh-error-close')) el('dh-error-close').onclick = closeModal;
  }

  async function continueAfterAuth(){
    if(!global.DHAuth||!global.DHAuth.isLoggedIn()){
      global.__dhInJourney = false;
      showAuthModal('login');
      return;
    }
    syncGateToken();
    var sessionId = null;
    try{
      var q = await global.DHAuth.quota();
      var remaining = Number(q && q.credits_remaining);
      if(!Number.isFinite(remaining) || remaining < 0) remaining = 0;
      SERVER_GATE.remaining = remaining;
      setLocalQuota(remaining);

      if(remaining <= 0){
        SERVER_GATE.authorizedSessionId = '';
        global.__dhInJourney = false;
        var prevFinished0 = readCommercialJourney();
        if (prevFinished0 && prevFinished0.journeyFinished) {
          purgeFinishedSessionMarkers(prevFinished0.sessionId);
        } else {
          try { localStorage.removeItem(PENDING_SESSION_KEY); } catch (_) {}
          try {
            var staleCharged0 = String(localStorage.getItem(CHARGED_SESSION_KEY) || '').trim();
            if (staleCharged0 && !hasConsumedSession(staleCharged0)) {
              localStorage.removeItem(CHARGED_SESSION_KEY);
            }
          } catch (_) {}
        }
        await openPurchaseModal('اعتبار سفر اکتشافی شما به پایان رسیده است. برای شروع سفر جدید، بستهٔ اعتبار تهیه کنید.');
        return;
      }

      if(!global.DHShell || typeof global.DHShell.startJourney !== 'function') {
        showFriendlyJourneyRecoveryModal();
        return;
      }

      // Entering or navigating City of Dreams NEVER consumes a server credit.
      // Credit consumption happens once, strictly when preparing the completed
      // journey result (analyzeMajors / analyzeBranches -> discover).
      sessionId = prepareCommercialJourneyId();
      persistPreparedJourneySession(sessionId);
      SERVER_GATE.authorizedSessionId = sessionId;
      global.__dhCommercialJourneyAuthorizedSessionId = sessionId;
      closeModal();
      await global.DHShell.startJourney();

      if (!global.DHAuth || !global.DHAuth.isLoggedIn()) {
        global.__dhInJourney = false;
        showAuthModal('login');
        return;
      }
      if (SERVER_GATE.remaining !== null && Number(SERVER_GATE.remaining) <= 0) {
        global.__dhInJourney = false;
        await openPurchaseModal('اعتبار سفر اکتشافی شما به پایان رسیده است. برای شروع سفر جدید، بستهٔ اعتبار تهیه کنید.');
        return;
      }

      var validStages = ['splash', 'realm', 'subRealm', 'narrowPath', 'introSwipe', 'swipe',
        'introStrategies', 'strategies', 'introValues', 'values', 'choice'];
      var checkAligned = function (expectedId) {
        var persistedCheck = readCommercialJourney();
        var liveId = typeof state !== 'undefined' && state && state.sessionId ? String(state.sessionId) : '';
        var storedId = persistedCheck && persistedCheck.sessionId ? String(persistedCheck.sessionId) : '';
        var stg = typeof state !== 'undefined' && state && state.stage ? String(state.stage) : '';
        return Boolean(global.__dhInJourney && validStages.indexOf(stg) >= 0 && liveId === expectedId && storedId === expectedId);
      };

      // Soft one-shot reconciliation if remaining > 0 and session/stage drifted
      if (!checkAligned(sessionId)) {
        var reconciledId = sessionId;
        if (!reconciledId || SERVER_GATE.consumedSessions[reconciledId] === true) {
          reconciledId = (global.DHQuotaEnforcement && typeof global.DHQuotaEnforcement.ensureJourneySession === 'function')
            ? String(global.DHQuotaEnforcement.ensureJourneySession() || '')
            : createCommercialJourneyId();
          if (!reconciledId) reconciledId = createCommercialJourneyId();
        }
        sessionId = reconciledId;
        SERVER_GATE.authorizedSessionId = sessionId;
        global.__dhCommercialJourneyAuthorizedSessionId = sessionId;
        if (typeof state !== 'undefined' && state) {
          state.sessionId = sessionId;
          state.journeyFinished = false;
          var curStg = String(state.stage || '');
          if (validStages.indexOf(curStg) < 0) state.stage = 'splash';
        }
        persistPreparedJourneySession(sessionId);
        global.__dhInJourney = true;
        if (typeof saveSession === 'function') {
          try { saveSession(); } catch (_) {}
        }
        try {
          if (global.DHShell && typeof global.DHShell.setActiveTab === 'function') {
            global.DHShell.setActiveTab('journey');
          }
        } catch (_) {}
        if (typeof render === 'function') render();
      }

      if (!checkAligned(sessionId)) {
        try { if (localStorage.getItem(PENDING_SESSION_KEY) === sessionId) localStorage.removeItem(PENDING_SESSION_KEY); } catch (_) {}
        global.__dhCommercialJourneyAuthorizedSessionId = '';
        if (SERVER_GATE.remaining !== null && Number(SERVER_GATE.remaining) <= 0) {
          await openPurchaseModal('اعتبار سفر اکتشافی شما به پایان رسیده است. برای شروع سفر جدید، بستهٔ اعتبار تهیه کنید.');
        } else {
          showFriendlyJourneyRecoveryModal();
        }
        return;
      }

      try { localStorage.removeItem(PENDING_SESSION_KEY); } catch (_) {}
      global.__dhCommercialJourneyStartedSessionId = sessionId;
      global.__dhCommercialJourneyAuthorizedSessionId = '';
    }catch(e){
      if(sessionId) {
        try { if(localStorage.getItem(PENDING_SESSION_KEY) === sessionId) localStorage.removeItem(PENDING_SESSION_KEY); } catch(_) {}
      }
      global.__dhCommercialJourneyAuthorizedSessionId = '';
      var m=text(e&&e.message?e.message:e);
      if(/401|authentication/i.test(m)){global.DHAuth.logout();clearLocalUser();showAuthModal('login');return;}
      if(/402|403|409|insufficient|quota|credit|remaining|سهمیه|اعتبار/i.test(m) || (SERVER_GATE.remaining !== null && Number(SERVER_GATE.remaining) <= 0)){
        await openPurchaseModal('اعتبار سفر اکتشافی شما به پایان رسیده است. برای شروع سفر جدید، بستهٔ اعتبار تهیه کنید.');
        return;
      }
      showFriendlyJourneyRecoveryModal();
    }
  }

  function doLogout(){
    SERVER_GATE={token:'',remaining:null,authorizedSessionId:'',consumedSessions:Object.create(null)};
    global.__dhInJourney=false;
    try{if(global.DHAuth)global.DHAuth.logout();}catch(_){}
    try{localStorage.removeItem('dh_auth_v1');}catch(_){}
    try{clearLocalUser();}catch(_){}
    try{localStorage.removeItem(QUOTA_KEY);}catch(_){}
    try{localStorage.removeItem('dh_local_user_v1');}catch(_){}
    try{localStorage.removeItem('dh_local_quota_v1');}catch(_){}
    try{closeModal();}catch(_){}
    try{location.reload();}catch(_){}
  }
  function isAdminUser(){try{if(global.DHAuth&&typeof global.DHAuth.isAdmin==='function'&&global.DHAuth.isAdmin())return true;var u=global.DHAuth&&global.DHAuth.getUser&&global.DHAuth.getUser();return !!(u&&(u.role==='admin'||u.role==='support'||u.is_admin===true));}catch(_){return false;}}
  function ensureAdminFeedbackPanel(){
    if(!isAdminUser())return;
    if(el('dh-admin-panel'))return;
    if(el('dh-admin-feedback'))return;
    var out=el('dh-p-out');
    if(!out||!out.parentNode)return;
    var box=document.createElement('div');
    box.id='dh-admin-feedback';
    box.style.cssText='margin:14px 0 8px;padding:14px;border-radius:14px;border:1px solid rgba(212,175,55,.3);background:#12121c;text-align:right;';
    box.innerHTML=
      '<div style="color:#f0c040;font-weight:800;margin-bottom:10px;">پنل ادمین</div>'+
      '<div style="padding:12px;border:1px solid rgba(212,175,55,.24);border-radius:12px;background:#0f0f18;margin-bottom:12px;">'+
        '<div style="color:#f0c040;font-weight:800;margin-bottom:8px;">اعطای اعتبار</div>'+
        '<label for="dh-admin-grant-user-id" style="display:block;color:#cbb98a;font-size:.8rem;margin:7px 2px 4px;">user_id (شناسه عددی کاربر)</label>'+
        '<input id="dh-admin-grant-user-id" type="number" min="1" step="1" inputmode="numeric" autocomplete="off" placeholder="مثلاً 123" style="width:100%;box-sizing:border-box;padding:11px 12px;border-radius:10px;border:1px solid #333;background:#0b0b12;color:#eee;font:inherit;">'+
        '<label for="dh-admin-grant-plan" style="display:block;color:#cbb98a;font-size:.8rem;margin:9px 2px 4px;">plan_code</label>'+
        '<input id="dh-admin-grant-plan" value="pack_3_tests" maxlength="64" autocomplete="off" style="width:100%;box-sizing:border-box;padding:11px 12px;border-radius:10px;border:1px solid #333;background:#0b0b12;color:#eee;font:inherit;direction:ltr;text-align:left;">'+
        '<label for="dh-admin-grant-reason" style="display:block;color:#cbb98a;font-size:.8rem;margin:9px 2px 4px;">دلیل (اختیاری)</label>'+
        '<input id="dh-admin-grant-reason" value="هدیه مالک" maxlength="1000" autocomplete="off" style="width:100%;box-sizing:border-box;padding:11px 12px;border-radius:10px;border:1px solid #333;background:#0b0b12;color:#eee;font:inherit;">'+
        '<div id="dh-admin-grant-msg" style="min-height:1.5em;margin-top:8px;font-size:.82rem;line-height:1.7;"></div>'+
        '<button type="button" class="btn btn-primary" id="dh-admin-grant" style="width:100%;margin-top:8px;">اعطا</button>'+
      '</div>'+
      '<div id="dh-admin-dash" style="color:#b7ad98;font-size:.84rem;line-height:1.8;margin-bottom:8px;">در حال بارگذاری…</div>'+
      '<div id="dh-admin-list" style="max-height:300px;overflow:auto;font-size:.8rem;color:#d7caa9;line-height:1.7;"></div>'+
      '<button type="button" class="btn" id="dh-admin-refresh" style="width:100%;margin-top:10px;">بروزرسانی بازخوردها</button>';
    out.parentNode.insertBefore(box,out);

    async function load(){
      if(global.__dh_admin_loading)return;
      global.__dh_admin_loading=true;
      setTimeout(function(){global.__dh_admin_loading=false;},3000);
      var dash=el('dh-admin-dash'),list=el('dh-admin-list');
      if(!global.DHAuth||!global.DHAuth.adminFeedback){
        if(dash)dash.textContent='کلاینت ادمین آماده نیست';
        return;
      }
      try{
        var d=await global.DHAuth.adminDashboard();
        var verifiedPayments=Number(d&&d.payments_verified),failedOrCanceledPayments=Number(d&&d.payments_failed_or_canceled),pendingPayments=Number(d&&d.payments_pending);if(!Number.isFinite(verifiedPayments))verifiedPayments='—';if(!Number.isFinite(failedOrCanceledPayments))failedOrCanceledPayments='—';if(!Number.isFinite(pendingPayments))pendingPayments='—';if(dash)dash.textContent='کاربران: '+(d.users_total||0)+' · بازخورد: '+(d.feedback_total||0)+' · پرداخت موفق: '+verifiedPayments+' · ناموفق/لغوشده: '+failedOrCanceledPayments+' · در انتظار: '+pendingPayments+' · اعتبارها: '+(d.entitlements_total||0);
        var rows=await global.DHAuth.adminFeedback(40);
        if(!list)return;
        if(!rows||!rows.length){
          list.textContent='هنوز بازخوردی ثبت نشده است.';
          return;
        }
        list.innerHTML=rows.map(function(r){
          var title=r.suggested_major||r.exam_code||('#'+r.id);
          var scores='رضایت: '+(r.satisfaction_score!=null?r.satisfaction_score:'—')+' · دقت: '+(r.accuracy_rating!=null?r.accuracy_rating:'—')+' · توصیه: '+(r.would_recommend?'بله':'خیر');
          var c=text(r.comments||'').replace(/\s*\|?\s*payload=.*$/,'').trim();
          var when=text(r.created_at||'').slice(0,19).replace('T',' ');
          return '<div style="border-top:1px solid rgba(255,255,255,.08);padding:9px 0;"><div style="color:#f0c040;font-weight:700;">'+escapeHtml(title)+'</div><div>'+escapeHtml(scores)+'</div><div style="color:#8f845f;font-size:.74rem;">'+escapeHtml(when)+'</div>'+(c?'<div style="margin-top:4px;color:#cbb98a;">'+escapeHtml(c.slice(0,220))+'</div>':'')+'</div>';
        }).join('');
      }catch(e){
        if(dash)dash.textContent=text(e&&e.message?e.message:e)||'خطا در بارگذاری پنل ادمین';
        if(list)list.textContent='';
      }
    }

    var grant=el('dh-admin-grant');
    if(grant)grant.onclick=async function(){
      if(global.__dh_admin_grant_loading)return;
      var userInput=el('dh-admin-grant-user-id');
      var planInput=el('dh-admin-grant-plan');
      var reasonInput=el('dh-admin-grant-reason');
      var msg=el('dh-admin-grant-msg');
      var userId=digits((userInput&&userInput.value)||'').replace(/\\D/g,'');
      var plan=text((planInput&&planInput.value)||'').trim()||'pack_3_tests';
      var reason=text((reasonInput&&reasonInput.value)||'').trim()||'هدیه مالک';
      if(!/^\\d+$/.test(userId)||Number(userId)<=0){
        if(msg){msg.style.color='#ff8787';msg.textContent='شناسه کاربر باید یک عدد صحیح مثبت باشد.';}
        if(userInput)userInput.focus();
        return;
      }
      global.__dh_admin_grant_loading=true;
      if(msg){msg.style.color='#b7ad98';msg.textContent='';}
      setBusy(grant,'در حال اعطا…','اعطا',true);
      try{
        if(!global.DHAuth||typeof global.DHAuth.adminGrantCredits!=='function')throw new Error('کلاینت اعطای اعتبار آماده نیست.');
        var result=await global.DHAuth.adminGrantCredits(Number(userId),plan,reason);
        var granted=Number(result&&result.credits_granted||0);
        var target=Number(result&&result.user_id||userId);
        if(msg){
          msg.style.color='#9fe3a2';
          msg.textContent=(granted>0?granted+' اعتبار به کاربر '+target+' اضافه شد.':'اعطای اعتبار با موفقیت ثبت شد.');
        }
        if(global.DHAuth&&typeof global.DHAuth.quota==='function'){
          try{await global.DHAuth.quota();}catch(_){}
        }
        global.__dh_admin_loading=false;
        await load();
      }catch(e){
        if(msg){
          msg.style.color='#ff8787';
          msg.textContent=text(e&&e.message?e.message:e)||'اعطای اعتبار ناموفق بود.';
        }
      }finally{
        global.__dh_admin_grant_loading=false;
        setBusy(grant,'','اعطا',false);
      }
    };

    var btn=el('dh-admin-refresh');
    if(btn)btn.onclick=function(){load();};
    load();
  }
  function installButtonHooks(){function patch(){
    document.querySelectorAll('#dh-start-journey,#dh-continue-journey,#dh-p-journey,#dh-tabbar button[data-tab="journey"]').forEach(function(b){
      if(b.__dhCommercialHooked)return;b.__dhCommercialHooked=true;
      b.onclick=function(e){
        if(e){e.preventDefault();e.stopPropagation();}
        // Every entry uses the commercial authentication and server-charge path.
        continueAfterAuth();
      };
    });
    var buy=el('dh-p-buy');
    if(buy&&!buy.__dhCommercialHooked){buy.__dhCommercialHooked=true;buy.onclick=function(e){if(e)e.preventDefault();openPurchaseModal();};}
    var out=el('dh-p-out');if(out){out.onclick=function(e){if(e)e.preventDefault();doLogout();};
    }
    ensureAdminFeedbackPanel();
  }
  patch();
  var _obsT=null;
  new MutationObserver(function(){if(_obsT)return;_obsT=setTimeout(function(){_obsT=null;try{patch();}catch(_){}},500);}).observe(document.body,{childList:true,subtree:true});
  }

  function syncServerQuota(done){
    var now=Date.now();
    if(global.__dh_quota_last && (now-global.__dh_quota_last)<15000){if(done)done(null);return;}
    if(global.__dh_quota_busy){if(done)done(null);return;}
    if(!global.DHAuth||!global.DHAuth.isLoggedIn||!global.DHAuth.isLoggedIn()){if(done)done(null);return;}
    global.__dh_quota_busy=true;
    global.__dh_quota_last=now;
    global.DHAuth.quota().then(function(d){
      global.__dh_quota_busy=false;
      syncGateToken();
      var r=Number(d&&d.credits_remaining);
      if(!isFinite(r)||r<0)r=0;
      SERVER_GATE.remaining=r;
      try{
        var current={};
        try{current=JSON.parse(localStorage.getItem(QUOTA_KEY)||'{}')||{};}catch(_){}
        setLocalQuota({
          used:Number(current.used)||0,
          premium:!!current.premium,
          serverRemaining:r,
          remaining:r
        });
      }catch(_){}
      // Quota synchronization must never repaint the active shell/profile implicitly.
      // Rendering Profile here caused a visible profile transition during payment handoff.
      try{global.dispatchEvent(new CustomEvent('dh-quota-updated',{detail:{credits_remaining:r}}));}catch(_){}
      if(done)done(r);
    }).catch(function(){global.__dh_quota_busy=false;if(done)done(null);});
  }

  var publicApi={
    showAuth:showAuthModal,
    showPurchase:openPurchaseModal,
    showInvite:openInviteModal,
    startServerAuthorizedJourney:continueAfterAuth,
    ensureCanEnterJourney:ensureCanEnterJourney,
    isActiveStageAuthorized:isActiveStageAuthorized,
    isSessionConsumedLocallyOrServer:isSessionConsumedLocallyOrServer,
    purgeFinishedSessionMarkers:purgeFinishedSessionMarkers,
    recordServerConsume:recordServerConsume,
    recordConsumeFailure:recordConsumeFailure,
    logout:doLogout,
    syncQuota:syncServerQuota
  };
  function boot(){
    global.DHCommercialUI=publicApi;
    try{if(handlePaymentHop())return;}catch(_){}
    try{installButtonHooks();}catch(_){}
    try{handlePaymentReturn();}catch(_){}
    try{syncServerQuota();}catch(_){}
    setTimeout(function(){try{syncServerQuota();}catch(_){}},2000);
  }
  if (!global.DHCommercialUI) global.DHCommercialUI=publicApi;
  global.__dhCommercialUIReady = true;
  window.addEventListener('dh-open-purchase',function(){try{openPurchaseModal();}catch(e){console.error(e);}});
  window.addEventListener('dh-open-invite',function(){try{openInviteModal();}catch(e){console.error(e);}});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
})(window);