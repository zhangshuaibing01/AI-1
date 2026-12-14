/* 运营日历：年 / 月 / 周 / 日视图，统一展示计划、实际、预测、竞品 */
(function () {
  "use strict";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var csrf = null;
  var COLORS = { coupon: "#dc2626", promotion: "#d97706", festival: "#7c3aed", new_product: "#2563eb", clearance: "#6b7280", price_plan: "#0f766e", operation_log: "#0891b2", inventory_forecast: "#b45309", competitor_activity: "#be185d", other: "#475569" };
  var state = {
    view: "month", cursor: new Date(), items: [], stores: [], tags: [], products: [],
    storeId: "", tagId: "", type: "", productId: "", competitor: true, editing: null
  };
  var productStore = {};
  var EVENT_TYPES = [["coupon","优惠券活动"],["promotion","限时促销"],["festival","节日活动"],["new_product","新品推广"],["clearance","清仓活动"],["other","其他活动"]];

  function api(path, options) {
    var o = options || {}, method = (o.method || "GET").toUpperCase();
    var headers = Object.assign({ "content-type": "application/json" }, o.headers || {});
    if (method !== "GET" && csrf) headers["x-csrf-token"] = csrf;
    return fetch(path, { method: method, headers: headers, credentials: "same-origin", body: o.body ? JSON.stringify(o.body) : undefined })
      .then(function (r) { if (r.status === 401) { location.href = "/login"; throw new Error("未登录"); } return r.json().then(function (d) { if (!r.ok || d.success === false) throw new Error(d.message || "请求失败"); return d; }); });
  }
  function banner(text, kind) {
    var el = document.getElementById("banner"); el.className = "banner " + (kind || "info"); el.textContent = text;
    if (kind !== "error") setTimeout(function () { el.className = "banner"; }, 2800);
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function fmt(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parse(s) { var p = String(s).split("-").map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function add(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function startOfWeek(d) { var x = new Date(d); var w = (x.getDay() + 6) % 7; return add(x, -w); }
  function endOfWeek(d) { return add(startOfWeek(d), 6); }
  function sameDay(a, b) { return fmt(a) === fmt(b); }
  function isToday(d) { return sameDay(d, new Date()); }
  function monthName(m) { return (m + 1) + " 月"; }

  function range() {
    var d = state.cursor, y = d.getFullYear(), m = d.getMonth();
    if (state.view === "year") return { from: new Date(y, 0, 1), to: new Date(y, 11, 31) };
    if (state.view === "month") {
      var first = new Date(y, m, 1), last = new Date(y, m + 1, 0);
      return { from: startOfWeek(first), to: endOfWeek(last), first: first, last: last };
    }
    if (state.view === "week") return { from: startOfWeek(d), to: endOfWeek(d) };
    return { from: new Date(y, m, d.getDate()), to: new Date(y, m, d.getDate()) };
  }

  function loadOverview() {
    return api("/api/operations/overview").then(function (d) {
      state.stores = d.stores || []; state.tags = d.tags || [];
      document.getElementById("f-store").innerHTML = '<option value="">全部店铺</option>' + state.stores.map(function (s) { return '<option value="' + esc(s.store_id) + '">' + esc(s.store_name) + "</option>"; }).join("");
      document.getElementById("f-tag").innerHTML = '<option value="">全部标签</option>' + state.tags.map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.name) + "</option>"; }).join("");
    });
  }

  function loadProducts(storeId, selected) {
    if (!storeId) { state.products = []; productStore = {}; fillProductSelects(); return Promise.resolve(); }
    return api("/api/operations/product-options?store_id=" + encodeURIComponent(storeId)).then(function (d) {
      state.products = d.items || [];
      productStore = {};
      state.products.forEach(function (p) { productStore[p.id] = p.store_id; });
      fillProductSelects(selected);
    });
  }
  function productLabel(p) {
    var kind = { parent: "父体", child: "子体", standalone: "独立", pending: "待识别" }[p.node_type] || "";
    return (p.display_name || p.sku || p.asin || p.id) + " · " + (p.asin || p.sku || "") + (kind ? " · " + kind : "");
  }
  function fillProductSelects(selected) {
    var opts = '<option value="">全部产品</option>' + state.products.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(productLabel(p)) + "</option>"; }).join("");
    var f = document.getElementById("f-product"); f.innerHTML = opts; f.value = selected || state.productId || "";
    var ep = document.getElementById("e-product"), pp = document.getElementById("p-product");
    if (ep) { ep.innerHTML = state.products.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(productLabel(p)) + "</option>"; }).join(""); }
    if (pp) { pp.innerHTML = state.products.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(productLabel(p)) + "</option>"; }).join(""); }
  }

  function loadEvents() {
    var r = range();
    var qs = "from=" + fmt(r.from) + "&to=" + fmt(r.to) + "&store_id=" + encodeURIComponent(state.storeId) + "&tag_id=" + encodeURIComponent(state.tagId) + "&product_id=" + encodeURIComponent(state.productId) + (state.type ? "&types=" + encodeURIComponent(state.type) : "") + "&competitor=" + (state.competitor ? "1" : "0");
    return api("/api/operations/calendar?" + qs).then(function (d) { state.items = d.items || []; render(); });
  }

  function renderTitle() {
    var d = state.cursor, y = d.getFullYear(), m = d.getMonth();
    var t = "";
    if (state.view === "year") t = y + " 年";
    else if (state.view === "month") t = y + " 年 " + (m + 1) + " 月";
    else if (state.view === "week") { var a = startOfWeek(d), b = endOfWeek(d); t = (a.getMonth() + 1) + "月" + a.getDate() + "日 - " + (b.getMonth() + 1) + "月" + b.getDate() + "日"; }
    else t = y + " 年 " + (m + 1) + " 月 " + d.getDate() + " 日 周" + "日一二三四五六".charAt(d.getDay());
    document.getElementById("cal-title").textContent = t;
  }

  function initEventTypes() {
    document.getElementById("e-type").innerHTML = EVENT_TYPES.map(function (x) { return '<option value="' + x[0] + '">' + x[1] + "</option>"; }).join("");
  }

  function renderLegend() {
    var names = { coupon: "优惠券", promotion: "促销", festival: "节日", new_product: "新品", clearance: "清仓", price_plan: "价格计划", operation_log: "运营日志", inventory_forecast: "库存预测", competitor_activity: "竞品" };
    document.getElementById("legend").innerHTML = Object.keys(names).map(function (k) { return '<span><i style="background:' + COLORS[k] + '"></i>' + names[k] + "</span>"; }).join("");
  }

  function eventBar(i, startCol, span, lane, contL, contR) {
    return '<div class="cal-bar' + (contL ? " cont-l" : "") + (contR ? " cont-r" : "") + '" data-item="' + esc(i.id) + '" title="' + esc(i.title + " · " + (i.product_label || "")) + '" style="grid-column:' + startCol + " / span " + span + ";grid-row:" + lane + ";background:" + esc(i.color || COLORS[i.event_type] || "#475569") + '">' + esc(i.title) + "</div>";
  }

  function weekBlock(weekStart, opts) {
    var days = [], html = "";
    for (var k = 0; k < 7; k++) {
      var d = add(weekStart, k);
      var inRange = true;
      if (state.view === "month" && opts.first && opts.last) inRange = d >= opts.first && d <= opts.last;
      var cnt = state.items.filter(function (i) { return fmt(parse(i.start)) <= fmt(d) && fmt(parse(i.end)) >= fmt(d); }).length;
      days.push({ d: d, inRange: inRange, cnt: cnt });
    }
    var weekEnd = add(weekStart, 6);
    var weekItems = state.items.filter(function (i) { return parse(i.start) <= weekEnd && parse(i.end) >= weekStart; });
    weekItems.sort(function (a, b) { return String(a.start).localeCompare(String(b.start)) || String(a.title).localeCompare(String(b.title)); });
    var lanes = [];
    var placed = weekItems.map(function (i) {
      var s = parse(i.start) < weekStart ? weekStart : parse(i.start);
      var e = parse(i.end) > weekEnd ? weekEnd : parse(i.end);
      var cs = Math.round((s - weekStart) / 86400000), ce = Math.round((e - weekStart) / 86400000);
      var lane = 0;
      while (lanes[lane] !== undefined && lanes[lane] >= cs) lane++;
      lanes[lane] = ce;
      return { i: i, cs: cs, ce: ce, lane: lane, contL: parse(i.start) < weekStart, contR: parse(i.end) > weekEnd };
    });
    var laneCount = Math.max(1, lanes.length);
    html += '<div class="cal-week"><div class="cal-days" style="' + (state.view === "week" ? "min-height:120px" : "") + '">';
    days.forEach(function (x) {
      var cls = "cal-day" + (x.inRange ? "" : " other") + (isToday(x.d) ? " today" : "");
      html += '<div class="' + cls + '" data-date="' + fmt(x.d) + '" style="' + (state.view === "week" ? "min-height:120px" : "") + '"><span class="num">' + x.d.getDate() + "</span>" + (x.cnt ? '<span class="cnt">' + x.cnt + "</span>" : "") + "</div>";
    });
    html += "</div>";
    if (placed.length) {
      html += '<div class="cal-lanes" style="grid-template-rows:repeat(' + laneCount + ',22px)">';
      placed.forEach(function (p) { html += eventBar(p.i, p.cs + 1, p.ce - p.cs + 1, p.lane + 1, p.contL, p.contR); });
      html += "</div>";
    }
    html += "</div>";
    return html;
  }

  function renderMonth(r) {
    var html = "";
    var cur = startOfWeek(r.first);
    while (cur <= r.to) { html += weekBlock(cur, { first: r.first, last: r.last }); cur = add(cur, 7); }
    document.getElementById("cal-body").innerHTML = html;
  }

  function renderWeek() {
    document.getElementById("cal-body").innerHTML = weekBlock(startOfWeek(state.cursor), {});
  }

  function renderDay() {
    var d = fmt(state.cursor);
    var items = state.items.filter(function (i) { return fmt(parse(i.start)) <= d && fmt(parse(i.end)) >= d; });
    var html = '<div class="day-list"><div style="font-size:16px;font-weight:700;margin-bottom:8px">' + d + " 周" + "日一二三四五六".charAt(state.cursor.getDay()) + "</div>";
    if (!items.length) html += '<div class="muted">当天暂无事件。点击左上角「+ 运营活动」新增。</div>';
    items.forEach(function (i) {
      html += '<div class="day-item" data-item="' + esc(i.id) + '"><span class="dot" style="background:' + esc(i.color) + '"></span><div><div><strong>' + esc(i.title) + '</strong> <span class="badge ' + esc(i.data_nature) + '">' + esc({ plan: "计划", actual: "实际", forecast: "预测", competitor: "竞品" }[i.data_nature] || i.data_nature) + "</span></div><div class=\"muted\">" + esc(i.start) + (i.end !== i.start ? " → " + esc(i.end) : "") + " · " + esc(i.product_label || "") + "</div></div></div>";
    });
    html += "</div>";
    document.getElementById("cal-body").innerHTML = html;
  }

  function renderYear() {
    var y = state.cursor.getFullYear();
    var html = '<div class="year-grid">';
    for (var m = 0; m < 12; m++) {
      var first = new Date(y, m, 1), last = new Date(y, m + 1, 0);
      var monthItems = state.items.filter(function (i) { return parse(i.start) <= last && parse(i.end) >= first; });
      var counts = {};
      monthItems.forEach(function (i) {
        var s = parse(i.start) < first ? first : parse(i.start), e = parse(i.end) > last ? last : parse(i.end);
        for (var d = new Date(s); d <= e; d = add(d, 1)) counts[fmt(d)] = (counts[fmt(d)] || 0) + 1;
      });
      html += '<div class="year-month" data-month="' + m + '"><h4>' + (m + 1) + " 月 <span class=\"muted\">" + monthItems.length + " 项</span></h4><div class=\"mini-grid\">";
      for (var d = 1; d <= last.getDate(); d++) html += '<span class="' + ((counts[y + "-" + pad(m + 1) + "-" + pad(d)] || 0) ? "has" : "") + '">' + d + "</span>";
      html += "</div></div>";
    }
    html += "</div>";
    document.getElementById("cal-body").innerHTML = html;
  }

  function render() {
    document.body.classList.toggle("view-day", state.view === "day");
    renderTitle();
    if (state.view === "year") return renderYear();
    if (state.view === "month") return renderMonth(range());
    if (state.view === "week") return renderWeek();
    return renderDay();
  }

  function setView(v) {
    state.view = v;
    document.body.classList.toggle("view-day", v === "day");
    Array.prototype.forEach.call(document.querySelectorAll("#views button"), function (b) { b.classList.toggle("active", b.getAttribute("data-view") === v); });
    loadEvents().catch(function (e) { banner(e.message, "error"); });
  }

  function shift(dir) {
    var d = new Date(state.cursor);
    if (state.view === "year") d.setFullYear(d.getFullYear() + dir);
    else if (state.view === "month") d.setMonth(d.getMonth() + dir);
    else if (state.view === "week") d.setDate(d.getDate() + dir * 7);
    else d.setDate(d.getDate() + dir);
    state.cursor = d; loadEvents().catch(function (e) { banner(e.message, "error"); });
  }

  function itemById(id) { return state.items.filter(function (i) { return i.id === id; })[0]; }

  function openEvent(item, date) {
    state.editing = item && item.kind === "event" ? item : null;
    document.getElementById("event-title").textContent = state.editing ? "编辑运营活动" : "新增运营活动";
    var sel = document.getElementById("e-product");
    var storeId = state.storeId || (state.stores[0] && state.stores[0].store_id) || "";
    var ready = state.products.length ? Promise.resolve() : loadProducts(storeId);
    ready.then(function () {
      sel.value = state.editing ? state.editing.product_id : (state.productId || (state.products[0] && state.products[0].id) || "");
      document.getElementById("e-title").value = state.editing ? state.editing.title : "";
      document.getElementById("e-type").value = state.editing ? (state.editing.event_type || "other") : "other";
      document.getElementById("e-status").value = state.editing ? state.editing.status || "pending" : "pending";
      document.getElementById("e-start").value = state.editing ? state.editing.start : (date || fmt(new Date()));
      document.getElementById("e-end").value = state.editing ? state.editing.end : (date || fmt(new Date()));
      document.getElementById("e-notes").value = state.editing ? state.editing.notes || "" : "";
      document.getElementById("event-mask").classList.add("show");
    });
  }

  function saveEvent() {
    var pid = document.getElementById("e-product").value;
    if (!pid) { banner("请选择关联产品", "error"); return; }
    var body = {
      store_id: productStore[pid] || state.storeId,
      product_id: pid,
      title: document.getElementById("e-title").value.trim(),
      event_type: document.getElementById("e-type").value,
      start_date: document.getElementById("e-start").value,
      end_date: document.getElementById("e-end").value,
      status: document.getElementById("e-status").value,
      notes: document.getElementById("e-notes").value
    };
    if (!body.title) { banner("请填写活动名称", "error"); return; }
    var req = state.editing ? api("/api/operations/calendar/" + state.editing.id, { method: "PATCH", body: body }) : api("/api/operations/calendar", { method: "POST", body: body });
    req.then(function () { document.getElementById("event-mask").classList.remove("show"); banner("活动已保存", "info"); return loadEvents(); }).catch(function (e) { banner(e.message, "error"); });
  }

  function openPlan(date) {
    var sel = document.getElementById("p-product");
    var storeId = state.storeId || (state.stores[0] && state.stores[0].store_id) || "";
    var ready = state.products.length ? Promise.resolve() : loadProducts(storeId);
    ready.then(function () {
      sel.value = state.productId || (state.products[0] && state.products[0].id) || "";
      document.getElementById("p-start").value = date || fmt(new Date());
      document.getElementById("p-end").value = date || fmt(new Date());
      document.getElementById("p-price").value = "";
      document.getElementById("p-notes").value = "";
      document.getElementById("plan-mask").classList.add("show");
    });
  }

  function savePlan() {
    var pid = document.getElementById("p-product").value;
    if (!pid) { banner("请选择关联产品", "error"); return; }
    var price = Number(document.getElementById("p-price").value);
    if (!(price > 0)) { banner("请输入有效计划售价", "error"); return; }
    api("/api/operations/price-plans", { method: "POST", body: {
      store_id: productStore[pid] || state.storeId, product_id: pid,
      start_date: document.getElementById("p-start").value, end_date: document.getElementById("p-end").value,
      price: price, currency: document.getElementById("p-currency").value,
      price_type: document.getElementById("p-type").value, notes: document.getElementById("p-notes").value
    } }).then(function (d) {
      document.getElementById("plan-mask").classList.remove("show");
      if (d.conflicts && d.conflicts.length) alert("价格计划已保存，但与 " + d.conflicts.length + " 条同产品、同价格类型的时间重叠计划冲突，请在产品运营页调整。");
      else banner("价格计划已保存", "info");
      return loadEvents();
    }).catch(function (e) { banner(e.message, "error"); });
  }

  function showItem(id) {
    var i = itemById(id); if (!i) return;
    if (i.kind === "event") { openEvent(i); return; }
    if (i.kind === "price_plan") { alert("价格计划\\n" + i.title + "\\n" + i.start + " → " + i.end + "\\n产品：" + (i.product_label || "") + "\\n\\n如需修改，请到产品运营页的价格计划。"); return; }
    alert({ operation_log: "运营日志", inventory_forecast: "库存预测", competitor_activity: "竞品活动" }[i.kind] + "\\n" + i.title + "\\n" + i.start + (i.end !== i.start ? " → " + i.end : "") + "\\n产品：" + (i.product_label || "") + "\\n" + (i.notes || ""));
  }

  document.getElementById("views").addEventListener("click", function (e) { var b = e.target.closest("button[data-view]"); if (b) setView(b.getAttribute("data-view")); });
  document.getElementById("prev").addEventListener("click", function () { shift(-1); });
  document.getElementById("next").addEventListener("click", function () { shift(1); });
  document.getElementById("today").addEventListener("click", function () { state.cursor = new Date(); loadEvents().catch(function (e) { banner(e.message, "error"); }); });
  document.getElementById("jump").addEventListener("change", function (e) { if (!e.target.value) return; state.cursor = parse(e.target.value); loadEvents().catch(function (err) { banner(err.message, "error"); }); });
  document.getElementById("new-event").addEventListener("click", function () { openEvent(null, fmt(state.cursor)); });
  document.getElementById("new-plan").addEventListener("click", function () { openPlan(fmt(state.cursor)); });
  document.getElementById("save-event").addEventListener("click", saveEvent);
  document.getElementById("save-plan").addEventListener("click", savePlan);
  Array.prototype.forEach.call(document.querySelectorAll("[data-close]"), function (b) { b.addEventListener("click", function () { document.getElementById(b.getAttribute("data-close")).classList.remove("show"); }); });
  document.getElementById("cal-body").addEventListener("click", function (e) {
    var bar = e.target.closest("[data-item]"); if (bar) { showItem(bar.getAttribute("data-item")); return; }
    var day = e.target.closest("[data-date]"); if (day) { openEvent(null, day.getAttribute("data-date")); return; }
    var mon = e.target.closest("[data-month]"); if (mon) { state.cursor = new Date(state.cursor.getFullYear(), Number(mon.getAttribute("data-month")), 1); setView("month"); }
  });
  document.getElementById("f-store").addEventListener("change", function (e) {
    state.storeId = e.target.value; state.productId = ""; document.getElementById("f-product").value = "";
    loadProducts(state.storeId).then(loadEvents).catch(function (err) { banner(err.message, "error"); });
  });
  document.getElementById("f-tag").addEventListener("change", function (e) { state.tagId = e.target.value; loadEvents().catch(function (err) { banner(err.message, "error"); }); });
  document.getElementById("f-type").addEventListener("change", function (e) { state.type = e.target.value; loadEvents().catch(function (err) { banner(err.message, "error"); }); });
  document.getElementById("f-product").addEventListener("change", function (e) { state.productId = e.target.value; loadEvents().catch(function (err) { banner(err.message, "error"); }); });
  document.getElementById("f-competitor").addEventListener("change", function (e) { state.competitor = e.target.checked; loadEvents().catch(function (err) { banner(err.message, "error"); }); });

  var qs = new URLSearchParams(location.search);
  var presetProduct = qs.get("product_id") || "";
  fetch("/api/session", { credentials: "same-origin" }).then(function (r) { return r.json(); }).then(function (d) { csrf = d.csrf_token || null; })
    .catch(function () { location.href = "/login"; })
    .then(function () { return loadOverview(); })
    .then(function () {
      if (presetProduct) {
        return api("/api/operations/product/" + encodeURIComponent(presetProduct)).then(function (d) {
          state.productId = presetProduct; state.storeId = d.detail.product.store_id;
          document.getElementById("f-store").value = state.storeId;
          return loadProducts(state.storeId, presetProduct);
        });
      }
    })
    .then(function () { initEventTypes(); renderLegend(); return loadEvents(); })
    .catch(function (e) { banner(e.message, "error"); });
})();
