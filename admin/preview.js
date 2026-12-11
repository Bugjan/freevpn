(function () {
  'use strict';
  var out = document.getElementById('out'), NS = window.FreeVPN;
  function report() { parent.postMessage({ type: 'preview-height', h: document.documentElement.scrollHeight }, '*'); }
  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || !e.data) return;       // 只接受父視窗訊息
    var m = e.data;
    while (out.firstChild) out.removeChild(out.firstChild);
    try {
      if (m.kind === 'notice') {
        var n = NS.loader.normalizers.notices({ notices: [Object.assign({ id: 'preview' }, m.notice)] }).notices[0];
        out.appendChild(NS.renderer.renderNoticeItem(n));
      } else if (m.kind === 'module') {
        var data = {}, norm = NS.loader.normalizers;
        Object.keys(m.data || {}).forEach(function (k) { if (norm[k]) data[k] = norm[k](m.data[k]); });
        var mod = norm.modules({ modules: [m.module] }).modules[0];
        var fn = NS.renderer.registry[mod.type];
        var el = fn && fn(mod, data);
        out.appendChild(el && el !== NS.renderer.FALLBACK ? el : document.createTextNode('（此模組目前沒有可顯示的內容）'));
      }
    } catch (err) { out.textContent = '預覽失敗：' + err.message; }
    setTimeout(report, 60); setTimeout(report, 400);
  });
  parent.postMessage({ type: 'preview-ready' }, '*');
})();
