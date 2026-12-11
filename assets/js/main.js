/* 頁面啟動：複製、Toast、載入內容並渲染。 */
(function (root) {
  'use strict';
  var NS = (root.FreeVPN = root.FreeVPN || {});

  root.showToast = function (msg) {
    var toast = document.getElementById('toast');
    toast.textContent = msg;
    toast.classList.remove('opacity-0');
    toast.classList.add('opacity-100');
    setTimeout(function () { toast.classList.remove('opacity-100'); toast.classList.add('opacity-0'); }, 2000);
  };

  root.copyText = function (id) {
    var input = document.getElementById(id);
    if (!input) return;
    input.select();
    input.setSelectionRange(0, 99999);
    var ok = function () { root.showToast('✅ 已複製到剪貼簿'); };
    var fail = function () {
      try { if (document.execCommand('copy')) return ok(); } catch (e) { /* ignore */ }
      root.showToast('⚠️ 複製失敗，請手動選取後複製');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(input.value).then(ok, fail); else fail();
  };

  // 動態產生的複製按鈕（不使用內嵌 onclick）
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-copy-for]');
    if (b) root.copyText(b.getAttribute('data-copy-for'));
  });

  function boot() {
    var rootEl = document.getElementById('modules-root');
    NS.ready = NS.loader.load().then(function (content) {
      var res;
      try {
        NS.renderer.applySite(content.data.site);
        res = NS.renderer.render(content, rootEl, document.getElementById('navDynamic'));
      } catch (e) { console.error('[cms] 渲染失敗，使用靜態備援內容', e); res = { state: 'fallback' }; }
      NS.lang.refresh();
      var bad = Object.keys(content.errors);
      var st = document.getElementById('cms-status');
      if (st && bad.length) {
        st.textContent = Object.keys(content.stale).length === bad.length ? '⚠️ 部分內容暫時無法更新，目前顯示的是上次成功載入的內容。' : '⚠️ 部分內容載入失敗，目前顯示的是備援內容，訂閱連結可能不是最新。';
        st.hidden = false;
      }
      NS.state = res.state; NS.errors = content.errors;
      requestAnimationFrame(function () { requestAnimationFrame(function () { rootEl.setAttribute('data-state', res.state); }); });
    });
  }
  if (document.getElementById('modules-root')) boot();
})(window);
