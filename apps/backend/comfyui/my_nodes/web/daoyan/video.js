// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
// DaoyanVideo:面板内视频播放浮层(1115 缺口3)。
//
// cards.artBadge / toolbar galleryPanel 产物徽章的播放面:target=_blank
// 新页通道退场,data-view 承载解析后 /view URL→本浮层 open 直看。
// 全屏遮罩(div.dy-video-mask[data-act=video-close]>video[controls autoplay])
// 自挂 document.body(live.js 自持 DOM 纪律,不进控制器重渲环);
// 样式全内联(零 style 注入);src 恒 esc()。遮罩空白/✕ 点击=关,
// 视频本体与控制条点击不关。
// 双轨装载同 serial.js 头注口径:IIFE 挂 window.DaoyanVideo,无 import/export。
(function (global) {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  var state = { open: false, url: "", title: "" };
  var el = null;           // 内容宿主(统一壳=层 body 内;回落=自持壳挂 body)
  var shellHandle = null;  // 统一壳层句柄(window.MyStageOverlay 缺席=恒 null 走回落)

  /** 视频本体+提示(统一壳内容;max-height:76vh 规则随内容,标题/✕ 归壳) */
  function videoContentHtml(url) {
    var u = String(url == null ? state.url : url);
    return '<video controls autoplay src="' + esc(u) + '"'
      + ' style="max-width:92vw;max-height:76vh;border-radius:10px;background:#000;'
      + 'box-shadow:0 16px 44px -6px rgba(0,0,0,.8);"></video>'
      + '<span style="font:400 var(--my-fs-minor)/1.6 -apple-system,\'PingFang SC\',\'Microsoft YaHei\',sans-serif;'
      + 'color:#7d8b9f;">点击空白处或 ✕ 关闭</span>';
  }

  /** 遮罩 html(纯函数;无参=当前 state;统一壳缺席时的回落自持壳;src/title 恒 esc) */
  function overlayHtml(url, title) {
    var t = String(title == null ? state.title : title);
    return '<div class="dy-video-mask" data-act="video-close"'
      + ' style="position:fixed;inset:0;z-index:99999;background:rgba(3,6,12,.9);'
      + 'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;">'
      + '<div style="display:flex;align-items:center;gap:10px;max-width:92vw;">'
      + '<span style="font:600 var(--my-fs-secondary)/1.6 -apple-system,\'PingFang SC\',\'Microsoft YaHei\',sans-serif;'
      + 'color:#dbe7fb;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'
      + esc(t || "产物回看") + "</span>"
      + '<i data-act="video-close" style="font-style:normal;font-size:15px;color:#9aa7ba;'
      + 'cursor:pointer;padding:2px 8px;" title="关闭">✕</i></div>'
      + videoContentHtml(url)
      + "</div>";
  }

  function onClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest("video")) return; // 播放器/控制条点击不关
    if (t.closest('[data-act="video-close"]')) close();
  }

  function open(url, title) {
    if (!url) return false;
    state = { open: true, url: String(url), title: String(title || "") };
    if (document && document.createElement) {
      if (!el) {
        el = document.createElement("div");
        if (el.addEventListener) el.addEventListener("click", onClick);
      }
      // 1128 二期 R4:统一壳窗口态承接(标题归壳);缺席回落自持壳
      var OV = global.MyStageOverlay;
      if (OV && typeof OV.open === "function") {
        el.innerHTML = videoContentHtml();
        shellHandle = OV.open({
          id: "daoyan-video",
          title: state.title || "产物回看",
          sub: "",
          content: el,
          maximized: false,
          onClose: function () {
            shellHandle = null;
            state = { open: false, url: "", title: "" };
            if (el && el.remove) { try { el.remove(); } catch (err) { /* stub 容错 */ } }
            el = null;
          },
        });
        return true;
      }
      el.innerHTML = overlayHtml();
      if (document.body && document.body.appendChild) document.body.appendChild(el);
    }
    return true;
  }

  function close() {
    state = { open: false, url: "", title: "" };
    if (shellHandle) {
      var handle = shellHandle;
      shellHandle = null;
      if (handle && typeof handle.close === "function") handle.close(); // onClose 兜底清 el
    }
    if (el && el.remove) { try { el.remove(); } catch (err) { /* stub 容错 */ } }
    el = null;
    return true;
  }

  global.DaoyanVideo = {
    open: open,
    close: close,
    state: function () { return JSON.parse(JSON.stringify(state)); },
    overlayHtml: overlayHtml,
  };
})(typeof window !== "undefined" ? window
    : typeof globalThis !== "undefined" ? globalThis : this);
