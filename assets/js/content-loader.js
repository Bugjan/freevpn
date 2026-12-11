/* 內容載入器：載入 data/*.json → 寬鬆驗證/正規化 → 失敗時退回 localStorage 上次成功版本。
   任一檔案失敗都不會拋出，只會在 result.errors 記錄；呼叫端依此決定是否使用靜態備援內容。 */
(function (root) {
  'use strict';
  var NS = (root.FreeVPN = root.FreeVPN || {});
  var SUPPORTED_VERSION = 1;
  var FILES = { site: 'site.json', notices: 'notices.json', nodes: 'nodes.json', clients: 'clients.json', modules: 'modules.json', faq: 'faq.json', history: 'history.json' };
  var LS = 'fvcms:v1:';
  var THEMES = ['green', 'purple', 'indigo', 'blue', 'teal', 'amber', 'rose', 'slate'];

  function S(v, max) { return typeof v === 'string' ? v.trim().slice(0, max || 5000) : ''; }
  function B(v, d) { return typeof v === 'boolean' ? v : d; }
  function N(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
  function E(v, list, d) { return list.indexOf(v) >= 0 ? v : d; }
  function T(v) { return typeof v === 'string' && !isNaN(Date.parse(v)) ? v : null; }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function keep(list) { return list.filter(function (x) { return x && typeof x.id === 'string' && x.id; }); }

  var normalizers = {
    site: function (d) {
      d = obj(d);
      return { siteName: S(d.siteName, 80), navTitle: S(d.navTitle, 100), navGuideLabel: S(d.navGuideLabel, 40), heroTitle: S(d.heroTitle, 100),
        heroText: S(d.heroText, 600), guideButtonText: S(d.guideButtonText, 100), contactEmail: S(d.contactEmail, 120), footerText: S(d.footerText, 160) };
    },
    notices: function (d) {
      return { notices: keep(arr(obj(d).notices).map(function (n) { n = obj(n); return {
        id: S(n.id, 64), title: S(n.title, 160), content: S(n.content, 6000), type: E(n.type, ['normal', 'info', 'warning', 'urgent'], 'normal'),
        status: E(n.status, ['draft', 'published', 'withdrawn'], 'draft'), pinned: B(n.pinned, false), publishedAt: T(n.publishedAt),
        displayFrom: T(n.displayFrom), displayUntil: T(n.displayUntil), updatedAt: T(n.updatedAt) }; })) };
    },
    nodes: function (d) {
      return { groups: keep(arr(obj(d).groups).map(function (g) { g = obj(g); return {
        id: S(g.id, 64), name: S(g.name, 120), navLabel: S(g.navLabel, 40), anchor: S(g.anchor, 40), theme: E(g.theme, THEMES, 'green'), icon: S(g.icon, 12) || '🧩',
        linkIcon: S(g.linkIcon, 12), description: S(g.description, 600), tip: S(g.tip, 800), warning: S(g.warning, 800),
        status: E(g.status, ['normal', 'unstable', 'maintenance', 'suspended', 'unknown'], 'unknown'), statusNote: S(g.statusNote, 400), statusUpdatedAt: T(g.statusUpdatedAt),
        enabled: B(g.enabled, true), visible: B(g.visible, true), order: N(g.order, 0),
        links: keep(arr(g.links).map(function (l) { l = obj(l); return { id: S(l.id, 64), name: S(l.name, 120), clients: S(l.clients, 300), url: S(l.url, 2048), enabled: B(l.enabled, true), order: N(l.order, 0) }; })) }; })) };
    },
    clients: function (d) {
      d = obj(d);
      return {
        groups: keep(arr(d.groups).map(function (g) { g = obj(g); return { id: S(g.id, 64), title: S(g.title, 120), enabled: B(g.enabled, true), order: N(g.order, 0) }; })),
        clients: keep(arr(d.clients).map(function (c) { c = obj(c); return {
          id: S(c.id, 64), name: S(c.name, 120), description: S(c.description, 200), groupId: S(c.groupId, 64),
          platforms: arr(c.platforms).map(function (p) { return S(p, 30); }).filter(Boolean).slice(0, 8),
          downloads: arr(c.downloads).map(function (x) { x = obj(x); return { label: S(x.label, 60), url: S(x.url, 2048) }; }).filter(function (x) { return x.label && x.url; }).slice(0, 8),
          body: S(c.body, 1000), notice: S(c.notice, 600), icon: S(c.icon, 12), image: S(c.image, 2048), enabled: B(c.enabled, true), order: N(c.order, 0) }; })) };
    },
    modules: function (d) {
      return { modules: keep(arr(obj(d).modules).map(function (m) { m = obj(m); return {
        id: S(m.id, 64), type: S(m.type, 40), title: S(m.title, 120), enabled: B(m.enabled, true), position: N(m.position, 0), anchor: S(m.anchor, 40),
        navLabel: S(m.navLabel, 40), theme: E(m.theme, THEMES, 'indigo'), icon: S(m.icon, 12), config: obj(m.config) }; })) };
    },
    faq: function (d) {
      return { items: keep(arr(obj(d).items).map(function (q) { q = obj(q); return { id: S(q.id, 64), question: S(q.question, 300), answer: S(q.answer, 4000), order: N(q.order, 0), enabled: B(q.enabled, true) }; })) };
    },
    history: function (d) {
      return { events: keep(arr(obj(d).events).map(function (e) { e = obj(e); return {
        id: S(e.id, 64), date: S(e.date, 10), type: E(e.type, ['info', 'maintenance', 'incident', 'change', 'resolved'], 'info'), title: S(e.title, 160), description: S(e.description, 1500), enabled: B(e.enabled, true) }; })) };
    }
  };

  function readCache(name) { try { var s = root.localStorage.getItem(LS + name); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  function writeCache(name, raw) { try { root.localStorage.setItem(LS + name, JSON.stringify(raw)); } catch (e) { /* 隱私模式等：忽略 */ } }

  function fetchJson(url) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 8000) : null;
    return fetch(url, { cache: 'no-cache', credentials: 'omit', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (j) { if (timer) clearTimeout(timer); return j; }, function (e) { if (timer) clearTimeout(timer); throw e; });
  }

  function loadOne(name, base) {
    return fetchJson(base + FILES[name]).then(function (raw) {
      if (!raw || typeof raw !== 'object') throw new Error('格式錯誤');
      if (typeof raw.version === 'number' && raw.version > SUPPORTED_VERSION) console.warn('[cms] ' + name + ' 版本較新：' + raw.version);
      var value = normalizers[name](raw);
      writeCache(name, raw);
      return { name: name, value: value, stale: false };
    }).catch(function (err) {
      var cached = readCache(name);
      if (cached) { try { return { name: name, value: normalizers[name](cached), stale: true, error: String(err && err.message || err) }; } catch (e) { /* fallthrough */ } }
      return { name: name, value: null, error: String(err && err.message || err) };
    });
  }

  /** load() → Promise<{data:{site,...}, errors:{name:msg}, stale:{name:true}}>，永不 reject。 */
  function load(base) {
    base = base || root.FREEVPN_DATA_BASE || 'data/';
    return Promise.all(Object.keys(FILES).map(function (n) { return loadOne(n, base); })).then(function (rs) {
      var out = { data: {}, errors: {}, stale: {} };
      rs.forEach(function (r) { out.data[r.name] = r.value; if (r.error) out.errors[r.name] = r.error; if (r.stale) out.stale[r.name] = true; });
      return out;
    });
  }

  NS.loader = { load: load, normalizers: normalizers, THEMES: THEMES };
})(window);
