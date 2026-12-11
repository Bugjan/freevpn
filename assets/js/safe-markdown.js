/* 安全的極簡 Markdown 渲染器：只用 createElement / textContent 建 DOM，不使用 innerHTML。
   支援：段落、單行換行、# 標題、- / 1. 清單、**粗體**、*斜體*、`code`、[文字](網址)。 */
(function (root) {
  'use strict';
  var NS = (root.FreeVPN = root.FreeVPN || {});

  /** 只允許 http(s)、mailto 與相對路徑；其餘（javascript:、data: 等）一律拒絕。 */
  function safeUrl(u) {
    u = String(u == null ? '' : u).trim();
    if (!u || /[\u0000-\u001f\u007f\s]/.test(u)) return '';
    var m = /^([a-z][a-z0-9+.-]*):/i.exec(u);
    if (m) return /^(https?|mailto)$/i.test(m[1]) ? u : '';
    if (u.indexOf('//') === 0) return '';
    return u;
  }

  var INLINE = /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*/;

  function el(tag, cls) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    return e;
  }

  function inline(text, parent, o) {
    var rest = text;
    while (rest) {
      var m = INLINE.exec(rest);
      if (!m) { parent.appendChild(document.createTextNode(rest)); break; }
      if (m.index) parent.appendChild(document.createTextNode(rest.slice(0, m.index)));
      if (m[1] !== undefined) {
        var c = el('code', o.code); c.textContent = m[1]; parent.appendChild(c);
      } else if (m[2] !== undefined) {
        var href = safeUrl(m[3]);
        if (href) {
          var a = el('a', o.a);
          a.setAttribute('href', href);
          if (/^https?:/i.test(href)) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer'); }
          inline(m[2], a, o); parent.appendChild(a);
        } else {
          parent.appendChild(document.createTextNode(m[2]));
        }
      } else if (m[4] !== undefined) {
        var s = el('strong'); inline(m[4], s, o); parent.appendChild(s);
      } else {
        var i = el('em'); inline(m[5], i, o); parent.appendChild(i);
      }
      rest = rest.slice(m.index + m[0].length);
    }
  }

  /** render(src, opts) → DocumentFragment。opts：p ul ol li a code h codeOnlyP（皆為 class 字串） */
  function render(src, opts) {
    var o = opts || {};
    var frag = document.createDocumentFragment();
    var lines = String(src == null ? '' : src).replace(/\r\n?/g, '\n').split('\n');
    var para = [], list = null, listType = null;

    function flushPara() {
      if (!para.length) return;
      var joined = para.join('\n');
      var only = /^`([^`]+)`$/.exec(joined.trim());
      if (only && o.codeOnlyP) {
        var pc = el('p', o.codeOnlyP); pc.textContent = only[1]; frag.appendChild(pc);
      } else {
        var p = el('p', o.p);
        para.forEach(function (ln, idx) {
          if (idx) p.appendChild(el('br'));
          inline(ln, p, o);
        });
        frag.appendChild(p);
      }
      para = [];
    }
    function flushList() { list = null; listType = null; }

    lines.forEach(function (raw) {
      var line = raw.replace(/\s+$/, '');
      var h = /^(#{1,3})\s+(.+)$/.exec(line);
      var ul = /^\s*[-*]\s+(.+)$/.exec(line);
      var ol = /^\s*\d+[.)]\s+(.+)$/.exec(line);
      if (!line.trim()) { flushPara(); flushList(); return; }
      if (h) {
        flushPara(); flushList();
        var he = el('h' + (h[1].length + 2), o.h); inline(h[2], he, o); frag.appendChild(he);
      } else if (ul || ol) {
        flushPara();
        var type = ul ? 'ul' : 'ol';
        if (listType !== type) { list = el(type, type === 'ul' ? o.ul : o.ol); frag.appendChild(list); listType = type; }
        var li = el('li', o.li); inline((ul || ol)[1], li, o); list.appendChild(li);
      } else {
        flushList(); para.push(line);
      }
    });
    flushPara();
    return frag;
  }

  NS.markdown = { render: render, safeUrl: safeUrl };
})(window);
