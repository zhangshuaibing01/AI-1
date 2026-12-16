/* P08-UI-001 页面专属业务工作区与统一产品上下文展示（02–08）。
   只读取现有真实 API 字段；缺失能力按统一数据状态展示，不补 0、不编造指标。 */
import { formatMetric } from "/data-status.js";

(function () {
  "use strict";
  if (window.AI1PageWorkspaces) return;
  var state = { detail: null, loading: false, error: "", status: "", version: 0, lastContextId: "" };

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function shell() { return window.AI1PageShell; }
  function num(v) { return typeof v === "number" && Number.isFinite(v) ? v : null; }
  function card(k, value, status, meta) {
    var f = formatMetric(value, status || "ok", { format: function (n) { return Number(n).toLocaleString("zh-CN"); } });
    return '<div class="ps-wp-card"><div class="k">' + esc(k) + '</div><div class="v ' + esc(f.code) + '">' + esc(f.text) + '</div><div class="m">' + esc(meta || f.label) + "</div></div>";
  }
  function statusPill(text, cls) { return '<span class="ps-status ' + esc(cls || "") + '">' + esc(text) + "</span>"; }

  function ensureHosts() {
    var content = document.getElementById("ps-content");
    if (!content) return null;
    var pageHead = document.getElementById("ps-page-head");
    var idBox = document.getElementById("ps-product-id");
    if (!idBox) {
      idBox = document.createElement("div");
      idBox.id = "ps-product-id";
      idBox.className = "ps-product-id";
      if (pageHead && pageHead.nextSibling) content.insertBefore(idBox, pageHead.nextSibling);
      else content.prepend(idBox);
    }
    var wp = document.getElementById("ps-page-workspace");
    if (!wp) {
      wp = document.createElement("section");
      wp.id = "ps-page-workspace";
      wp.className = "ps-workspace-panel";
      idBox.insertAdjacentElement("afterend", wp);
    }
    return { idBox: idBox, wp: wp };
  }

  function renderIdentity() {
    var h = ensureHosts();
    var s = shell();
    if (!h || !s) return;
    var pageId = s.getPageId();
    if (["02", "03", "04", "05", "06", "07", "08"].indexOf(pageId) < 0) { h.idBox.style.display = "none"; h.wp.style.display = "none"; return; }
    h.idBox.style.display = "";
    var scope = s.getScope();
    var p = s.getProduct();
    if (!p) {
      h.idBox.innerHTML = '<strong>当前商品</strong>' +
        (scope && scope.ok
          ? statusPill("请在左侧产品目录选择商品", "insufficient") + '<span class="pid">客户 ' + esc(scope.scope.entity_id) + " · 店铺 " + esc(scope.store.store_name || scope.scope.store_id) + " · 站点 " + esc(scope.scope.marketplace) + "</span>"
          : statusPill((scope && scope.message) || "未授权", "unauthorized"));
      return;
    }
    var fields = [
      "<strong>" + esc(p.display_name || p.asin || p.sku || "未命名产品") + "</strong>",
      statusPill("上下文已授权", "ok"),
      '<span class="pid">product_id ' + esc(p.product_id) + "</span>",
      "<span>ASIN " + esc(p.asin || "—") + "</span>",
      "<span>SKU/MSKU " + esc(p.sku || p.msku || "—") + "</span>",
      "<span>FNSKU " + esc(p.fnsku || "—") + "</span>",
      "<span>关系 " + esc({ parent: "父ASIN", child: "子ASIN", standalone: "独立商品", unknown: "待识别" }[p.relation_type] || "待识别") + "</span>",
      "<span>店铺 " + esc(p.store_id) + " · 站点 " + esc(p.marketplace) + "</span>"
    ];
    h.idBox.innerHTML = fields.join(" ") + ' <button class="btn btn-ghost btn-sm" type="button" id="ps-open-product-drawer">打开商品详情抽屉</button>';
    var btn = document.getElementById("ps-open-product-drawer");
    if (btn) btn.onclick = openProductDrawer;
  }

  function openProductDrawer() {
    var s = shell(); var p = s ? s.getProduct() : null;
    if (!s || !p) return;
    var d = state.detail;
    var rows = [
      ["产品ID", p.product_id], ["ASIN", p.asin || "—"], ["父ASIN", p.parent_asin || "—"], ["SKU/MSKU", p.sku || p.msku || "—"],
      ["FNSKU", p.fnsku || "—"], ["客户/业务主体", p.entity_id], ["店铺", p.store_id], ["站点", p.marketplace], ["连接", p.connection]
    ];
    if (d && d.product) rows.push(["人工品名", d.product.display_name || "未填写"], ["节点类型", d.product.node_type]);
    s.openDrawer({
      title: "商品详情 · " + (p.display_name || p.asin || p.product_id),
      content: '<div class="kv">' + rows.map(function (r) { return '<div class="k">' + esc(r[0]) + '</div><div class="v">' + esc(r[1]) + "</div>"; }).join("") + "</div>" +
        '<p class="muted">数据来源：AI-1 产品档案 /api/operations/product/' + esc(p.product_id) + '；仅展示当前授权上下文，不改变任何业务数据。</p>',
      footer: '<button class="btn btn-sm" type="button" id="ps-drawer-ok">关闭</button>',
      onOpen: function (body, foot) { var b = foot.querySelector("#ps-drawer-ok"); if (b) b.onclick = function () { s.closeDrawer(); }; }
    });
  }

  function loadDetail(productId) {
    var s = shell();
    var scope = s ? s.getScope() : null;
    if (!scope || !scope.ok) { state.detail = null; state.error = ""; state.status = "unauthorized"; renderWorkspace(); return; }
    var version = ++state.version;
    state.loading = true; state.error = ""; state.status = ""; renderWorkspace();
    fetch("/api/operations/product/" + encodeURIComponent(productId) + "?period=14", { credentials: "same-origin", cache: "no-store" })
      .then(function (r) {
        if (r.status === 401) return Promise.reject(new Error("未登录或会话已失效"));
        if (r.status === 403) return Promise.reject(new Error("未授权查看该商品"));
        if (r.status === 404) return Promise.reject(new Error("商品不存在或已失效"));
        return r.json().then(function (d) { if (!r.ok || d.success === false) throw new Error(d.message || "接口异常"); return d; });
      })
      .then(function (d) {
        if (version !== state.version) return;
        var p = d.detail && d.detail.product;
        if (!p) throw new Error("接口未返回商品身份");
        if (p.store_id !== scope.scope.store_id || d.detail.product.id !== productId) {
          state.detail = null; state.loading = false; state.status = "identity_conflict"; state.error = "返回商品与当前授权店铺/上下文不一致，已拒绝展示旧数据";
          s.setProductContext(null);
          renderWorkspace(); return;
        }
        state.detail = d.detail; state.loading = false; renderWorkspace();
        window.dispatchEvent(new CustomEvent("ai1:product-detail", { detail: { productId: productId, detail: d.detail } }));
      })
      .catch(function (e) {
        if (version !== state.version) return;
        state.detail = null; state.loading = false; state.error = e.message || "接口异常"; renderWorkspace();
      });
  }

  function metricOrMissing(label, value, statusIfMissing, meta, unit) {
    if (num(value) != null) return card(label, value, "ok", meta, unit);
    return card(label, null, statusIfMissing || "insufficient", meta || "真实接口未返回该字段；不以 0 填充");
  }

  function renderWorkspace() {
    var h = ensureHosts(); var s = shell(); if (!h || !s) return;
    var pageId = s.getPageId();
    if (["02", "03", "04", "05", "06", "07", "08"].indexOf(pageId) < 0) { h.wp.style.display = "none"; return; }
    h.wp.style.display = "";
    var p = s.getProduct();
    var scope = s.getScope();
    var page = s.pages.filter(function (x) { return x.id === pageId; })[0];
    var sections = page ? page.sections : [];
    var title = pageId + " " + (page ? page.name : "") + " · 专属业务工作区";
    var sectionTabs = '<div class="ps-section-tabs">' + sections.map(function (x, i) { return '<a href="javascript:void(0)" class="' + (i === 0 ? "active" : "") + '">' + esc(x) + "</a>"; }).join("") + "</div>";
    var head = "<h3>" + esc(title) + "</h3>" + sectionTabs;
    if (!scope || !scope.ok) { h.wp.innerHTML = head + statusPill((scope && scope.message) || "未授权", "unauthorized") + ' <span class="muted">未选择已授权店铺/客户前不展示任何业务指标。</span>'; return; }
    if (!p) { h.wp.innerHTML = head + statusPill("待选择商品", "insufficient") + ' <span class="muted">在左侧共享产品目录选择商品后，本页加载该商品的真实业务数据；未选择时不沿用旧数据。</span>'; return; }
    if (state.loading) { h.wp.innerHTML = head + statusPill("正在读取真实数据…", "partial"); return; }
    if (state.error || state.status) { h.wp.innerHTML = head + statusPill(state.error || "接口异常", state.status || "upstream_error"); return; }
    var d = state.detail;
    if (!d) { h.wp.innerHTML = head + statusPill("数据不足", "insufficient"); return; }
    var snap = d.snapshot || {}, f = d.forecast || {}, product = d.product || {};
    var html = head;
    if (pageId === "02") {
      html += '<div class="ps-wp-grid">' +
        metricOrMissing("当前售价", snap.latest_price, "insufficient", snap.latest_currency ? "币种 " + snap.latest_currency + " · " + (snap.price_date || "日期未知") : "无售价快照") +
        metricOrMissing("FBA 可售", snap.available_qty, "insufficient", "来自已保存库存快照") +
        metricOrMissing("14天日均销量", f.avg_daily_sales, "insufficient", f.period_days ? f.period_days + " 天口径；预测" : "数据不足") +
        card("运营阶段/目标", null, "not_connected", "统一阶段目标接口未接入") +
        card("AI运营判断", null, "not_connected", "内置 AI 只读业务工具(A06)未接入") +
        card("关联待办", null, "not_connected", "任务/待办按产品关联汇总接口未接入") +
      "</div>";
      html += '<p class="muted">产品档案：' + esc(product.display_name || "未填写品名") + " · " + esc(product.node_type || "") + " · 标签 " + esc((d.tags || []).map(function (t) { return t.name; }).join("、") || "无") + "</p>";
      html += '<button class="btn btn-sm" type="button" id="ps-workspace-detail">打开完整产品详情</button>';
    } else if (pageId === "03") {
      html += '<div class="ps-wp-grid">' +
        card("价格计划", Array.isArray(d.price_plans) ? d.price_plans.length : null, "ok", "来自 /api/operations/product · 计划性质") +
        card("当前主要目标", null, "not_connected", "统一目标接口未接入") +
        card("当前运行方案", null, "not_connected", "计划版本绑定运行方案待接入") +
        card("近期执行安排", null, "not_connected", "任务生成联动待接入") +
      "</div>";
      if (Array.isArray(d.price_plans) && d.price_plans.length) {
        html += '<div class="table-wrap" style="overflow:auto"><table class="table"><thead><tr><th>价格计划</th><th>类型</th><th>价格</th><th>币种</th><th>起止</th><th>状态</th></tr></thead><tbody>' +
          d.price_plans.map(function (x) { return "<tr><td>" + esc(x.name || x.id) + "</td><td>" + esc(x.price_type || "") + "</td><td>" + esc(x.price) + "</td><td>" + esc(x.currency || "") + "</td><td>" + esc(x.start_date || "") + " → " + esc(x.end_date || "") + "</td><td>" + esc(x.status || "") + "</td></tr>"; }).join("") + "</tbody></table></div>";
      }
    } else if (pageId === "04") {
      var comps = Array.isArray(d.competitors) ? d.competitors : [];
      html += '<div class="ps-wp-grid">' +
        card("已关联竞品", comps.length, "ok", "当前商品关联竞品档案数") +
        card("当前市场概况", null, "not_connected", "市场数据源未接入；不得以有限竞品样本冒充全市场") +
        card("AI市场判断", null, "not_connected", "A06 未接入") +
        card("市场预警与动态", null, "not_connected", "市场预警源未接入") +
      "</div>";
      if (comps.length) html += '<p class="muted">重点竞品：' + esc(comps.slice(0, 6).map(function (c) { return c.note_name || c.asin; }).join("、")) + "（详见完整产品详情的竞品监控）</p>";
      html += '<button class="btn btn-sm" type="button" id="ps-workspace-detail">打开竞品详情</button>';
    } else if (pageId === "05") {
      html += '<div class="ps-wp-grid">' +
        card("广告数据", null, "not_connected", "需按需读取领星广告报表；广告活动为店铺级，不能冒充 ASIN 级") +
        card("关键词搜索量", null, "not_connected", "关键词搜索量数据源未接入") +
        card("推广目标", null, "not_connected", "03页推广目标未接入") +
        card("待优化事项", null, "not_connected", "AI 广告判断未接入") +
      "</div>";
      html += '<p class="muted">已保存的售价：' + (num(snap.latest_price) != null ? esc(snap.latest_price) + " " + esc(snap.latest_currency || "") : "数据不足") + "；广告读数请在详情页按需触发领星读取。</p>";
      html += '<button class="btn btn-sm" type="button" id="ps-workspace-detail">打开关键词与广告工作区</button>';
    } else if (pageId === "06") {
      html += '<div class="ps-wp-grid">' +
        metricOrMissing("当前售价", snap.latest_price, "insufficient", snap.latest_currency ? "币种 " + snap.latest_currency + " · " + (snap.price_date || "") : "无售价快照") +
        card("贡献利润/利润率", null, "not_connected", "缺成本/佣金/广告约束时不得编造利润；需在详情页情景测算") +
        card("成本与利润结构", null, "insufficient", "采购/物流/FBA/佣金/广告成本未完整接入") +
        card("价格计划", Array.isArray(d.price_plans) ? d.price_plans.length : null, "ok", "来自产品详情 · 计划性质") +
      "</div>";
      html += '<button class="btn btn-sm" type="button" id="ps-workspace-detail">打开价格与利润工作区</button>';
    } else if (pageId === "07") {
      html += '<div class="ps-wp-grid">' +
        metricOrMissing("FBA 可售", snap.available_qty, "insufficient", "当前库存快照") +
        metricOrMissing("14天日均销量", f.avg_daily_sales, "insufficient", f.period_days ? f.period_days + " 天口径；预测" : "数据不足") +
        metricOrMissing("预计可售天数", f.days_left, "insufficient", f.basis || "预测") +
        card("库龄与仓储成本", null, "not_connected", "库龄/QA/仓储费数据源未接入") +
        card("货件跟踪", null, "not_connected", "货件数据源未接入") +
        card("补货方案/最迟启动日", null, "not_connected", "补货参数与方案接口未接入") +
      "</div>";
      html += '<button class="btn btn-sm" type="button" id="ps-workspace-detail">打开库存与货件工作区</button>';
    } else if (pageId === "08") {
      var logs = Array.isArray(d.logs) ? d.logs : [];
      html += '<div class="ps-wp-grid">' +
        card("运营日志", logs.length, "ok", "来自产品详情的最近 20 条运营记录") +
        card("AI运营历史总结", null, "not_connected", "A06/A07 未接入") +
        card("效果复盘", null, "not_connected", "复盘草稿接口待逐项对齐") +
        card("运营经验/知识候选", null, "not_connected", "知识候选流程未接入") +
      "</div>";
      if (logs.length) html += '<p class="muted">最近记录：' + esc(logs.slice(0, 3).map(function (l) { return String(l.op_at || "").slice(0, 10) + " " + (l.title || ""); }).join("；")) + "</p>";
      html += '<button class="btn btn-sm" type="button" id="ps-workspace-detail">打开运营记录工作区</button>';
    }
    html += '<p class="muted" style="margin:8px 0 0">数据口径：来源 AI-1 已保存快照/计划；统计周期与缺失状态见各卡片；未接入项不显示虚构数字。上下文由前端保持，服务端仍对每个 API 请求独立鉴权。</p>';
    h.wp.innerHTML = html;
    var detailBtn = document.getElementById("ps-workspace-detail");
    if (detailBtn) detailBtn.onclick = function () {
      var viewMap = { "02": "profile", "03": "calendar", "04": "competitors", "05": "ads", "06": "profit", "07": "inventory", "08": "logs" };
      location.href = "/product?id=" + encodeURIComponent(p.product_id) + "&view=" + viewMap[pageId];
    };
    // 分区标签仅作为区域定位提示，不伪造功能。
    h.wp.querySelectorAll(".ps-section-tabs a").forEach(function (a, i) {
      a.onclick = function () { h.wp.querySelectorAll(".ps-section-tabs a").forEach(function (x) { x.classList.remove("active"); }); a.classList.add("active"); };
      void i;
    });
  }

  function sync() {
    renderIdentity();
    var s = shell();
    var p = s ? s.getProduct() : null;
    var scope = s ? s.getScope() : null;
    if (!p || !scope || !scope.ok) {
      state.version++;
      state.detail = null; state.loading = false; state.error = ""; state.status = scope && !scope.ok ? "unauthorized" : "";
      state.lastContextId = "";
      renderWorkspace();
      return;
    }
    if (state.lastContextId !== p.product_id) {
      state.lastContextId = p.product_id;
      loadDetail(p.product_id);
    } else renderWorkspace();
  }

  window.addEventListener("ai1:product-context", sync);
  window.addEventListener("ai1:product-selected", sync);
  window.addEventListener("ai1:scope-changed", function () {
    state.version++; state.detail = null; state.loading = false; state.error = ""; state.status = ""; state.lastContextId = "";
    sync();
  });
  window.addEventListener("ai1:context-cleared", function () { state.lastContextId = ""; state.detail = null; state.error = ""; state.loading = false; sync(); });
  window.addEventListener("ai1:stores-loaded", sync);
  window.addEventListener("hashchange", function () { sync(); });
  window.addEventListener("workspacechange", function () { renderIdentity(); renderWorkspace(); });

  window.AI1PageWorkspaces = { refresh: sync, getDetail: function () { return state.detail; } };
  window.addEventListener("ai1:shell-ready", function () { state.lastContextId = ""; sync(); });
  function start() { if (!shell() || !document.getElementById("ps-content")) { setTimeout(start, 30); return; } sync(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();