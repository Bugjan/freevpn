/* 繁／簡切換（沿用原 index.html 的 OpenCC 邏輯），新增 refresh()：
   動態渲染內容後，若目前為簡體則自動轉換新節點。 */
(function (root) {
  'use strict';
  var NS = (root.FreeVPN = root.FreeVPN || {});
  var currentLang = 'hant'; // hant = 正體(原文), hans = 簡體
  var t2s = null;
  var originalTextMap = new WeakMap();

  function initConverters() {
    if (root.OpenCC && !t2s) t2s = root.OpenCC.Converter({ from: 'tw', to: 'cn' });
  }
  function getTextNodes(rootEl) {
    var walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        var tag = node.parentElement ? node.parentElement.tagName : '';
        if (tag === 'SCRIPT' || tag === 'STYLE') return NodeFilter.FILTER_REJECT;
        if (!node.textContent || !node.textContent.trim()) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var nodes = [], n;
    while ((n = walker.nextNode())) nodes.push(n);
    return nodes;
  }
  function convertNew() {
    var main = document.querySelector('main') || document.body;
    getTextNodes(main).forEach(function (node) {
      if (!originalTextMap.has(node)) { originalTextMap.set(node, node.textContent); node.textContent = t2s(node.textContent); }
    });
    document.querySelectorAll('nav [data-i18n]').forEach(function (el) {
      if (!originalTextMap.has(el)) { originalTextMap.set(el, el.textContent); el.textContent = t2s(el.textContent); }
    });
  }

  root.toggleLang = function () {
    initConverters();
    if (!t2s) { root.showToast && root.showToast('⏳ 語言轉換模組載入中，請稍候再試'); return; }
    var main = document.querySelector('main') || document.body;
    var navLabels = document.querySelectorAll('nav [data-i18n]');
    var textNodes = getTextNodes(main);
    var btn = document.getElementById('langToggle');
    if (currentLang === 'hant') {
      textNodes.forEach(function (node) {
        if (!originalTextMap.has(node)) originalTextMap.set(node, node.textContent);
        node.textContent = t2s(originalTextMap.get(node));
      });
      navLabels.forEach(function (el) {
        if (!originalTextMap.has(el)) originalTextMap.set(el, el.textContent);
        el.textContent = t2s(originalTextMap.get(el));
      });
      btn.textContent = '切换：繁体';
      currentLang = 'hans';
      root.showToast && root.showToast('已切換為簡體中文');
    } else {
      textNodes.forEach(function (node) { if (originalTextMap.has(node)) node.textContent = originalTextMap.get(node); });
      navLabels.forEach(function (el) { if (originalTextMap.has(el)) el.textContent = originalTextMap.get(el); });
      btn.textContent = '切換：簡體';
      currentLang = 'hant';
      root.showToast && root.showToast('✅ 已切換為正體中文');
    }
  };

  NS.lang = {
    current: function () { return currentLang; },
    refresh: function () { if (currentLang === 'hans') { initConverters(); if (t2s) convertNew(); } }
  };
})(window);
