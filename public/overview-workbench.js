/* P08-UI-001 第 01 页固定四区（待人工处理 / 今日待执行 / AI 执行中 / 今日已完成）。
   以追加面板方式在 app.js 渲染后注入，不改动既有系统总览与历史功能；无接口区域明确显示「未接入」，不以 0 或演示数据冒充。 */
(function () {
  "use strict";
  var PANEL_ID = "p08-ui-001-fixed-areas";

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function isOverview() {
    return !location.hash || location.hash === "#/overview" || location.hash === "#" || location.hash === "#/";
  }

  function fixedCard(label, value, detail, tone) {
    return '<div class="card stat"><div class="label">' + esc(label) + '</div><div class="value ' + (tone || "") + '">' + esc(value) +
      '</div><div class="hint">' + esc(detail || "") + "</div></div>";
  }

  function removePanel() {
    var old = document.getElementById(PANEL_ID);
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }

  function render(view, ops) {
    if (!isOverview() || !view || !view.textContent.includes("运营工作台")) { removePanel(); return; }
    if (document.getElementById(PANEL_ID)) return;
    var panel = document.createElement("section");
    panel.id = PANEL_ID;
    panel.setAttribute("aria-label", "运营工作台固定四区");
    var day = ops && ops.business_day ? ops.business_day : "—";
    var pending = ops
      ? fixedCard("待人工处理", ops.plans_open, "来源：/api/intel/overview · 待处理计划；业务时区 Asia/Shanghai", "warn")
      : fixedCard("待人工处理", "接口异常", "无法读取 /api/intel/overview", "warn");
    panel.innerHTML =
      '<div class="section-title"><h3>运营工作台固定四区 · ' + esc(day) + ' 北京时间</h3></div>' +
      '<p class="hint">按 42/44 号规范展示；未接入接口明确标注，不以其他计数或 0 代替。数据状态：正常 / 未接入 / 接口异常。</p>' +
      '<div class="grid cols-4">' +
      pending +
      fixedCard("今日待执行", "未接入", "未提供今日待执行队列接口") +
      fixedCard("AI 执行中", "未接入", "未提供 AI 执行中实时状态接口") +
      fixedCard("今日已完成", "未接入", "未提供今日完成明细接口") +
      "</div>" +
      '<div class="card"><div class="label">重点运营产品</div><div class="hint">未接入：尚无所属客户/店铺授权范围内的重点产品与经营汇总接口（planned: /api/workspace/summary），不以演示数据或 0 填充。</div></div>';
    view.insertBefore(panel, view.firstChild);
  }

  function refresh(view) {
    removePanel();
    if (!isOverview()) return;
    fetch("/api/intel/overview", { credentials: "same-origin", cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (ops) { render(view, ops); })
      .catch(function () { render(view, null); });
  }

  var view = document.getElementById("view");
  if (!view) return;
  var scheduled = false;
  var observer = new MutationObserver(function () {
    if (scheduled) return;
    scheduled = true;
    Promise.resolve().then(function () {
      scheduled = false;
      var hasPanel = document.getElementById(PANEL_ID);
      if (isOverview() && view.textContent.includes("运营工作台") && !hasPanel) refresh(view);
      else if (!isOverview() && hasPanel) removePanel();
    });
  });
  observer.observe(view, { childList: true });
  window.addEventListener("hashchange", function () { refresh(view); });
  refresh(view);
})();
