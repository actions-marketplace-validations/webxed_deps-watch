/* deps-watch site i18n: EN (source) / RU / ZH.
   The dictionary is provided by the generated i18n.js as window.__DW_I18N. */
(function () {
  'use strict';
  var SUPPORTED = ['en', 'ru', 'zh'];
  var qlang = '';
  try { qlang = new URLSearchParams(location.search).get('lang') || ''; } catch (e) {}
  var stored = '';
  try { stored = localStorage.getItem('dw_lang') || ''; } catch (e) {}
  var nav = String(navigator.language || navigator.userLanguage || 'en').toLowerCase();
  var auto = nav.indexOf('ru') === 0 ? 'ru' : (nav.indexOf('zh') === 0 ? 'zh' : 'en');
  var lang = SUPPORTED.indexOf(qlang) >= 0 ? qlang : (SUPPORTED.indexOf(stored) >= 0 ? stored : auto);
  if (SUPPORTED.indexOf(qlang) >= 0) { try { localStorage.setItem('dw_lang', qlang); } catch (e) {} }
  window.__dwLang = lang;
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;

  var data = window.__DW_I18N || {};
  var pack = data[lang] || null;
  var exact = (pack && pack.exact) || {};
  var rules = ((pack && pack.rules) || []).map(function (r) { return [new RegExp(r[0], 'i'), r[1]]; });

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function tr(s) {
    if (typeof s !== 'string') return s;
    if (has(exact, s)) return exact[s];
    for (var i = 0; i < rules.length; i++) {
      if (rules[i][0].test(s)) return s.replace(rules[i][0], rules[i][1]);
    }
    return s;
  }
  window.__dwTr = tr;

  function translateTextNode(node) {
    var v = node.nodeValue;
    if (!v || v.length < 2) return;
    var lead = (v.match(/^\s+/) || [''])[0];
    var trail = (v.match(/\s+$/) || [''])[0];
    var end = v.length - trail.length;
    if (end <= lead.length) return;
    var core = v.slice(lead.length, end);
    var norm = core.replace(/\s+/g, ' ').trim();
    var out = tr(norm);
    if (out !== norm) node.nodeValue = lead + out + trail;
  }

  function translateAttrs(root) {
    if (!root || !root.querySelectorAll) return;
    var els = root.querySelectorAll('[placeholder],[aria-label],[title]');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      ['placeholder', 'aria-label', 'title'].forEach(function (a) {
        var v = el.getAttribute(a);
        if (!v) return;
        var t = tr(v.trim());
        if (t !== v.trim()) el.setAttribute(a, t);
      });
    }
  }

  function walk(root) {
    if (!root) return;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var n;
    while ((n = w.nextNode())) {
      var p = n.parentElement;
      if (p && p.closest && p.closest('script,style,noscript,code,pre')) continue;
      translateTextNode(n);
    }
  }

  function applyAll() {
    if (lang === 'en') return;
    walk(document.body);
    translateAttrs(document);
  }

  if (lang !== 'en') {
    var title = document.title;
    if (title) document.title = tr(title);
    var md = document.querySelector('meta[name="description"]');
    if (md) md.content = tr(md.content);
    applyAll();
    var queued = false;
    var mo = new MutationObserver(function () {
      if (queued) return;
      queued = true;
      setTimeout(function () { queued = false; applyAll(); }, 20);
    });
    if (document.body) mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  var FLAGS = {
    en: '<svg class="flag" viewBox="0 0 20 14" aria-hidden="true"><rect width="20" height="14" fill="#012169"/><path d="M0 0L20 14M20 0L0 14" stroke="#fff" stroke-width="3.4"/><path d="M0 0L20 14M20 0L0 14" stroke="#c8102e" stroke-width="1.4"/><path d="M10 0V14M0 7H20" stroke="#fff" stroke-width="4.4"/><path d="M10 0V14M0 7H20" stroke="#c8102e" stroke-width="2.4"/></svg>',
    ru: '<svg class="flag" viewBox="0 0 20 14" aria-hidden="true"><rect width="20" height="14" fill="#fff"/><rect y="4.67" width="20" height="4.66" fill="#0039a6"/><rect y="9.33" width="20" height="4.67" fill="#d52b1e"/></svg>',
    zh: '<svg class="flag" viewBox="0 0 20 14" aria-hidden="true"><rect width="20" height="14" fill="#de2910"/><polygon points="3.4,1.5 4.3,3.6 6.6,3.8 4.85,5.4 5.35,7.65 3.4,6.35 1.45,7.65 1.95,5.4 0.2,3.8 2.5,3.6" fill="#ffde00"/><circle cx="6.4" cy="2.6" r=".45" fill="#ffde00"/><circle cx="7.3" cy="4.1" r=".45" fill="#ffde00"/><circle cx="7.2" cy="5.8" r=".45" fill="#ffde00"/><circle cx="6.2" cy="7.1" r=".45" fill="#ffde00"/></svg>'
  };
  var LANG_NAMES = { en: 'English', ru: 'Русский', zh: '中文' };

  function addStyle() {
    var st = document.createElement('style');
    st.textContent =
      '.lang-switch{display:inline-flex;align-items:center;gap:3px;margin-left:8px;vertical-align:middle;}' +
      '.lang-switch button{display:inline-flex;align-items:center;gap:4px;background:#101a12;border:1px solid #405436;color:#a9bea0;font:10px Consolas,monospace;padding:3px 5px;cursor:pointer;letter-spacing:.02em;}' +
      '.lang-switch .flag{display:block;width:14px;height:10px;flex:0 0 auto;border-radius:1px;overflow:hidden;box-shadow:0 0 0 .5px rgba(255,255,255,.25);}' +
      '.lang-switch button.on{border-color:#d4a83f;color:#ffe29a;background:#1b2a17;}' +
      '.lang-switch button:hover{border-color:#d4a83f;color:#fff2c2;}' +
      '.lang-switch .lsep{color:#5d7657;font-size:10px;}';
    document.head.appendChild(st);
  }

  function addSwitcher() {
    if (document.querySelector('.lang-switch')) return;
    addStyle();
    var host = document.querySelector('.topnav') || document.querySelector('nav.nav') || document.querySelector('header');
    if (!host) return;
    var span = document.createElement('span');
    span.className = 'lang-switch';
    span.setAttribute('role', 'group');
    span.setAttribute('aria-label', 'Language / Язык / 语言');
    var labels = { en: 'EN', ru: 'RU', zh: '中文' };
    SUPPORTED.forEach(function (l) {
      if (l === 'zh') { var sep = document.createElement('span'); sep.className = 'lsep'; sep.textContent = '·'; span.appendChild(sep); }
      var b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = FLAGS[l] + labels[l];
      b.title = LANG_NAMES[l];
      b.setAttribute('aria-label', LANG_NAMES[l]);
      if (l === lang) { b.className = 'on'; b.setAttribute('aria-pressed', 'true'); }
      b.addEventListener('click', function () {
        try { localStorage.setItem('dw_lang', l); } catch (e) {}
        try {
          var u = new URL(location.href);
          if (l === 'en') u.searchParams.delete('lang'); else u.searchParams.set('lang', l);
          history.replaceState(history.state, '', u.pathname + u.search + u.hash);
        } catch (e) {}
        location.reload();
      });
      span.appendChild(b);
    });
    host.appendChild(span);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addSwitcher);
  else addSwitcher();
})();
