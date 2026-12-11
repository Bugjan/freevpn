/* 模組渲染器：依 modules.json 的 position 順序渲染前台模組。
   新增「既有類型」的模組實例只需在後台建立設定；新增「全新類型」才需要 register() 一個 renderer。
   所有內容都以 createElement/textContent 建 DOM，不使用 innerHTML；Markdown 走 safe-markdown.js。
   DOM 與 class 刻意與原 index.html 一致。 */
(function (root) {
  'use strict';
  var NS = (root.FreeVPN = root.FreeVPN || {});
  var MD = NS.markdown;
  var FALLBACK = { fallback: true };      // renderer 回傳此值 = 該模組所需資料缺失，改用靜態備援區塊
  var LINK = 'text-blue-600 hover:text-blue-800 underline underline-offset-2';
  var MD_BASE = { p: '', ul: 'list-disc list-inside space-y-1 pl-1', ol: 'list-decimal list-inside space-y-1 pl-1', a: LINK, h: 'font-semibold', code: 'font-mono text-sm bg-white/70 border rounded px-1' };
  var STATUS = {
    normal: ['正常', 'bg-green-100 text-green-800', 'bg-green-50 border-green-200 text-green-800'],
    unstable: ['不穩定', 'bg-yellow-100 text-yellow-800', 'bg-yellow-50 border-yellow-300 text-yellow-800'],
    maintenance: ['維護中', 'bg-blue-100 text-blue-800', 'bg-blue-50 border-blue-200 text-blue-800'],
    suspended: ['暫停服務', 'bg-red-100 text-red-800', 'bg-red-50 border-red-300 text-red-800']
  };
  var NOTICE = {
    normal: ['公告', 'bg-gray-50 border-gray-200 text-gray-800', 'bg-gray-200 text-gray-700'],
    info: ['通知', 'bg-blue-50 border-blue-200 text-blue-900', 'bg-blue-200 text-blue-800'],
    warning: ['警告', 'bg-yellow-50 border-yellow-300 text-yellow-900', 'bg-yellow-200 text-yellow-900'],
    urgent: ['緊急', 'bg-red-50 border-red-400 text-red-900 ring-1 ring-red-300', 'bg-red-600 text-white']
  };
  var HIST = { info: '資訊', maintenance: '維護', incident: '事故', change: '變更', resolved: '已恢復' };

  function h(tag, cls, kids) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    (kids || []).forEach(function (k) { if (k == null || k === false) return; e.appendChild(typeof k === 'string' ? document.createTextNode(k) : k); });
    return e;
  }
  function byOrder(a, b) { return (a.order - b.order) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtDate(iso) { var d = new Date(iso); return isNaN(d) ? '' : d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function heading(icon, title, c) {
    return h('div', 'flex items-center gap-3', [icon ? h('span', 'text-3xl', [icon]) : null, h('h2', 'text-2xl font-bold text-' + c + '-700', [title])]);
  }
  function section(c, anchor, extra) {
    var s = h('section', 'anchor-target card-section bg-white rounded-3xl shadow-lg p-6 sm:p-8 ' + (extra || 'space-y-6') + ' border border-' + c + '-100');
    if (anchor) s.id = anchor;
    return s;
  }
  function find(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }

  /* ---- 公告 ---- */
  function isNoticeActive(n, now) {
    if (n.status !== 'published') return false;
    var t = now == null ? Date.now() : now;
    if (n.displayFrom && Date.parse(n.displayFrom) > t) return false;
    if (n.displayUntil && Date.parse(n.displayUntil) <= t) return false;
    return true;
  }
  function renderNoticeItem(n) {
    var t = NOTICE[n.type] || NOTICE.normal;
    var date = fmtDate(n.publishedAt || n.updatedAt);
    return h('article', 'rounded-2xl border p-4 space-y-1.5 ' + t[1], [
      h('div', 'flex flex-wrap items-center gap-2', [
        h('span', 'text-xs font-semibold px-2 py-0.5 rounded-full ' + t[2], [t[0]]),
        n.pinned ? h('span', '', ['📌']) : null,
        h('h3', 'font-semibold', [n.title])
      ]),
      h('div', 'text-sm leading-relaxed space-y-2', [MD.render(n.content, MD_BASE)]),
      date ? h('p', 'text-xs opacity-60', [date]) : null
    ]);
  }
  function noticeList(m, d) {
    if (!d.notices) return FALLBACK;
    var cfg = m.config, max = Math.min(Math.max(parseInt(cfg.max, 10) || 5, 1), 20), now = Date.now();
    var list = d.notices.notices.filter(function (n) { return isNoticeActive(n, now); }).sort(function (a, b) {
      return (b.pinned - a.pinned) || (Date.parse(b.publishedAt || b.updatedAt || 0) - Date.parse(a.publishedAt || a.updatedAt || 0));
    }).slice(0, max);
    if (!list.length && cfg.hideWhenEmpty !== false) return null;
    var s = section(m.theme, m.anchor, 'space-y-4');
    s.appendChild(heading(m.icon, m.title, m.theme));
    s.appendChild(h('div', 'space-y-3', list.length ? list.map(renderNoticeItem) : [h('p', 'text-gray-500 text-sm', ['目前沒有公告。'])]));
    return s;
  }

  /* ---- 客戶端 ---- */
  function clientItem(c) {
    var more = c.downloads.length > 0 || !!c.notice;
    var nameKids = [];
    var img = c.image ? MD.safeUrl(c.image) : '';
    if (img && !/^mailto:/i.test(img)) { var im = h('img', 'inline-block w-5 h-5 rounded mr-1.5 align-text-bottom'); im.src = img; im.alt = ''; im.loading = 'lazy'; nameKids.push(im); }
    if (c.icon) nameKids.push(c.icon + ' ');
    nameKids.push(c.name);
    if (c.description) { nameKids.push(' '); nameKids.push(h('span', 'text-gray-500 font-normal', ['（' + c.description + '）'])); }
    var li = h('li', 'bg-white rounded-xl p-3 shadow-sm', [h('div', 'font-medium' + (more ? ' mb-1.5' : ''), nameKids)]);
    if (c.platforms.length) li.appendChild(h('div', 'flex flex-wrap gap-1.5 mb-1.5', c.platforms.map(function (p) {
      return h('span', 'text-xs bg-indigo-50 text-indigo-700 border border-indigo-100 rounded-full px-2 py-0.5', [p]); })));
    if (c.body) li.appendChild(MD.render(c.body, Object.assign({}, MD_BASE, { p: 'text-gray-700' + (more ? ' mb-2' : '') })));
    if (c.downloads.length) {
      var links = [];
      c.downloads.forEach(function (x) {
        var u = MD.safeUrl(x.url); if (!u || /^mailto:/i.test(u)) return;
        var a = h('a', LINK, [x.label]); a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer'; links.push(a);
      });
      if (links.length) li.appendChild(h('div', 'flex flex-wrap gap-2', links));
    }
    if (c.notice) li.appendChild(h('p', 'text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2 leading-relaxed', [c.notice]));
    return li;
  }
  function clientList(m, d) {
    if (!d.clients) return FALLBACK;
    var cfg = m.config, c = m.theme;
    var s = section(c, m.anchor);
    s.appendChild(heading(m.icon, m.title, c));
    if (cfg.description) s.appendChild(h('p', 'text-gray-700', [String(cfg.description)]));
    if (cfg.tip) s.appendChild(h('p', 'text-sm text-gray-500 bg-gray-50 border border-gray-200 rounded-xl p-3 leading-relaxed', [String(cfg.tip)]));
    var cards = d.clients.groups.filter(function (g) { return g.enabled; }).sort(byOrder).map(function (g) {
      var items = d.clients.clients.filter(function (x) { return x.enabled && x.groupId === g.id; }).sort(byOrder);
      if (!items.length) return null;
      return h('div', 'bg-' + c + '-50/60 rounded-2xl p-5 space-y-3 border border-' + c + '-100', [
        h('h3', 'font-semibold text-' + c + '-700 flex items-center gap-2', [g.title]),
        h('ul', 'space-y-3 text-gray-800 text-sm', items.map(clientItem))
      ]);
    });
    s.appendChild(h('div', 'grid sm:grid-cols-2 gap-5', cards));
    return s;
  }

  /* ---- 節點組 ---- */
  function subRow(link, c, icon) {
    var label = (icon ? icon + ' ' : '') + link.name + (link.clients ? '（' + link.clients + '）' : '');
    var input = h('input', 'flex-1 border rounded-lg px-3 py-2 text-gray-800 text-sm bg-white');
    input.type = 'text'; input.id = link.id; input.readOnly = true; input.value = link.url;
    var btn = h('button', 'copy-btn bg-' + c + '-500 hover:bg-' + c + '-600 text-white px-4 py-2 rounded-lg text-sm shadow', ['複製']);
    btn.type = 'button'; btn.setAttribute('data-copy-for', link.id);
    return h('div', 'sub-row bg-' + c + '-50/60 border border-' + c + '-100 rounded-xl p-4', [
      h('label', 'font-semibold text-' + c + '-700 text-sm block mb-2', [label]),
      h('div', 'flex flex-col sm:flex-row items-stretch sm:items-center gap-2', [input, btn])
    ]);
  }
  function nodeGroup(m, d) {
    if (!d.nodes) return FALLBACK;
    var g = find(d.nodes.groups, m.config.groupId);
    if (!g || !g.visible) return null;
    var c = g.theme, st = STATUS[g.status];
    var s = section(c, g.anchor);
    var head = heading(g.icon, g.name, c);
    if (st) {
      var badge = h('span', 'ml-auto text-xs font-medium px-2.5 py-1 rounded-full ' + st[1], [st[0]]);
      if (g.statusUpdatedAt) badge.title = '狀態更新時間：' + fmtDate(g.statusUpdatedAt);
      head.appendChild(badge);
    }
    s.appendChild(head);
    if (g.description) s.appendChild(h('p', 'text-gray-700', [g.description]));
    if (g.tip) s.appendChild(h('p', 'text-sm text-gray-500 bg-gray-50 border border-gray-200 rounded-xl p-3 leading-relaxed', [g.tip]));
    if (g.statusNote) {
      var when = g.statusUpdatedAt && st ? fmtDate(g.statusUpdatedAt) : '';
      s.appendChild(h('div', 'border rounded-xl p-3 text-sm leading-relaxed ' + (st ? st[2] : 'bg-gray-50 border-gray-200 text-gray-700'),
        [g.statusNote, when ? h('span', 'block text-xs opacity-70 mt-1', ['狀態更新時間：' + when]) : null]));
    }
    if (!g.enabled) {
      s.appendChild(h('div', 'bg-gray-50 border border-gray-200 text-gray-600 rounded-xl p-3 text-sm', ['此節點組目前已停用，暫不提供訂閱連結。']));
      return s;
    }
    var links = g.links.filter(function (l) { return l.enabled; }).sort(byOrder).map(function (l) { return subRow(l, c, g.linkIcon); });
    s.appendChild(h('div', 'space-y-4', links));
    if (g.warning) s.appendChild(h('div', 'bg-yellow-50 border border-yellow-300 text-yellow-800 p-3 rounded-xl text-sm leading-relaxed', [g.warning]));
    return s;
  }

  /* ---- FAQ / 服務歷史 / 自訂文字 ---- */
  function faq(m, d) {
    if (!d.faq) return FALLBACK;
    var items = d.faq.items.filter(function (q) { return q.enabled; }).sort(byOrder);
    if (!items.length) return null;
    var c = m.theme, s = section(c, m.anchor, 'space-y-4');
    s.appendChild(heading(m.icon, m.title, c));
    if (m.config.description) s.appendChild(h('p', 'text-gray-700', [String(m.config.description)]));
    s.appendChild(h('div', 'space-y-3', items.map(function (q) {
      return h('details', 'bg-' + c + '-50/60 border border-' + c + '-100 rounded-xl p-4', [
        h('summary', 'font-medium cursor-pointer text-' + c + '-700', [q.question]),
        h('div', 'mt-2 text-gray-700 text-sm leading-relaxed space-y-2', [MD.render(q.answer, MD_BASE)])]);
    })));
    return s;
  }
  function history(m, d) {
    if (!d.history) return FALLBACK;
    var limit = Math.min(Math.max(parseInt(m.config.limit, 10) || 10, 1), 50);
    var ev = d.history.events.filter(function (e) { return e.enabled; }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; }).slice(0, limit);
    if (!ev.length) return null;
    var c = m.theme, s = section(c, m.anchor, 'space-y-4');
    s.appendChild(heading(m.icon, m.title, c));
    if (m.config.description) s.appendChild(h('p', 'text-gray-700', [String(m.config.description)]));
    s.appendChild(h('ol', 'space-y-4 border-l-2 border-' + c + '-100 pl-4', ev.map(function (e) {
      return h('li', '', [
        h('div', 'text-xs text-gray-500 flex items-center gap-2', [e.date, h('span', 'px-2 py-0.5 rounded-full bg-gray-100 text-gray-700', [HIST[e.type] || HIST.info])]),
        h('div', 'font-medium text-gray-800', [e.title]),
        e.description ? h('p', 'text-sm text-gray-600 leading-relaxed', [e.description]) : null]);
    })));
    return s;
  }
  var BOX = { info: ['bg-blue-50 border border-blue-200 text-blue-900', 'border-blue-200'], warning: ['bg-yellow-50 border border-yellow-300 text-yellow-900', 'border-yellow-300'], danger: ['bg-red-50 border border-red-300 text-red-900', 'border-red-300'] };
  function customText(m) {
    var style = m.config.style, md = String(m.config.markdown || '');
    if (BOX[style]) {
      var s = h('section', BOX[style][0] + ' p-6 rounded-2xl space-y-2 leading-relaxed shadow-sm');
      if (m.anchor) s.id = m.anchor;
      if (m.title) s.appendChild(h('p', 'font-bold flex items-center gap-2 text-base', [(m.icon ? m.icon + ' ' : '') + m.title]));
      s.appendChild(MD.render(md, Object.assign({}, MD_BASE, { codeOnlyP: 'bg-white/70 border ' + BOX[style][1] + ' rounded-lg px-3 py-2 inline-block font-mono text-sm' })));
      return s;
    }
    var c = m.theme, card = section(c, m.anchor, 'space-y-3');
    if (m.title) card.appendChild(heading(m.icon, m.title, c));
    card.appendChild(h('div', 'text-gray-700 leading-relaxed space-y-2', [MD.render(md, Object.assign({}, MD_BASE, { codeOnlyP: 'bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 inline-block font-mono text-sm' }))]));
    return card;
  }

  var registry = { 'notice-list': noticeList, 'client-list': clientList, 'node-group': nodeGroup, faq: faq, 'service-history': history, 'custom-text': customText };
  function register(type, fn) { registry[type] = fn; }   // 開發全新模組類型時使用

  /* ---- 網站設定 ---- */
  function applySite(site) {
    if (!site) return;
    function set(id, v) { var e = document.getElementById(id); if (e && v) e.textContent = v; }
    if (site.siteName) document.title = site.siteName;
    set('navTitle', site.navTitle); set('navGuide', site.navGuideLabel); set('heroTitle', site.heroTitle); set('heroText', site.heroText);
    set('heroGuide', site.guideButtonText); set('footerText', site.footerText);
    var mail = document.getElementById('footerMail'), box = document.getElementById('footerContact');
    if (mail && box) {
      if (!site.contactEmail) { box.style.display = 'none'; }
      else if (/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(site.contactEmail)) { mail.textContent = site.contactEmail; mail.setAttribute('href', 'mailto:' + site.contactEmail); }
    }
  }

  /* ---- 主渲染 ---- */
  function render(content, rootEl, navEl) {
    var d = content.data, mods = d.modules && d.modules.modules;
    if (!mods || !mods.length) return { state: 'fallback' };            // modules.json 缺失/為空：保留靜態備援
    var statics = {};
    Array.prototype.forEach.call(rootEl.querySelectorAll('[data-fallback-for]'), function (e) { statics[e.getAttribute('data-fallback-for')] = e; });
    var frag = document.createDocumentFragment(), shown = [], partial = false;
    mods.slice().sort(function (a, b) { return (a.position - b.position) || (a.id < b.id ? -1 : 1); }).forEach(function (m) {
      if (!m.enabled) return;
      var fn = registry[m.type];
      if (!fn) { console.warn('[cms] 未知模組類型：' + m.type); return; }
      var el;
      try { el = fn(m, d); } catch (e) { console.error('[cms] 模組渲染失敗：' + m.id, e); el = FALLBACK; }
      if (el === FALLBACK) { partial = true; el = statics[m.id] || null; }
      if (el) { frag.appendChild(el); shown.push(m); }
    });
    while (rootEl.firstChild) rootEl.removeChild(rootEl.firstChild);
    rootEl.appendChild(frag);
    if (navEl) renderNav(navEl, shown, d);
    return { state: partial ? 'partial' : 'ready' };
  }
  function renderNav(navEl, shown, d) {
    var links = [];
    shown.forEach(function (m) {
      var label = m.navLabel, anchor = m.anchor, c = m.theme;
      if (m.type === 'node-group' && d.nodes) { var g = find(d.nodes.groups, m.config.groupId); if (g) { label = g.navLabel; anchor = g.anchor; c = g.theme; } }
      if (!label || !anchor) return;
      var a = h('a', 'px-3 py-1.5 rounded-lg text-' + c + '-700 hover:bg-' + c + '-50 transition', [label]);
      a.setAttribute('href', '#' + anchor); a.setAttribute('data-i18n', ''); links.push(a);
    });
    if (!links.length) return;                                           // 沒有可用導覽項目：保留 HTML 內建導覽
    while (navEl.firstChild) navEl.removeChild(navEl.firstChild);
    links.forEach(function (a) { navEl.appendChild(a); });
  }

  NS.renderer = { render: render, register: register, applySite: applySite, renderNoticeItem: renderNoticeItem, isNoticeActive: isNoticeActive, registry: registry, FALLBACK: FALLBACK };
})(window);
