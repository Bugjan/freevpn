/* freevpn CMS 管理後台。所有 DOM 都用 createElement/textContent 建立（不使用 innerHTML）。
   這裡的「權限」只影響介面顯示；真正的登入驗證、角色檢查、CSRF 與資料驗證全部在 Worker 伺服器端執行。 */
(function () {
  'use strict';
  if (window.top !== window.self) { document.documentElement.textContent = ''; return; }   // 防點擊劫持（meta CSP 不支援 frame-ancestors）
  var API = ((window.CMS_CONFIG || {}).apiBase || '').replace(/\/$/, '');
  var app = document.getElementById('app');
  var S = { user: null, csrf: null, res: {}, view: 'dashboard' };

  /* ================= 小工具 ================= */
  var BOOL = { checked: 1, disabled: 1, selected: 1, readOnly: 1, hidden: 1 };
  function h(tag, props) {
    var e = document.createElement(tag), kids = Array.prototype.slice.call(arguments, 2);
    Object.keys(props || {}).forEach(function (k) {
      var v = props[k];
      if (v == null || v === false) return;
      if (k === 'class') e.className = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else if (k === 'value') e.value = v;
      else if (BOOL[k]) e[k] = !!v;
      else e.setAttribute(k, v === true ? '' : v);
    });
    (function add(list) { list.forEach(function (c) { if (c == null || c === false) return; if (Array.isArray(c)) return add(c); e.appendChild(c.nodeType ? c : document.createTextNode(String(c))); }); })(kids);
    return e;
  }
  var rid = function (p) { return p + '-' + Math.random().toString(36).slice(2, 8); };
  var clone = function (x) { return JSON.parse(JSON.stringify(x)); };
  var pad = function (n) { return String(n).padStart(2, '0'); };
  function fmt(iso) { var d = new Date(iso); return !iso || isNaN(d) ? '—' : d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function toLocalInput(iso) { var d = new Date(iso); return !iso || isNaN(d) ? '' : d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  var fromLocalInput = function (v) { return v ? new Date(v).toISOString() : null; };
  var getPath = function (o, p) { return p.split('.').reduce(function (a, k) { return a == null ? a : a[k]; }, o); };
  function setPath(o, p, v) { var ks = p.split('.'); ks.slice(0, -1).forEach(function (k) { o = o[k] = o[k] || {}; }); o[ks[ks.length - 1]] = v; }
  var label = function (opts, v) { var f = opts.filter(function (o) { return o[0] === v; })[0]; return f ? f[1] : v; };

  var THEMES = [['green', '綠'], ['purple', '紫'], ['indigo', '靛'], ['blue', '藍'], ['teal', '青'], ['amber', '琥珀'], ['rose', '玫瑰'], ['slate', '灰']];
  var N_TYPES = [['normal', '普通公告'], ['info', '一般通知'], ['warning', '警告'], ['urgent', '緊急通知']];
  var N_STATUS = [['draft', '草稿 Draft'], ['published', '已發布 Published'], ['withdrawn', '已撤回 Withdrawn']];
  var NODE_STATUS = [['unknown', '未知（前台不顯示狀態標籤）'], ['normal', '正常 normal'], ['unstable', '不穩定 unstable'], ['maintenance', '維護中 maintenance'], ['suspended', '暫停服務 suspended']];
  var H_TYPES = [['info', '資訊'], ['maintenance', '維護'], ['incident', '事故'], ['change', '變更'], ['resolved', '已恢復']];
  var M_TYPES = [['notice-list', '公告列表'], ['client-list', '客戶端列表'], ['node-group', '節點組'], ['faq', 'FAQ'], ['service-history', '服務歷史記錄'], ['custom-text', '自訂文字內容']];
  var BADGE = { normal: 'b-ok', published: 'b-ok', unstable: 'b-warn', warning: 'b-warn', maintenance: 'b-info', info: 'b-info', suspended: 'b-bad', urgent: 'b-bad', withdrawn: 'b-bad', draft: '', unknown: '' };

  /* ================= API ================= */
  function ApiError(status, code, message, data) { this.status = status; this.code = code; this.message = message; this.data = data; }
  async function api(method, path, body) {
    var headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (S.csrf && method !== 'GET') headers['X-CSRF-Token'] = S.csrf;
    var r;
    try { r = await fetch(API + path, { method: method, headers: headers, credentials: 'include', cache: 'no-store', body: body === undefined ? undefined : JSON.stringify(body) }); }
    catch (e) { throw new ApiError(0, 'network', '無法連線到 API，請檢查網路或 config.js 的 apiBase'); }
    var data = null; try { data = await r.json(); } catch (e) { /* 非 JSON */ }
    if (!r.ok) {
      if (r.status === 401 && S.user && path !== '/api/auth/login') { S.user = null; S.csrf = null; renderLogin('登入已過期，請重新登入'); }
      var msg = (data && data.message) || ('錯誤 ' + r.status);
      if (r.status === 429 && r.headers.get('Retry-After')) msg += '（約 ' + Math.ceil(r.headers.get('Retry-After') / 60) + ' 分鐘後再試）';
      throw new ApiError(r.status, data && data.error, msg, data);
    }
    return data;
  }

  /* ================= Toast / Dialog ================= */
  var toastBox = h('div', { class: 'toasts' });
  document.body.appendChild(toastBox);
  function toast(msg, kind, link) {
    var t = h('div', { class: 'toast ' + (kind || '') }, msg, link ? [' ', h('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, '查看 commit')] : null);
    toastBox.appendChild(t); setTimeout(function () { t.remove(); }, kind === 'bad' ? 7000 : 4500);
  }
  /** 開啟對話框。opts: title, body(node), buttons[{label,cls,onClick(btn),grow}]。回傳 {el, close, setError} */
  function dialog(opts) {
    var dlg = h('dialog', {});
    var err = h('div', { class: 'err', hidden: true });
    var foot = h('div', { class: 'df' });
    var api_ = { el: dlg, close: function () { dlg.close(); dlg.remove(); }, setError: function (e) {
      err.textContent = '';
      var det = e && e.data && e.data.details;
      err.appendChild(document.createTextNode((e && e.message) || String(e)));
      if (det && det.length) err.appendChild(h('ul', {}, det.map(function (d) { return h('li', {}, d); })));
      err.hidden = false; dlg.querySelector('.db').scrollTop = 0;
    } };
    (opts.buttons || []).forEach(function (b) {
      var btn = h('button', { type: 'button', class: 'btn ' + (b.cls || '') + (b.grow ? ' grow' : '') }, b.label);
      btn.addEventListener('click', function () { b.onClick(btn, api_); });
      foot.appendChild(btn);
    });
    dlg.append(h('div', { class: 'dh' }, opts.title), h('div', { class: 'db' }, err, opts.body), foot);
    dlg.addEventListener('cancel', function (e) { e.preventDefault(); api_.close(); });
    document.body.appendChild(dlg); dlg.showModal();
    return api_;
  }
  function confirmBox(message, o) {
    o = o || {};
    return new Promise(function (resolve) {
      var d = dialog({ title: o.title || '請確認', body: message.nodeType ? message : h('p', {}, message), buttons: [
        { label: '取消', onClick: function () { d.close(); resolve(false); } },
        { label: o.ok || '確定', cls: o.danger ? 'danger solid' : 'primary', onClick: function () { d.close(); resolve(true); } }
      ] });
    });
  }

  /* ================= 表單產生器 =================
     欄位：{key(可用 a.b), label, type: text|textarea|select|check|number|datetime|tags|list, options, hint, mono, rows, max, itemFields, newRow, orderKey} */
  function buildForm(fields, values, orig) {
    var root = h('div', { class: 'form' }), readers = [];
    fields.forEach(function (f) {
      var v = getPath(values || {}, f.key), id = rid('f'), el, wrap = h('div', { class: 'field' + (f.mono ? ' mono' : '') + (f.type === 'check' ? ' check' : '') });
      var lab = h('label', { for: id }, f.label), hint = f.hint ? h('div', { class: 'hint' }, f.hint) : null;
      if (f.type === 'textarea') { el = h('textarea', { id: id, rows: f.rows || 4, maxlength: f.max }); el.value = v == null ? '' : v; }
      else if (f.type === 'select') el = h('select', { id: id }, f.options().map(function (o) { return h('option', { value: o[0], selected: o[0] === v }, o[1]); }));
      else if (f.type === 'check') el = h('input', { id: id, type: 'checkbox', checked: v == null ? !!f.def : v });
      else if (f.type === 'number') el = h('input', { id: id, type: 'number', step: 1, value: v == null ? (f.def == null ? 0 : f.def) : v });
      else if (f.type === 'datetime') el = h('input', { id: id, type: 'datetime-local', value: toLocalInput(v) });
      else if (f.type === 'tags') el = h('input', { id: id, type: 'text', value: (v || []).join(', ') });
      else if (f.type === 'list') { var L = buildList(f, v || []); el = L.node; readers.push([f, L.read]); }
      else el = h('input', { id: id, type: 'text', value: v == null ? '' : v, maxlength: f.max, placeholder: f.ph, readOnly: f.readonly });
      if (f.type === 'check') wrap.append(el, lab); else wrap.append(lab, el);
      if (hint) wrap.appendChild(hint);
      root.appendChild(wrap);
      if (f.type !== 'list') readers.push([f, function () {
        if (f.type === 'check') return el.checked;
        if (f.type === 'number') return el.value === '' ? 0 : parseInt(el.value, 10);
        if (f.type === 'datetime') return fromLocalInput(el.value);
        if (f.type === 'tags') return el.value.split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean);
        return f.type === 'select' ? el.value : el.value.trim();
      }]);
    });
    return { node: root, read: function () {
      var out = clone(orig || {});
      readers.forEach(function (r) { if (!r[0].readonly) setPath(out, r[0].key, r[1]()); });
      return out;
    } };
  }
  function buildList(f, items) {
    var box = h('div', { class: 'list-edit' }), rows = h('div', { class: 'list-rows' });
    function addRow(item) {
      var form = buildForm(f.itemFields, item, item);
      var row = h('div', { class: 'list-row' });
      row._form = form;
      row.append(form.node, h('div', { class: 'row-tools' },
        h('button', { type: 'button', class: 'btn sm', title: '上移', onclick: function () { if (row.previousElementSibling) rows.insertBefore(row, row.previousElementSibling); } }, '↑'),
        h('button', { type: 'button', class: 'btn sm', title: '下移', onclick: function () { if (row.nextElementSibling) rows.insertBefore(row.nextElementSibling, row); } }, '↓'),
        h('button', { type: 'button', class: 'btn sm danger', onclick: function () { row.remove(); } }, '移除')));
      rows.appendChild(row);
    }
    items.forEach(addRow);
    box.append(rows, h('div', {}, h('button', { type: 'button', class: 'btn sm', onclick: function () { addRow(f.newRow()); } }, '＋ ' + (f.addLabel || '新增'))));
    return { node: box, read: function () {
      return Array.prototype.map.call(rows.children, function (row, i) { var o = row._form.read(); if (f.orderKey) o[f.orderKey] = (i + 1) * 10; return o; });
    } };
  }

  /** 編輯對話框：儲存 / 取消 / 刪除（刪除前確認）；錯誤顯示在對話框內。 */
  function editDialog(o) {
    var form = buildForm(o.fields, o.values, o.values);
    var body = h('div', {}, o.notice ? h('div', { class: 'warnbox' }, o.notice) : null, form.node);
    var pv = null;
    if (o.preview) {
      pv = makePreview();
      body.appendChild(pv.node);
    }
    var buttons = [];
    if (o.onDelete) buttons.push({ label: '刪除', cls: 'danger grow', onClick: async function (btn, d) {
      if (!(await confirmBox('確定要刪除「' + o.name + '」嗎？\n這會提交一個 commit 到 GitHub；之後仍可從 GitHub 版本歷史找回。', { danger: true, ok: '刪除' }))) return;
      btn.disabled = true;
      try { await o.onDelete(); d.close(); } catch (e) { d.setError(e); btn.disabled = false; }
    } });
    if (o.preview) buttons.push({ label: '預覽', onClick: function () { pv.show(o.preview(form.read())); } });
    buttons.push({ label: '取消', onClick: function (b, d) { d.close(); } });
    buttons.push({ label: '儲存', cls: 'primary', onClick: async function (btn, d) {
      btn.disabled = true;
      try {
        var vals = form.read();
        if (o.confirmBefore && !(await o.confirmBefore(vals))) { btn.disabled = false; return; }
        await o.submit(vals); d.close();
      } catch (e) { d.setError(e); btn.disabled = false; }
    } });
    dialog({ title: o.title, body: body, buttons: buttons });
  }
  /** 預覽：sandbox iframe（不同源）載入 preview.html，以 postMessage 傳資料 */
  function makePreview() {
    var frame = h('iframe', { class: 'pv', sandbox: 'allow-scripts', src: 'preview.html', hidden: true, title: '預覽' }), ready = false, pending = null;
    window.addEventListener('message', function (e) {
      if (e.source !== frame.contentWindow || !e.data) return;
      if (e.data.type === 'preview-ready') { ready = true; if (pending) frame.contentWindow.postMessage(pending, '*'); }
      if (e.data.type === 'preview-height') frame.style.height = Math.min(Math.max(e.data.h + 8, 80), 600) + 'px';
    });
    return { node: frame, show: function (payload) { frame.hidden = false; pending = payload; if (ready) frame.contentWindow.postMessage(payload, '*'); } };
  }

  /* ================= 資料狀態 ================= */
  var LISTS = { notices: ['notices'], nodes: ['groups'], clients: ['groups', 'clients'], modules: ['modules'], faq: ['items'], history: ['events'] };
  function emptyDoc(r) {
    if (r === 'site') return { version: 1, updatedAt: null, siteName: '', navTitle: '', navGuideLabel: '', heroTitle: '', heroText: '', guideButtonText: '', contactEmail: '', footerText: '' };
    var d = { version: 1, updatedAt: null }; (LISTS[r] || []).forEach(function (k) { d[k] = []; }); return d;
  }
  function docOf(r) { var d = (S.res[r] || {}).data; if (!d) return emptyDoc(r); (LISTS[r] || []).forEach(function (k) { if (!Array.isArray(d[k])) d[k] = []; }); return d; }
  async function loadContent() { S.res = (await api('GET', '/api/content')).resources; }
  async function commit(changes, summary) {
    var body = { summary: summary, changes: changes.map(function (c) { return { resource: c.resource, baseSha: (S.res[c.resource] || {}).sha || null, data: c.data }; }) };
    try {
      var r = await api('POST', '/api/save', body);
      if (r.noop) { toast('沒有任何變更，未建立 commit'); return r; }
      Object.keys(r.resources).forEach(function (k) { S.res[k] = { data: r.resources[k].data, sha: r.resources[k].sha }; });
      toast('✅ 已儲存並提交到 GitHub，前台約 1–2 分鐘後更新', 'ok', r.commit.url);
      return r;
    } catch (e) {
      if (e.code === 'conflict') { try { await loadContent(); } catch (x) { /* ignore */ } renderMain(); toast('內容已被其他人修改，已重新載入最新版本，請重新操作', 'bad'); }
      else if (e.code !== 'validation') toast('❌ ' + e.message, 'bad');
      throw e;
    }
  }
  var byOrder = function (k) { return function (a, b) { return (a[k] - b[k]) || (a.id < b.id ? -1 : 1); }; };
  function noticeState(n, now) {
    if (n.status !== 'published') return ['未發布', ''];
    if (n.displayFrom && Date.parse(n.displayFrom) > now) return ['排程中', 'b-info'];
    if (n.displayUntil && Date.parse(n.displayUntil) <= now) return ['已過期', 'b-warn'];
    return ['顯示中', 'b-ok'];
  }
  var badge = function (text, cls) { return h('span', { class: 'badge ' + (cls || '') }, text); };

  /* ================= 通用「清單 + 編輯」 ================= */
  function openItemEditor(cfg, item, rerender) {
    var isNew = !item, orig = item ? clone(item) : cfg.create();
    editDialog({
      title: (isNew ? '新增' : '編輯') + cfg.itemName, fields: cfg.fields(orig), values: orig, notice: cfg.notice, name: cfg.label(orig) || cfg.itemName,
      preview: cfg.preview, confirmBefore: cfg.confirmBefore ? function (v) { return cfg.confirmBefore(orig, v); } : null,
      submit: async function (vals) {
        var d = clone(docOf(cfg.resource)), list = d[cfg.key], i = list.findIndex(function (x) { return x.id === orig.id; });
        if (i >= 0) list[i] = vals; else list.push(vals);
        await commit([{ resource: cfg.resource, data: d }], (isNew ? '新增' : '編輯') + cfg.itemName + '：' + cfg.label(vals));
        rerender();
      },
      onDelete: isNew ? null : async function () {
        var d = clone(docOf(cfg.resource)); d[cfg.key] = d[cfg.key].filter(function (x) { return x.id !== orig.id; });
        await commit([{ resource: cfg.resource, data: d }], '刪除' + cfg.itemName + '：' + cfg.label(orig));
        rerender();
      }
    });
  }
  async function patchItem(cfg, item, patch, summary, rerender) {
    var d = clone(docOf(cfg.resource)), t = d[cfg.key].find(function (x) { return x.id === item.id; });
    Object.assign(t, patch);
    try { await commit([{ resource: cfg.resource, data: d }], summary); rerender(); } catch (e) { /* commit 已顯示錯誤 */ }
  }
  async function moveItem(cfg, item, dir, rerender) {
    var d = clone(docOf(cfg.resource)), list = d[cfg.key].slice().sort(byOrder(cfg.orderKey)), i = list.findIndex(function (x) { return x.id === item.id; }), j = i + dir;
    if (j < 0 || j >= list.length) return;
    var t = list[i]; list[i] = list[j]; list[j] = t;
    list.forEach(function (x, n) { x[cfg.orderKey] = (n + 1) * 10; });
    d[cfg.key] = list;
    try { await commit([{ resource: cfg.resource, data: d }], '調整' + cfg.itemName + '順序：' + cfg.label(item)); rerender(); } catch (e) { /* 已提示 */ }
  }
  /** cfg: heading,itemName,resource,key,orderKey,cols[{h,r}],fields,create,label,sort,rowActions(item,rerender),notice,preview,confirmBefore */
  function listSection(cfg, rerender) {
    var items = (docOf(cfg.resource)[cfg.key] || []).slice().sort(cfg.sort || byOrder(cfg.orderKey));
    var head = h('div', { class: 'bar' }, h('span', { class: 'sec-title' }, cfg.heading), h('button', { class: 'btn primary', type: 'button', onclick: function () { openItemEditor(cfg, null, rerender); } }, '＋ 新增' + cfg.itemName));
    var body;
    if (!items.length) body = h('div', { class: 'empty' }, '目前沒有資料');
    else body = h('table', {}, h('thead', {}, h('tr', {}, cfg.cols.map(function (c) { return h('th', {}, c.h); }), h('th', {}))),
      h('tbody', {}, items.map(function (it, idx) {
        return h('tr', {}, cfg.cols.map(function (c) { return h('td', {}, c.r(it)); }), h('td', { class: 'act' },
          cfg.rowActions ? cfg.rowActions(it, rerender) : null,
          cfg.orderKey ? [h('button', { class: 'btn sm', type: 'button', title: '上移', disabled: idx === 0, onclick: function () { moveItem(cfg, it, -1, rerender); } }, '↑'), ' ',
            h('button', { class: 'btn sm', type: 'button', title: '下移', disabled: idx === items.length - 1, onclick: function () { moveItem(cfg, it, 1, rerender); } }, '↓'), ' '] : null,
          h('button', { class: 'btn sm', type: 'button', onclick: function () { openItemEditor(cfg, it, rerender); } }, '編輯')));
      })));
    return h('div', { class: 'card' }, head, body);
  }
var pageHead = function (t, sub) {
  var f = document.createDocumentFragment();
  f.append(h('h2', {}, t), h('p', { class: 'sub' }, sub));
  return f;
};

  /* ================= 各頁設定 ================= */
  var yesNo = function (v) { return badge(v ? '是' : '否', v ? 'b-ok' : ''); };
  var T = function (key, label, o) { return Object.assign({ key: key, label: label, type: 'text' }, o); };

  var noticeCfg = {
    heading: '公告列表', itemName: '公告', resource: 'notices', key: 'notices', label: function (x) { return x.title; },
    notice: '公告（含草稿與已撤回）存放在公開儲存庫的 data/notices.json，任何人都能讀取，請勿在草稿中放不可公開的內容。顯示期限由「訪客的瀏覽器依時間判斷」，並非伺服器定時發布。',
    create: function () { return { id: rid('n'), title: '', content: '', type: 'normal', status: 'draft', pinned: false, displayFrom: null, displayUntil: null }; },
    sort: function (a, b) { return (b.pinned - a.pinned) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')); },
    fields: function () { return [T('title', '標題', { max: 120 }), T('content', '內容（支援簡單 Markdown：**粗體**、- 清單、[文字](https://網址)）', { type: 'textarea', rows: 6, max: 5000 }),
      T('type', '公告類型', { type: 'select', options: function () { return N_TYPES; } }), T('status', '狀態', { type: 'select', options: function () { return N_STATUS; } }),
      T('pinned', '置頂', { type: 'check' }), T('displayFrom', '開始顯示時間（空白 = 立即）', { type: 'datetime' }), T('displayUntil', '結束顯示時間（空白 = 不結束）', { type: 'datetime' })]; },
    preview: function (v) { return { kind: 'notice', notice: Object.assign({}, v, { publishedAt: v.publishedAt || new Date().toISOString() }) }; },
    cols: [
      { h: '標題', r: function (n) { return [n.pinned ? '📌 ' : '', n.title]; } },
      { h: '類型', r: function (n) { return badge(label(N_TYPES, n.type), BADGE[n.type]); } },
      { h: '狀態', r: function (n) { return badge(n.status, BADGE[n.status]); } },
      { h: '顯示期間', r: function (n) { return h('span', { class: 'small' }, (n.displayFrom ? fmt(n.displayFrom) : '立即') + ' → ' + (n.displayUntil ? fmt(n.displayUntil) : '不限')); } },
      { h: '前台', r: function (n) { var s = noticeState(n, Date.now()); return badge(s[0], s[1]); } },
      { h: '最後修改', r: function (n) { return h('span', { class: 'small' }, fmt(n.updatedAt)); } }],
    rowActions: function (n, rr) {
      return [n.status === 'published'
        ? h('button', { class: 'btn sm', type: 'button', onclick: function () { patchItem(noticeCfg, n, { status: 'withdrawn' }, '撤回公告：' + n.title, rr); } }, '撤回')
        : h('button', { class: 'btn sm primary', type: 'button', onclick: function () { patchItem(noticeCfg, n, { status: 'published' }, '發布公告：' + n.title, rr); } }, '發布'), ' ',
        h('button', { class: 'btn sm', type: 'button', onclick: function () { patchItem(noticeCfg, n, { pinned: !n.pinned }, (n.pinned ? '取消置頂：' : '置頂公告：') + n.title, rr); } }, n.pinned ? '取消置頂' : '置頂'), ' '];
    }
  };

  /** 訂閱網址改動前後差異（找出共同前後綴，只標示變動的中段） */
  function diffNode(a, b) {
    var i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
    var j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    var pre = a.slice(0, i), suf = a.slice(a.length - j);
    return [h('div', { class: 'diff' }, '舊：', pre, h('del', {}, a.slice(i, a.length - j)), suf), h('div', { class: 'diff' }, '新：', pre, h('ins', {}, b.slice(i, b.length - j)), suf)];
  }
  function confirmUrlChanges(orig, vals) {
    var before = {}; (orig.links || []).forEach(function (l) { before[l.id] = l; });
    var after = {}; (vals.links || []).forEach(function (l) { after[l.id] = l; });
    var rows = [];
    Object.keys(after).forEach(function (id) {
      if (!before[id]) rows.push(h('div', {}, h('b', {}, '新增連結：' + after[id].name), h('div', { class: 'diff' }, h('ins', {}, after[id].url))));
      else if (before[id].url !== after[id].url) rows.push(h('div', {}, h('b', {}, '修改網址：' + after[id].name), diffNode(before[id].url, after[id].url)));
    });
    Object.keys(before).forEach(function (id) { if (!after[id]) rows.push(h('div', {}, h('b', {}, '刪除連結：' + before[id].name), h('div', { class: 'diff' }, h('del', {}, before[id].url)))); });
    if (!rows.length) return Promise.resolve(true);
    return confirmBox(h('div', {}, h('p', {}, '以下訂閱連結將被變更，請確認無誤（錯誤的網址會讓使用者無法連線）：'), rows), { title: '確認訂閱連結變更', ok: '確認並儲存' });
  }
  var nodeCfg = {
    heading: '節點組', itemName: '節點組', resource: 'nodes', key: 'groups', orderKey: 'order', label: function (x) { return x.name; },
    notice: '節點狀態由管理員手動維護，系統不會自動探測節點是否在線。「未知」不會在前台顯示狀態標籤。',
    create: function () { return { id: rid('group'), name: '', navLabel: '', anchor: rid('sub'), theme: 'blue', icon: '🧩', linkIcon: '🚀', description: '', tip: '', warning: '', status: 'unknown', statusNote: '', enabled: true, visible: true, order: 1000, links: [] }; },
    confirmBefore: confirmUrlChanges,
    fields: function () { return [
      T('name', '節點組名稱', { max: 80 }), T('description', '描述', { type: 'textarea', rows: 2, max: 300 }),
      T('status', '節點狀態（手動）', { type: 'select', options: function () { return NODE_STATUS; } }), T('statusNote', '狀態說明（顯示在前台）', { type: 'textarea', rows: 2, max: 300 }),
      T('enabled', '啟用（取消 = 前台仍顯示標題與說明，但隱藏所有訂閱連結）', { type: 'check' }), T('visible', '在前台顯示（取消 = 前台完全隱藏此節點組）', { type: 'check' }),
      { key: 'links', label: '訂閱連結（各線路格式可以不同，請依實際格式填寫）', type: 'list', orderKey: 'order', addLabel: '新增訂閱連結', newRow: function () { return { id: rid('link'), name: '', clients: '', url: '', enabled: true, order: 1000 }; },
        itemFields: [T('name', '顯示名稱', { max: 80 }), T('clients', '適用客戶端（選填）', { max: 200 }), T('url', '訂閱網址（https://…）', { mono: true, max: 2048 }), T('enabled', '啟用', { type: 'check' })] },
      T('navLabel', '導覽列文字', { max: 30 }), T('anchor', '頁面錨點（小寫英數與 -）', { max: 40 }), T('theme', '配色', { type: 'select', options: function () { return THEMES; } }),
      T('icon', '標題圖示', { max: 8 }), T('linkIcon', '連結前圖示', { max: 8 }), T('tip', '提示框文字（選填）', { type: 'textarea', rows: 2, max: 500 }), T('warning', '底部警示框文字（選填）', { type: 'textarea', rows: 2, max: 500 }),
      T('order', '顯示順序（小的在前）', { type: 'number' })]; },
    cols: [
      { h: '名稱', r: function (g) { return g.name; } },
      { h: '狀態', r: function (g) { return badge(label(NODE_STATUS, g.status).split(' ')[0], BADGE[g.status]); } },
      { h: '啟用', r: function (g) { return yesNo(g.enabled); } }, { h: '前台顯示', r: function (g) { return yesNo(g.visible); } },
      { h: '連結', r: function (g) { return g.links.filter(function (l) { return l.enabled; }).length + ' / ' + g.links.length; } },
      { h: '狀態更新', r: function (g) { return h('span', { class: 'small' }, g.statusUpdatedAt ? fmt(g.statusUpdatedAt) : '—'); } }]
  };

  var clientGroupCfg = {
    heading: '平台群組（前台的分類卡片標題）', itemName: '平台群組', resource: 'clients', key: 'groups', orderKey: 'order', label: function (x) { return x.title; },
    create: function () { return { id: rid('plat'), title: '', enabled: true, order: 1000 }; },
    fields: function () { return [T('title', '群組標題（例：💻 Android / Windows）', { max: 80 }), T('enabled', '啟用', { type: 'check' }), T('order', '顯示順序', { type: 'number' })]; },
    cols: [{ h: '標題', r: function (g) { return g.title; } }, { h: '啟用', r: function (g) { return yesNo(g.enabled); } }]
  };
  var clientCfg = {
    heading: '客戶端', itemName: '客戶端', resource: 'clients', key: 'clients', orderKey: 'order', label: function (x) { return x.name; },
    create: function () { var g = docOf('clients').groups[0]; return { id: rid('client'), name: '', description: '', groupId: g ? g.id : '', platforms: [], downloads: [], body: '', notice: '', icon: '', image: '', enabled: true, order: 1000 }; },
    fields: function () { return [
      T('name', '名稱', { max: 80 }), T('description', '描述（顯示在名稱後的括號內）', { max: 120 }),
      T('groupId', '支援平台（所屬卡片）', { type: 'select', options: function () { return docOf('clients').groups.map(function (g) { return [g.id, g.title]; }); } }),
      T('platforms', '平台標籤（選填，逗號分隔，例：Android, Windows）', { type: 'tags' }),
      { key: 'downloads', label: '下載網址', type: 'list', orderKey: null, addLabel: '新增下載連結', newRow: function () { return { label: '', url: '' }; }, itemFields: [T('label', '連結文字', { max: 60 }), T('url', '網址（https://…）', { mono: true, max: 2048 })] },
      T('body', '說明文字（選填，可用 [文字](https://…) 放連結）', { type: 'textarea', rows: 3, max: 600 }), T('notice', '警示文字（選填）', { type: 'textarea', rows: 2, max: 400 }),
      T('icon', '圖示（emoji，選填）', { max: 8 }), T('image', '圖片（https 網址或 files/xxx.png，選填）', { mono: true, max: 2048 }),
      T('enabled', '啟用', { type: 'check' }), T('order', '顯示順序', { type: 'number' })]; },
    cols: [{ h: '名稱', r: function (c) { return c.name; } }, { h: '平台', r: function (c) { var g = docOf('clients').groups.find(function (x) { return x.id === c.groupId; }); return g ? g.title : '—'; } },
      { h: '下載', r: function (c) { return String(c.downloads.length); } }, { h: '啟用', r: function (c) { return yesNo(c.enabled); } }]
  };

  var faqCfg = {
    heading: 'FAQ 列表', itemName: 'FAQ', resource: 'faq', key: 'items', orderKey: 'order', label: function (x) { return x.question; },
    create: function () { return { id: rid('faq'), question: '', answer: '', order: 1000, enabled: true }; },
    fields: function () { return [T('question', '問題', { max: 200 }), T('answer', '答案（支援簡單 Markdown）', { type: 'textarea', rows: 6, max: 3000 }), T('enabled', '啟用', { type: 'check' }), T('order', '顯示順序', { type: 'number' })]; },
    cols: [{ h: '問題', r: function (q) { return q.question; } }, { h: '啟用', r: function (q) { return yesNo(q.enabled); } }]
  };
  var histCfg = {
    heading: '服務歷史記錄', itemName: '歷史記錄', resource: 'history', key: 'events', label: function (x) { return x.title; },
    create: function () { return { id: rid('ev'), date: new Date().toISOString().slice(0, 10), type: 'info', title: '', description: '', enabled: true }; },
    sort: function (a, b) { return a.date < b.date ? 1 : -1; },
    fields: function () { return [T('date', '日期（YYYY-MM-DD）', { max: 10 }), T('type', '類型', { type: 'select', options: function () { return H_TYPES; } }), T('title', '標題', { max: 120 }), T('description', '說明', { type: 'textarea', rows: 3, max: 1000 }), T('enabled', '啟用', { type: 'check' })]; },
    cols: [{ h: '日期', r: function (e) { return e.date; } }, { h: '類型', r: function (e) { return badge(label(H_TYPES, e.type), BADGE[e.type]); } }, { h: '標題', r: function (e) { return e.title; } }, { h: '啟用', r: function (e) { return yesNo(e.enabled); } }]
  };

  /* ---- 模組 ---- */
  var CFG_FIELDS = {
    'notice-list': [T('config.max', '最多顯示幾則（1–20）', { type: 'number', def: 5 }), T('config.hideWhenEmpty', '沒有公告時隱藏整個模組', { type: 'check', def: true })],
    'client-list': [T('config.description', '說明文字', { type: 'textarea', rows: 2, max: 300 }), T('config.tip', '提示框文字', { type: 'textarea', rows: 3, max: 500 })],
    'node-group': [T('config.groupId', '顯示哪個節點組', { type: 'select', options: function () { return docOf('nodes').groups.map(function (g) { return [g.id, g.name]; }); } })],
    faq: [T('config.description', '說明文字', { type: 'textarea', rows: 2, max: 300 })],
    'service-history': [T('config.limit', '最多顯示幾筆（1–50）', { type: 'number', def: 10 }), T('config.description', '說明文字', { type: 'textarea', rows: 2, max: 300 })],
    'custom-text': [T('config.style', '樣式', { type: 'select', options: function () { return [['card', '一般卡片'], ['info', '藍色提示框'], ['warning', '黃色警示框（同「建議收藏本站官方入口」）'], ['danger', '紅色警告框']]; } }),
      T('config.markdown', '內容（簡單 Markdown：段落、- 清單、**粗體**、`code`、[文字](https://…)）', { type: 'textarea', rows: 8, max: 5000 })]
  };
  var moduleCfg = {
    heading: '前台模組（依顯示順序由上到下）', itemName: '模組', resource: 'modules', key: 'modules', orderKey: 'position', label: function (x) { return x.title || x.id; },
    create: function () { return null; },   // 新增流程另外處理（先選類型）
    fields: function (m) {
      var common = m.type === 'node-group'
        ? [T('title', '標題（取自節點組名稱，自動同步）', { readonly: true })]
        : [T('title', '標題', { max: 80 }), T('icon', '圖示（emoji）', { max: 8 }), T('theme', '配色', { type: 'select', options: function () { return THEMES; } }),
           T('anchor', '頁面錨點（選填，小寫英數與 -）', { max: 40 }), T('navLabel', '導覽列文字（選填，需同時填錨點）', { max: 30 })];
      return common.concat(CFG_FIELDS[m.type] || [], [T('enabled', '啟用', { type: 'check' }), T('position', '顯示順序（小的在前）', { type: 'number' })]);
    },
    preview: function (v) { return { kind: 'module', module: v, data: { notices: docOf('notices'), nodes: docOf('nodes'), clients: docOf('clients'), faq: docOf('faq'), history: docOf('history') } }; },
    cols: [
      { h: '標題', r: function (m) { return m.title || m.id; } }, { h: '類型', r: function (m) { return badge(label(M_TYPES, m.type)); } },
      { h: '啟用', r: function (m) { return yesNo(m.enabled); } }, { h: '錨點', r: function (m) { return m.anchor ? h('code', {}, '#' + m.anchor) : '—'; } }],
    rowActions: function (m, rr) { return [h('button', { class: 'btn sm', type: 'button', onclick: function () { patchItem(moduleCfg, m, { enabled: !m.enabled }, (m.enabled ? '停用' : '啟用') + '模組：' + (m.title || m.id), rr); } }, m.enabled ? '停用' : '啟用'), ' ']; }
  };
  // 模組的 fields 依類型而定：包一層讓 openItemEditor 取得正確欄位與提示
  var _open = openItemEditor;
  openItemEditor = function (cfg, item, rerender) {   // eslint-disable-line no-func-assign
    if (cfg !== moduleCfg) return _open(cfg, item, rerender);
    if (!item) return chooseModuleType(rerender);
    var c = Object.assign({}, cfg, { fields: function () { return cfg.fields(item); }, notice: item.type === 'node-group' ? '刪除此模組只會讓該節點組從前台隱藏，節點組資料不會被刪除（可在「節點管理」查看）。' : null });
    _open(c, item, rerender);
  };
  function chooseModuleType(rerender) {
    var sel = h('select', {}, M_TYPES.map(function (t) { return h('option', { value: t[0] }, t[1]); }));
    dialog({ title: '新增模組', body: h('div', { class: 'form' }, h('p', { class: 'muted' }, '選擇「既有的模組類型」建立新實例，不需要修改任何程式碼或 HTML。（全新的模組類型需要由開發者新增前台 Renderer。）'), h('div', { class: 'field' }, h('label', {}, '模組類型'), sel)),
      buttons: [{ label: '取消', onClick: function (b, d) { d.close(); } }, { label: '下一步', cls: 'primary', onClick: function (b, d) {
        var type = sel.value; d.close();
        var maxPos = Math.max.apply(null, [0].concat(docOf('modules').modules.map(function (m) { return m.position; })));
        var base = { id: rid(type.split('-')[0]), type: type, title: label(M_TYPES, type), enabled: true, position: maxPos + 10, anchor: '', navLabel: '', theme: 'indigo', icon: '', config: {} };
        if (type === 'node-group') { var g = docOf('nodes').groups[0]; base.config = { groupId: g ? g.id : '' }; base.title = g ? g.name : ''; }
        if (type === 'custom-text') base.config = { style: 'card', markdown: '' };
        var c = Object.assign({}, moduleCfg, { fields: function () { return moduleCfg.fields(base); }, create: function () { return base; } });
        _open(c, null, rerender);
      } }] });
  }

  /* ================= 頁面 ================= */
  var views = {};
  views.dashboard = function (main) {
    var n = docOf('notices').notices, now = Date.now();
    var stats = [['公告總數', n.length], ['已發布公告', n.filter(function (x) { return x.status === 'published'; }).length],
      ['目前前台顯示中', n.filter(function (x) { return noticeState(x, now)[0] === '顯示中'; }).length], ['節點組', docOf('nodes').groups.length],
      ['啟用中的模組', docOf('modules').modules.filter(function (m) { return m.enabled; }).length]];
    var audit = h('div', { class: 'empty' }, '載入中…'), status = h('div', { class: 'muted small' }, '');
    main.append(pageHead('Dashboard', '所有修改都會提交到 GitHub；GitHub 版本歷史就是你的還原點。'),
      h('div', { class: 'cards' }, stats.map(function (s) { return h('div', { class: 'stat' }, h('b', {}, String(s[1])), h('span', {}, s[0])); })),
      h('div', { class: 'card' }, h('div', { class: 'bar' }, h('span', { class: 'sec-title' }, '最近修改記錄'), h('button', { class: 'btn sm', type: 'button', onclick: function () { go('audit'); } }, '更多')), audit),
      S.user.role === 'admin' ? h('div', { class: 'card' }, h('div', { class: 'bar' }, h('span', { class: 'sec-title' }, '系統狀態'),
        h('button', { class: 'btn sm', type: 'button', id: 'btn-status', onclick: async function () {
          status.textContent = '檢查中…';
          try {
            var r = await api('GET', '/api/status'), g = r.github;
            status.textContent = '';
            status.append(badge(g.ok ? 'GitHub 連線正常' : 'GitHub 連線失敗（' + (g.code || '?') + '）', g.ok ? 'b-ok' : 'b-bad'), ' ', badge('授權：' + g.mode), ' ',
              g.ok ? badge(g.owner + '/' + g.repo + '@' + g.branch) : null, ' ', badge(r.crossSite ? '跨站模式（SameSite=None）' : '同源模式（SameSite=Strict）'));
          } catch (e) { status.textContent = '檢查失敗：' + e.message; }
        } }, '檢查')), status) : null);
    api('GET', '/api/audit?limit=8').then(function (r) { audit.replaceWith(auditTable(r.entries)); }, function (e) { audit.textContent = e.message; });
  };
  var ACTION = { create: '新增', update: '更新', delete: '刪除', login: '登入', logout: '登出', login_locked: '登入鎖定', save: '儲存失敗' };
  function auditTable(entries) {
    if (!entries.length) return h('div', { class: 'empty' }, '尚無記錄');
    return h('table', {}, h('thead', {}, h('tr', {}, ['時間', '使用者', '操作', '資料類型', '資料 ID', '結果', 'Commit'].map(function (t) { return h('th', {}, t); }))),
      h('tbody', {}, entries.map(function (e) {
        return h('tr', {}, h('td', {}, h('span', { class: 'small' }, fmt(new Date(e.ts).toISOString()))), h('td', {}, e.user), h('td', {}, ACTION[e.action] || e.action), h('td', {}, e.resource || '—'), h('td', {}, e.id ? h('code', {}, e.id) : '—'),
          h('td', {}, badge(e.ok ? '成功' : '失敗', e.ok ? 'b-ok' : 'b-bad')), h('td', {}, e.commit ? h('code', {}, e.commit) : '—'));
      })));
  }
  views.notices = function (main) { main.append(pageHead('公告管理', '新增、編輯、發布、撤回、置頂與設定顯示期限。'), listSection(noticeCfg, renderMain)); };
  views.nodes = function (main) { main.append(pageHead('節點管理', 'Line A / Line B 各自維護訂閱連結與狀態；修改訂閱網址時會顯示前後差異供確認。'), listSection(nodeCfg, renderMain)); };
  views.clients = function (main) { main.append(pageHead('客戶端管理', '前台「推薦客戶端」區塊的內容。'), listSection(clientGroupCfg, renderMain), listSection(clientCfg, renderMain)); };
  views.modules = function (main) { main.append(pageHead('模組管理', '新增「既有類型」的模組不需改程式碼；調整順序、啟用/停用即時影響前台版面。'), listSection(moduleCfg, renderMain)); };
  views.faq = function (main) { main.append(pageHead('FAQ 管理', '需在「模組管理」啟用 FAQ 模組後才會顯示在前台。'), listSection(faqCfg, renderMain)); };
  views.history = function (main) { main.append(pageHead('服務歷史', '需在「模組管理」啟用「服務歷史記錄」模組後才會顯示在前台。'), listSection(histCfg, renderMain)); };
  views.site = function (main) {
    var d = docOf('site');
    var form = buildForm([T('siteName', '網站名稱（瀏覽器標題）', { max: 60 }), T('navTitle', '導覽列標題', { max: 80 }), T('navGuideLabel', '導覽列「使用教學」文字', { max: 30 }), T('heroTitle', '首頁大標題', { max: 80 }),
      T('heroText', '首頁說明文字', { type: 'textarea', rows: 3, max: 500 }), T('guideButtonText', '首頁教學按鈕文字', { max: 80 }), T('contactEmail', '聯絡 Email（留空 = 隱藏）', { max: 120 }), T('footerText', '頁尾文字', { max: 120 })], d, d);
    var err = h('div', { class: 'err', hidden: true });
    main.append(pageHead('網站設定', '空白欄位會沿用頁面內建文字。'), h('div', { class: 'card' }, err, form.node,
      h('div', { class: 'bar' }, h('span', {}), h('div', {}, h('button', { class: 'btn', type: 'button', onclick: renderMain }, '取消（還原）'), ' ',
        h('button', { class: 'btn primary', type: 'button', id: 'btn-site-save', onclick: async function (ev) {
          ev.target.disabled = true; err.hidden = true;
          try { await commit([{ resource: 'site', data: form.read() }], '更新網站設定'); renderMain(); }
          catch (e) { err.textContent = e.message + (e.data && e.data.details ? '：' + e.data.details.join('；') : ''); err.hidden = false; ev.target.disabled = false; }
        } }, '儲存')))));
  };
  views.audit = function (main) {
    var a = h('div', { class: 'empty' }, '載入中…'), c = h('div', { class: 'empty' }, '載入中…');
    main.append(pageHead('操作記錄與版本歷史', '操作記錄保存在 Worker 的 KV（保留 180 天）；內容的完整版本歷史與還原請使用 GitHub commit history。'),
      h('div', { class: 'card' }, h('div', { class: 'sec-title' }, '操作記錄'), a), h('div', { class: 'card' }, h('div', { class: 'sec-title' }, 'GitHub 提交歷史（data/）'),
        h('p', { class: 'muted small' }, '要還原：在 GitHub 開啟該 commit → 對該 commit 按 Revert（或在本機執行 git revert <sha>），Pages 會自動重新部署。'), c));
    api('GET', '/api/audit?limit=50').then(function (r) { a.replaceWith(auditTable(r.entries)); }, function (e) { a.textContent = e.message; });
    api('GET', '/api/commits').then(function (r) {
      c.replaceWith(!r.commits.length ? h('div', { class: 'empty' }, '尚無記錄') : h('table', {}, h('thead', {}, h('tr', {}, ['時間', '摘要', '作者', 'Commit'].map(function (t) { return h('th', {}, t); }))),
        h('tbody', {}, r.commits.map(function (x) { return h('tr', {}, h('td', {}, h('span', { class: 'small' }, fmt(x.date))), h('td', {}, x.message), h('td', {}, x.author), h('td', {}, h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, x.sha))); }))));
    }, function (e) { c.textContent = e.message; });
  };

  var NAV = [['dashboard', 'Dashboard'], ['notices', '公告管理'], ['nodes', '節點管理'], ['clients', '客戶端管理'], ['modules', '模組管理', 'admin'], ['faq', 'FAQ 管理'], ['history', '服務歷史'], ['site', '網站設定', 'admin'], ['audit', '操作記錄']];
  var VIEW_RES = { notices: ['notices'], nodes: ['nodes', 'modules'], clients: ['clients'], modules: ['modules'], faq: ['faq'], history: ['history'], site: ['site'] };
  function renderMain() {
    var m = document.getElementById('main'); if (!m) return;
    m.textContent = '';
    (VIEW_RES[S.view] || []).forEach(function (r) {
      var x = S.res[r];
      if (x && (x.parseError || x.missing)) m.appendChild(h('div', { class: 'warnbox' }, '⚠️ data/' + r + '.json ' + (x.parseError ? '格式損毀，無法讀取；' : '尚不存在；') + '儲存時將以目前表單內容重新建立。'));
    });
    views[S.view](m);
  }
  function go(v) { S.view = v; Array.prototype.forEach.call(document.querySelectorAll('.side .nav[data-view]'), function (b) { b.classList.toggle('on', b.getAttribute('data-view') === v); }); renderMain(); }
  function renderShell() {
    app.textContent = '';
    var side = h('nav', { class: 'side' }, h('h1', {}, '🛠 freevpn 管理後台'),
      NAV.filter(function (n) { return !n[2] || n[2] === S.user.role; }).map(function (n) { return h('button', { class: 'nav' + (S.view === n[0] ? ' on' : ''), type: 'button', 'data-view': n[0], onclick: function () { go(n[0]); } }, n[1]); }),
      h('button', { class: 'nav', type: 'button', id: 'btn-logout', onclick: logout }, '登出'), h('div', { class: 'who' }, S.user.username + '（' + S.user.role + '）'));
    app.appendChild(h('div', { class: 'shell' }, side, h('main', { class: 'main', id: 'main' })));
    renderMain();
  }
  async function logout() {
    try { await api('POST', '/api/auth/logout'); } catch (e) { /* 即使失敗也清除本機狀態 */ }
    S.user = null; S.csrf = null; S.res = {}; renderLogin('已登出');
  }
  function renderLogin(msg) {
    app.textContent = '';
    var u = h('input', { type: 'text', id: 'login-user', autocomplete: 'username', maxlength: 64, required: true }), p = h('input', { type: 'password', id: 'login-pass', autocomplete: 'current-password', maxlength: 256, required: true });
    var err = h('div', { class: 'err', hidden: !msg || msg === '已登出' }, msg || ''), btn = h('button', { class: 'btn primary', type: 'submit', id: 'login-submit' }, '登入');
    var form = h('form', { class: 'form' }, h('div', { class: 'field' }, h('label', { for: 'login-user' }, '使用者名稱'), u), h('div', { class: 'field' }, h('label', { for: 'login-pass' }, '密碼'), p), btn);
    form.addEventListener('submit', async function (ev) {
      ev.preventDefault(); btn.disabled = true; err.hidden = true;
      try {
        var r = await api('POST', '/api/auth/login', { username: u.value.trim(), password: p.value });
        p.value = ''; S.user = r.user; S.csrf = r.csrfToken; await loadContent(); S.view = 'dashboard'; renderShell();
      } catch (e) { err.textContent = e.message; err.hidden = false; btn.disabled = false; p.value = ''; }
    });
    app.appendChild(h('div', { class: 'login' }, h('h1', {}, '🛠 管理後台登入'), err, form, msg === '已登出' ? h('p', { class: 'muted small' }, '已登出。') : null));
    u.focus();
  }
  (async function boot() {
    try {
      var me = await api('GET', '/api/auth/me');
      S.user = me.user; S.csrf = me.csrfToken; await loadContent(); renderShell();
    } catch (e) { renderLogin(e.status === 401 ? '' : e.message); }
  })();
})();
