import { profit, forecast } from "./scenario-math.js";

function bindScenario(id, calculate) {
  const form = document.getElementById(id);
  const output = form.querySelector("[aria-live]");
  const pin = document.createElement("button");
  pin.type = "button";
  pin.className = "btn btn-ghost btn-sm";
  pin.textContent = "保留本次结果作对照";
  pin.disabled = true;
  const comparison = document.createElement("p");
  comparison.className = "muted";
  form.append(pin, comparison);
  let summary = "";
  pin.addEventListener("click", () => { comparison.textContent = "对照方案（仅本页） · " + summary; });
  form.addEventListener("input", () => { output.replaceChildren(); pin.disabled = true; });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(form));
    for (const input of form.querySelectorAll("input[type=number]")) fields[input.name] = input.valueAsNumber;
    pin.disabled = true;
    try {
      calculate(fields, output);
      summary = output.firstChild.textContent;
      pin.disabled = false;
    }
    catch (error) { output.textContent = error.message; }
  });
}
const fixed = value => value == null ? "无法计算" : value.toFixed(2);
bindScenario("pricing", (fields, output) => {
  const p = profit(fields);
  output.textContent = "贡献利润 " + fixed(p.contribution) + " · 利润率 " + fixed(p.margin)
    + "% · 广告 CPA " + fixed(p.cpa) + " · 保本单价 " + fixed(p.breakEven);
});
bindScenario("projection", (f, output) => {
  const rows = forecast(f.start,f.opening,f.daily,f.safety,f.changes);
  const first = predicate => rows.find(predicate)?.date || "期内无";
  output.textContent = "首次低于安全库存 " + first(r=>r.low) + " · 首次售罄 " + first(r=>!r.balance)
    + " · 首次需求未满足 " + first(r=>r.short)
    + " · 累计缺口 " + rows.reduce((sum,r)=>sum+r.short,0) + " · 期末可售 " + rows.at(-1).balance;
  const table = document.createElement("table");
  table.className = "op";
  const head = table.createTHead().insertRow();
  for (const label of ["日期","转可售","需求","日末可售","缺口"]) {
    const th = document.createElement("th");
    th.textContent = label;
    head.append(th);
  }
  const body = table.createTBody();
  for (const r of rows) {
    const tr = body.insertRow();
    for (const v of [r.date,r.receipt,r.demand,r.balance,r.short]) tr.insertCell().textContent = v;
    if (r.low || r.short) tr.style.fontWeight = "700";
  }
  output.append(table);
});
/* 产品运营详情：档案、日历、日志、库存预测、竞品 */
(function () {
  "use strict";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var csrf = null;
  var productId = new URLSearchParams(location.search).get("id") || "";
  var state = { detail: null, overview: null, period: 14, logEditing: null, tab: "profile", loaded: {} };

  function api(path, options) {
    var o = options || {};
    var method = (o.method || "GET").toUpperCase();
    var headers = Object.assign({ "content-type": "application/json" }, o.headers || {});
    if (method !== "GET" && csrf) headers["x-csrf-token"] = csrf;
    return fetch(path, { method: method, headers: headers, credentials: "same-origin", body: o.body ? JSON.stringify(o.body) : undefined })
      .then(function (r) { if (r.status === 401) { location.href = "/login"; throw new Error("未登录"); } return r.json().then(function (d) { if (!r.ok || d.success === false) throw new Error(d.message || "请求失败"); return d; }); });
  }
  function banner(text, kind) {
    var el = document.getElementById("banner");
    el.className = "banner " + (kind || "info"); el.textContent = text;
    if (kind !== "error") setTimeout(function () { el.className = "banner"; }, 3000);
  }
  function money(v, cur) { return v == null || v === "" ? "—" : (cur || "") + " " + Number(v).toFixed(2); }
  function fmtDate(v) { return v ? String(v).slice(0, 10) : "—"; }

  function storeName(id) {
    var s = (state.overview && state.overview.stores || []).filter(function (x) { return x.store_id === id; })[0];
    return s ? s.store_name : id;
  }
  function nodeName(t) { return { parent: "父 ASIN 分组", child: "子 ASIN", standalone: "独立产品", pending: "待识别关系" }[t] || t; }

  function loadOverview() {
    return api("/api/operations/overview").then(function (d) {
      state.overview = d;
      var sel = document.getElementById("log-type");
      sel.innerHTML = (d.log_types || []).map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.name) + "</option>"; }).join("");
    });
  }
  function loadDetail() {
    return api("/api/operations/product/" + encodeURIComponent(productId) + "?period=" + state.period).then(function (d) {
      state.detail = d.detail;
      renderHeader(); renderProfile();
      document.getElementById("calendar-link").href = "/calendar?product_id=" + encodeURIComponent(productId);
      document.getElementById("full-calendar").href = "/calendar?product_id=" + encodeURIComponent(productId);
    }).catch(function (e) { banner(e.message, "error"); });
  }

  function renderHeader() {
    var d = state.detail, p = d.product;
    var nv = document.getElementById("name-view");
    nv.textContent = p.display_name || "填写品名";
    nv.style.color = p.display_name ? "" : "#9aa7bd";
    document.getElementById("op-sub").innerHTML =
      "<span>" + esc(storeName(p.store_id)) + "</span><span>" + esc(nodeName(p.node_type)) + "</span>" +
      "<span>ASIN " + esc(p.asin || "—") + "</span><span>SKU " + esc(p.sku || "—") + "</span>" +
      (d.parent ? "<span>父体：" + esc(d.parent.display_name || d.parent.asin || d.parent.sku || d.parent.id) + "</span>" : "");
    document.title = (p.display_name || p.asin || p.sku || "产品") + " · 产品运营 · AI-1";
  }

  function metric(k, v, h) { return '<div class="card"><div class="k">' + esc(k) + '</div><div class="v">' + v + '</div><div class="h">' + esc(h || "") + "</div></div>"; }

  const readLive = document.getElementById("read-live");
  const liveStatus = document.getElementById("live-status");
  const liveCards = document.getElementById("live-cards");
  readLive.addEventListener("click", async () => {
    const product = state.detail?.product;
    if (!product || readLive.disabled) return;
    readLive.disabled = true;
    liveCards.replaceChildren();
    liveStatus.textContent = "正在读取领星商品、业绩和利润…";
    try {
      const {snapshot} = await api("/api/intel/live/product?product_id=" + encodeURIComponent(productId) +
        "&include=listing,performance,profit");
      const asin = String(product.asin).toUpperCase();
      const listing = snapshot?.listing;
      if (!snapshot || snapshot.product_id !== productId || snapshot.store_id !== product.store_id ||
          snapshot.asin !== asin || snapshot.source !== "lingxing-mcp" ||
          (listing && (listing.asin !== asin || listing.store_id !== product.store_id ||
            (product.sku && listing.msku !== product.sku)))) {
        throw Error("返回的商品身份不符，已停止展示。");
      }
      const perf = snapshot.performance, profit = snapshot.profit;
      const display = n => Number.isFinite(n) ? String(n) : "数据不足";
      const labels = {listing:"商品",performance:"业绩",profit:"利润"};
      const issues = (snapshot.errors || []).map(e => (labels[e.section] || "接口") + " · " + e.message);
      liveStatus.textContent = "领星 MCP · " + new Date(snapshot.fetched_at).toLocaleString("zh-CN") +
        (issues.length ? " ｜ " + issues.join(" ｜ ") : "");
      liveCards.innerHTML = [
        metric("FBA 可售", esc(display(listing?.available_qty)), "当前商品"),
        metric("近 30 天销量", esc(display(perf?.units)), "店铺内 ASIN 合计"),
        metric("近 30 天访问次数", esc(display(perf?.sessions)), "店铺内 ASIN 合计"),
        metric("近 90 天毛利", esc(Number.isFinite(profit?.gross_profit) ?
          money(profit.gross_profit, profit.currency) : "数据不足"), "店铺内 ASIN 合计")
      ].join("");
    } catch (error) {
      liveStatus.textContent = error.message || "领星读取失败，请重试";
    } finally { readLive.disabled = false; }
  });

  function renderProfile() {
    const current = state.detail.product;
    readLive.disabled = !current.asin || !current.store_id || current.node_type === "parent" || current.is_active === 0;
    if (readLive.disabled) liveStatus.textContent = "请选择有店铺和 ASIN 的有效子体或独立商品。";
    var d = state.detail, p = d.product, s = d.snapshot || {}, f = d.forecast || {};
    var cards = "";
    cards += metric("当前售价", s.latest_price != null ? money(s.latest_price, s.latest_currency) : "—", s.price_date ? "观察日 " + s.price_date : "领星 Listing 最近同步");
    cards += metric("评分 / 评论", (s.rating != null ? Number(s.rating).toFixed(1) : "—") + " / " + (s.reviews != null ? s.reviews : "—"), "自身 Listing");
    cards += metric("FBA 可售", String(s.available_qty != null ? s.available_qty : "—"), "不含预留、在途与不可售");
    cards += metric("14 天日均销量", f.avg_daily_sales != null ? Number(f.avg_daily_sales).toFixed(1) : "—", f.period_days ? f.period_days + " 天口径" : "");
    cards += metric("预计可售天数", f.days_left != null ? Number(f.days_left).toFixed(1) + " 天" : "无法预测", f.expected_date ? "预计耗尽 " + f.expected_date : (f.basis || "暂无数据"));
    document.getElementById("metric-cards").innerHTML = cards;

    document.getElementById("profile-kv").innerHTML =
      '<div class="k">店铺</div><div>' + esc(storeName(p.store_id)) + "</div>" +
      '<div class="k">节点类型</div><div>' + esc(nodeName(p.node_type)) + "</div>" +
      '<div class="k">人工品名</div><div>' + esc(p.display_name || "未填写") + "</div>" +
      '<div class="k">SKU</div><div class="mono">' + esc(p.sku || "—") + "</div>" +
      '<div class="k">ASIN</div><div class="mono">' + esc(p.asin || "—") + "</div>" +
      '<div class="k">FNSKU</div><div class="mono">' + esc(p.fnsku || "—") + "</div>" +
      '<div class="k">父 ASIN</div><div class="mono">' + esc(p.parent_asin || "—") + "</div>" +
      '<div class="k">最近同步</div><div>' + esc(fmtDate(s.observed_at)) + "</div>";

    var tags = d.tags || [];
    document.getElementById("profile-tags").innerHTML = tags.length
      ? tags.map(function (t) { return '<span class="chip" style="background:' + esc(t.color) + '">' + esc(t.name) + "</span>"; }).join("")
      : '<span class="muted">未设置标签，可在产品资料库中设置。</span>';

    if ((d.children || []).length) {
      document.getElementById("children-panel").style.display = "block";
      document.getElementById("children-list").innerHTML = '<table class="op"><thead><tr><th>品名</th><th>SKU</th><th>ASIN</th><th>FNSKU</th><th></th></tr></thead><tbody>' +
        d.children.map(function (c) {
          return "<tr><td>" + esc(c.display_name || "未填写") + '</td><td class="mono">' + esc(c.sku || "") + '</td><td class="mono">' + esc(c.asin || "") + '</td><td class="mono">' + esc(c.fnsku || "") + '</td><td><a class="btn btn-ghost btn-sm" href="/product?id=' + encodeURIComponent(c.id) + '">运营</a></td></tr>';
        }).join("") + "</tbody></table>";
    }
  }

  function loadCalendar() {
    var today = new Date();
    var from = new Date(today.getTime() - 30 * 86400000).toISOString().slice(0, 10);
    var to = new Date(today.getTime() + 90 * 86400000).toISOString().slice(0, 10);
    return api("/api/operations/calendar?product_id=" + encodeURIComponent(productId) + "&from=" + from + "&to=" + to).then(function (d) {
      var box = document.getElementById("calendar-list");
      if (!d.items.length) { box.innerHTML = '<div class="muted">暂无运营事件。可在完整日历中新增活动或价格计划。</div>'; return; }
      box.innerHTML = d.items.map(function (i) {
        var badge = { plan: "计划", actual: "实际", forecast: "预测", competitor: "竞品" }[i.data_nature] || i.data_nature;
        return '<div class="list-row"><div><strong>' + esc(i.title) + '</strong><span class="badge ' + esc(i.data_nature) + '">' + esc(badge) + "</span><div class=\"muted\">" + esc(i.start) + (i.end !== i.start ? " → " + esc(i.end) : "") + " · " + esc(i.product_label || "") + "</div></div><div class=\"muted\">" + esc(i.kind) + "</div></div>";
      }).join("");
    });
  }

  function loadLogs() {
    return api("/api/operations/logs?product_id=" + encodeURIComponent(productId)).then(function (d) {
      var box = document.getElementById("log-list");
      if (!d.items.length) { box.innerHTML = '<div class="muted">还没有运营日志。</div>'; return; }
      box.innerHTML = '<table class="op"><thead><tr><th>时间</th><th>标题</th><th>类型</th><th>说明</th><th></th></tr></thead><tbody>' +
        d.items.map(function (l) {
          return "<tr><td>" + esc(String(l.op_at).slice(0, 16).replace("T", " ")) + "</td><td>" + esc(l.title) + '</td><td>' + esc(l.op_type) + '</td><td class="muted">' + esc(l.description || "") + '</td><td><button class="btn btn-ghost btn-sm" data-edit-log="' + esc(l.id) + '">编辑</button><button class="btn btn-ghost btn-sm" data-review-log="' + esc(l.id) + '">复盘草稿</button></td></tr>';
        }).join("") + "</tbody></table>";
    });
  }

  function openLogModal(log) {
    state.logEditing = log ? log.id : null;
    document.querySelector("#log-mask h3").textContent = log ? "编辑运营日志" : "新增运营日志";
    document.getElementById("log-title").value = log ? log.title : "";
    document.getElementById("log-type").value = log ? log.op_type : "other";
    var dt = log ? String(log.op_at).slice(0, 16) : new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    document.getElementById("log-at").value = dt;
    document.getElementById("log-desc").value = log ? log.description || "" : "";
    document.getElementById("log-reason").value = log ? log.reason || "" : "";
    document.getElementById("log-before").value = log ? log.before_state || "" : "";
    document.getElementById("log-after").value = log ? log.after_state || "" : "";
    document.getElementById("log-follow").value = log ? log.follow_up || "" : "";
    document.getElementById("log-mask").classList.add("show");
  }

  function saveLog() {
    var title = document.getElementById("log-title").value.trim();
    if (!title) { banner("请填写操作标题", "error"); return; }
    var at = document.getElementById("log-at").value;
    var body = {
      store_id: state.detail.product.store_id,
      product_id: productId,
      title: title,
      op_type: document.getElementById("log-type").value,
      op_at: at ? new Date(at).toISOString() : new Date().toISOString(),
      description: document.getElementById("log-desc").value,
      reason: document.getElementById("log-reason").value,
      before_state: document.getElementById("log-before").value,
      after_state: document.getElementById("log-after").value,
      follow_up: document.getElementById("log-follow").value
    };
    var req = state.logEditing ? api("/api/operations/logs/" + state.logEditing, { method: "PATCH", body: body }) : api("/api/operations/logs", { method: "POST", body: body });
    req.then(function () {
      document.getElementById("log-mask").classList.remove("show");
      banner("运营日志已保存", "info"); loadLogs();
    }).catch(function (e) { banner(e.message, "error"); });
  }

  function seedScenarios() {
    const d = state.detail, s = d.snapshot || {}, f = d.forecast || {};
    const stock = f.snapshot;
    document.getElementById("pricing-source").textContent = s.latest_price == null ? "无售价快照，请手动填写" :
      "参考售价 · " + money(s.latest_price,s.latest_currency) + " · " + (s.price_date || "日期未知");
    if (s.latest_price != null) document.querySelector("#pricing [name=price]").value = s.latest_price;
    document.getElementById("projection-source").textContent = f.scope === "children" ? "父体汇总可能掩盖子体缺货，建议切换子体" :
      stock ? "库存快照 · " + stock.business_date + "，请核对期初值" : "无库存快照，请手动填写";
    if (stock && stock.available_qty != null && f.scope !== "children") document.querySelector("#projection [name=opening]").value = stock.available_qty;
  }
  function loadInventory() {
    return Promise.all([
      api("/api/operations/inventory/" + encodeURIComponent(productId) + "?period=" + state.period),
      api("/api/operations/inventory/" + encodeURIComponent(productId) + "/history?days=30")
    ]).then(function (res) {
      var f = res[0].forecast, rows = res[1].items || [];
      var cards = "";
      cards += metric("FBA 可售", String(f.available_qty), "当前可售数量");
      cards += metric("日均销量", f.avg_daily_sales != null ? Number(f.avg_daily_sales).toFixed(2) : "—", f.period_days + " 天口径");
      cards += metric("预计可售天数", f.days_left != null ? Number(f.days_left).toFixed(1) + " 天" : "无法预测", f.basis || "");
      cards += metric("预计耗尽日期", f.expected_date || "—", "预测，不是已确认事实");
      document.getElementById("inv-cards").innerHTML = cards;
      document.getElementById("inv-note").textContent = f.scope === "children"
        ? "父体为子体汇总视图：可售库存 = 各子体最新可售之和；日均销量 = 各子体日均之和。父体汇总不能代表每个子体都有库存，请查看下方子体明细。"
        : "计算口径：可售库存 = FBA 可售；日均销量 = 所选完整周期销量 ÷ 周期天数；预计天数 = 可售库存 ÷ 日均销量。预留、在途、不可售不计入。";
      var ci = (state.detail && state.detail.children_inventory) || [];
      var cp = document.getElementById("inv-children-panel");
      if (ci.length) {
        cp.style.display = "";
        document.getElementById("inv-children").innerHTML = ci.map(function (r) {
          return "<tr><td>" + esc(r.display_name || r.asin || r.product_id) + '</td><td class="mono">' + esc(r.sku || "") + "</td><td>" + esc(r.available_qty) + "</td><td>" + esc(r.reserved_qty) + "</td><td>" + esc(r.inbound_qty) + "</td><td>" + esc(r.sales_14 == null ? "—" : r.sales_14) + "</td><td>" + esc(r.business_date) + "</td></tr>";
        }).join("");
      } else cp.style.display = "none";
      renderInvChart(rows);
      document.getElementById("inv-rows").innerHTML = rows.length ? rows.map(function (r) {
        return "<tr><td>" + esc(r.business_date) + "</td><td>" + esc(r.available_qty) + "</td><td>" + esc(r.reserved_qty) + "</td><td>" + esc(r.inbound_qty) + "</td><td>" + esc(r.sales_7 == null ? "—" : r.sales_7) + "</td><td>" + esc(r.sales_14 == null ? "—" : r.sales_14) + "</td><td>" + esc(r.sales_30 == null ? "—" : r.sales_30) + "</td><td>" + esc(r.rating == null ? "—" : Number(r.rating).toFixed(1)) + "</td><td>" + esc(r.reviews == null ? "—" : r.reviews) + "</td></tr>";
      }).join("") : '<tr><td colspan="7" class="muted">' + (state.detail && state.detail.product.node_type === "parent" ? "父体不单独保存库存快照，请查看上方子体明细。" : "暂无库存快照，先同步产品。") + "</td></tr>";
    });
  }

  function renderInvChart(rows) {
    var svg = document.getElementById("inv-chart");
    var w = 600, h = 160, pad = 18;
    if (!rows.length) { svg.innerHTML = '<text x="20" y="80" fill="#8a97ad" font-size="12">暂无数据</text>'; return; }
    var max = Math.max.apply(null, rows.map(function (r) { return Number(r.available_qty) || 0; }).concat([1]));
    var step = rows.length > 1 ? (w - pad * 2) / (rows.length - 1) : 0;
    var pts = rows.map(function (r, i) { return (pad + i * step) + "," + (h - pad - (Number(r.available_qty) || 0) / max * (h - pad * 2)); }).join(" ");
    var bars = rows.map(function (r, i) {
      var x = pad + i * step - 3, bh = (Number(r.available_qty) || 0) / max * (h - pad * 2);
      return '<rect x="' + x + '" y="' + (h - pad - bh) + '" width="6" height="' + bh + '" fill="#dbe6ff"></rect>';
    }).join("");
    svg.innerHTML = bars + '<polyline points="' + pts + '" fill="none" stroke="#2563eb" stroke-width="2"></polyline>';
  }

  function loadCompetitors() {
    return api("/api/operations/competitors?product_id=" + encodeURIComponent(productId)).then(function (d) {
      var box = document.getElementById("comp-list");
      if (!d.items.length) { box.innerHTML = '<div class="panel"><div class="muted">尚未关联竞品。输入竞品 ASIN 添加。</div></div>'; return; }
      box.innerHTML = d.items.map(function (c) {
        return '<div class="comp-card"><div class="comp-head"><div><strong>' + esc(c.note_name || c.asin) + '</strong> <span class="mono">' + esc(c.asin) + '</span> <span class="badge">' + esc(c.marketplace) + '</span><div class="muted">最近观察：' + esc(c.last_observed_at ? String(c.last_observed_at).slice(0, 16).replace("T", " ") : "尚未采集") + "</div></div>" +
          '<div style="text-align:right"><div><strong>' + (c.latest_price != null ? money(c.latest_price, c.latest_currency) : "价格待采集") + '</strong></div><div class="muted">评分 ' + (c.latest_rating != null ? Number(c.latest_rating).toFixed(1) : "—") + " · 评论 " + (c.latest_reviews != null ? c.latest_reviews : "—") + "</div></div></div>" +
          '<div class="comp-actions"><button class="btn btn-sm" data-sync-comp="' + esc(c.id) + '">同步数据</button><button class="btn btn-ghost btn-sm" data-history-comp="' + esc(c.id) + '" data-comp-name="' + esc(c.note_name || c.asin) + '">历史趋势</button><button class="btn btn-ghost btn-sm" data-manual-comp="' + esc(c.id) + '">手工记录</button><button class="btn btn-ghost btn-sm" data-unlink="' + esc(c.link_id) + '">取消关联</button></div></div>';
      }).join("");
    });
  }

  function openHistory(id, name) {
    document.getElementById("comp-history-title").textContent = "竞品历史 · " + (name || "");
    document.getElementById("comp-history-body").innerHTML = '<div class="muted">加载中…</div>';
    document.getElementById("comp-history-mask").classList.add("show");
    api("/api/operations/competitors/" + encodeURIComponent(id) + "/history?days=90&product_id=" + encodeURIComponent(productId)).then(function (d) {
      var h = d.history, price = h.price || [], own = h.own_price || [], rating = h.rating || [], acts = h.activities || [];
      const valid = p => p.currency && Number(p.price)>0 && Number.isFinite(Number(p.price)) && Number.isFinite(Date.parse(p.business_date));
      price = price.filter(valid);
      own = own.filter(valid);
      const records = price.concat(own);
      let svg = "";
      for (const currency of new Set(records.map(p=>p.currency))) {
        const all = records.filter(p=>p.currency===currency);
        const dates = all.map(p=>Date.parse(p.business_date));
        const start = Math.min(...dates), duration = Math.max(...dates)-start || 1;
        const values = all.map(p=>Number(p.price));
        const min = Math.min(...values), span = Math.max(...values)-min || 1;
        const line = (arr,color,label) => {
          const points = arr.filter(p=>p.currency===currency).map(p=>({
            x:20+560*(Date.parse(p.business_date)-start)/duration, y:130-100*(p.price-min)/span,
            text:esc(label+" "+p.business_date+" "+currency+" "+p.price)
          }));
          if (!points.length) return "";
          return '<polyline points="'+points.map(p=>p.x+","+p.y).join(" ")+'" fill="none" stroke="'+color+'" stroke-width="2"/>'+
            points.map(p=>'<circle cx="'+p.x+'" cy="'+p.y+'" r="3" fill="'+color+'"><title>'+p.text+'</title></circle>').join("");
        };
        svg += '<div class="muted">'+esc(currency)+' · 蓝色为自身，红色为单个竞品样本，未接入全市场数据</div>'+
          '<svg class="chart" viewBox="0 0 600 160">'+line(own,"#2563eb","自身")+line(price,"#be185d","竞品")+'</svg>';
      }
      var latestRating = rating.length ? rating[rating.length - 1] : null;
      document.getElementById("comp-history-body").innerHTML =
        "<h4>价格走势（最近 " + price.length + " 个有效观察）</h4>" + (svg || '<div class="muted">暂无价格历史</div>') +
        '<h4 style="margin-top:14px">评分</h4>' + (latestRating ? '<div>最新 ' + Number(latestRating.rating || 0).toFixed(1) + " 分 · " + (latestRating.review_count == null ? "评论数未获取" : latestRating.review_count + " 条评论") + '</div><div class="muted">' + rating.length + " 个历史快照</div>" : '<div class="muted">暂无评分历史</div>') +
        '<h4 style="margin-top:14px">活动记录</h4>' + (acts.length ? acts.map(function (a) { return '<div class="list-row"><span>' + esc(a.description || a.activity_type) + '</span><span class="muted">' + esc(a.confirmed_start || a.first_seen_at || "日期未知") + "</span></div>"; }).join("") : '<div class="muted">暂无活动记录（数据源待接入）</div>');
    }).catch(function (e) { document.getElementById("comp-history-body").innerHTML = '<div class="banner error" style="display:block">' + esc(e.message) + "</div>"; });
  }

  const adsButton = document.getElementById("read-ads");
  adsButton.addEventListener("click",async () => {
    if (!state.detail || adsButton.disabled) return;
    const p = state.detail.product;
    const output=document.getElementById("ads-results");
    adsButton.disabled=true;
    output.textContent="正在读取店铺报表…";
    try {
      const {snapshot:s}=await api("/api/intel/live/product?product_id="+encodeURIComponent(productId)+"&include=ads,keyword");
      if (!s || s.source!=="lingxing-mcp" || s.product_id!==productId || s.store_id!==p.store_id ||
          s.asin!==String(p.asin).toUpperCase() || (s.ads && s.ads.scope!=="store")) {
        throw Error("返回数据归属不符，已停止展示");
      }
      const amount=n=>Number.isFinite(n)?n.toFixed(2):"数据不足";
      const a=s.ads;
      const keyword=s.keyword;
      const tracked=keyword?.tracked && keyword.asin===s.asin ? keyword.keyword_count : null;
      output.innerHTML='<div class="cards">'+metric("跟踪关键词",esc(tracked??"数据不足"),"当前 ASIN · 数量")+
        metric("广告花费",amount(a?.spend_total),"店铺 · 近 30 天")+
        metric("广告销售额",amount(a?.sales_total),"店铺 · 近 30 天")+
        metric("广告投入产出比",amount(a?.roas),"店铺 · ROAS")+'</div>';
      if (a?.campaigns?.length) {
        const box=document.createElement("div");
        box.style.overflowX="auto";
        box.innerHTML='<table class="op"><thead><tr><th>店铺广告活动</th><th>花费</th><th>订单</th><th>每单成本</th></tr></thead><tbody>'+
          a.campaigns.map(c=>'<tr><td>'+esc(c.name||c.campaign_id)+'</td><td>'+amount(c.spend)+'</td><td>'+
            esc(c.orders??"—")+'</td><td>'+(c.orders>0 && Number.isFinite(c.spend)?amount(c.spend/c.orders):"—")+'</td></tr>').join("")+'</tbody></table>';
        output.append(box);
      }
      const note=document.createElement("p");
      note.className="muted";
      note.textContent="领星 MCP · "+new Date(s.fetched_at).toLocaleString("zh-CN")+" "+(s.errors||[]).filter(e=>["ads","promotion_words"].includes(e.section)).map(e=>e.message).join(" · ");
      output.append(note);
    } catch (e) { output.textContent=e.message; }
    finally { adsButton.disabled=false; }
  });

  function switchTab(tab) {
    if (!["profile","calendar","logs","ads","profit","inventory","competitors"].includes(tab)) return;
    const url=new URL(location.href);
    url.searchParams.set("view",tab);
    history.replaceState(null,"",url);
    window.dispatchEvent(new Event("workspacechange"));
    state.tab = tab;
    Array.prototype.forEach.call(document.querySelectorAll("#tabs button"), function (b) { b.classList.toggle("active", b.getAttribute("data-tab") === tab); });
    Array.prototype.forEach.call(document.querySelectorAll(".op-section"), function (s) { s.classList.toggle("show", s.id === "tab-" + tab); });
    if (tab === "calendar") loadCalendar().catch(function (e) { banner(e.message, "error"); });
    if (tab === "logs") loadLogs().catch(function (e) { banner(e.message, "error"); });
    if (tab === "inventory") loadInventory().catch(function (e) { banner(e.message, "error"); });
    if (tab === "competitors") loadCompetitors().catch(function (e) { banner(e.message, "error"); });
  }

  function initNameEdit() {
    var view = document.getElementById("name-view"), wrap = document.getElementById("name-input-wrap"), input = document.getElementById("name-input");
    view.addEventListener("click", function () {
      input.value = state.detail.product.display_name || "";
      view.style.display = "none"; wrap.style.display = "inline-block"; input.focus(); input.select();
    });
    function close() { wrap.style.display = "none"; view.style.display = "inline"; }
    document.getElementById("name-cancel").addEventListener("click", close);
    document.getElementById("name-save").addEventListener("click", function () {
      api("/api/operations/product/" + encodeURIComponent(productId) + "/name", { method: "PATCH", body: { name: input.value.trim() } })
        .then(function () { state.detail.product.display_name = input.value.trim() || null; renderHeader(); close(); banner("品名已保存", "info"); })
        .catch(function (e) { banner(e.message, "error"); });
    });
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") document.getElementById("name-save").click(); if (e.key === "Escape") close(); });
  }

  document.getElementById("tabs").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-tab]"); if (b) switchTab(b.getAttribute("data-tab"));
  });
  document.getElementById("add-log").addEventListener("click", function () { openLogModal(null); });
  document.getElementById("save-log").addEventListener("click", saveLog);
  Array.prototype.forEach.call(document.querySelectorAll("[data-close]"), function (b) {
    b.addEventListener("click", function () { document.getElementById(b.getAttribute("data-close")).classList.remove("show"); });
  });
  document.getElementById("log-list").addEventListener("click", function (e) {
    var b = e.target.closest("[data-edit-log],[data-review-log]");
    if (!b || b.disabled) return;
    var reviewId = b.getAttribute("data-review-log");
    if (reviewId && !confirm("将这条操作的记录和跟进内容保存为产品知识草稿？审核发布前不会用于执行。")) return;
    b.disabled = true;
    api("/api/operations/logs?product_id=" + encodeURIComponent(productId)).then(function (d) {
      const log = d.items.find(x => x.id === (reviewId || b.getAttribute("data-edit-log")));
      if (!log) throw Error("未找到记录，请刷新");
      if (!reviewId) return openLogModal(log);
      const body = ["记录 " + log.id, "操作时间 " + log.op_at, "操作 " + log.title,
        "原因 " + (log.reason || "未记录"), "操作前 " + (log.before_state || "未记录"),
        "操作后 " + (log.after_state || "未记录"), "后续观察 " + (log.follow_up || "待补充")].join("\n");
      return api("/api/intel/knowledge", {method:"POST",body:{
        title:("复盘 · " + log.title).slice(0,100), category:"experience", source_type:"operation_log",
        scope_product_id:log.product_id, status:"draft", body
      }}).then(function () { b.textContent="已生成草稿"; banner("已保存到知识库草稿，请补充观察结果并审核","info"); });
    }).catch(function (error) { banner(error.message,"error"); })
      .finally(function () { b.disabled = b.textContent === "已生成草稿"; });
  });
  document.getElementById("periods").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-period]"); if (!b) return;
    state.period = Number(b.getAttribute("data-period"));
    Array.prototype.forEach.call(document.querySelectorAll("#periods button"), function (x) { x.classList.toggle("active", x === b); });
    loadInventory().catch(function (err) { banner(err.message, "error"); });
    loadDetail().catch(function () {});
  });
  document.getElementById("add-comp").addEventListener("click", function () {
    var asin = document.getElementById("comp-asin").value.trim().toUpperCase();
    if (!/^[A-Z0-9]{10}$/.test(asin)) { banner("请输入 10 位竞品 ASIN", "error"); return; }
    api("/api/operations/competitors", { method: "POST", body: { asin: asin, note_name: document.getElementById("comp-name").value.trim(), marketplace: document.getElementById("comp-market").value.trim() || "US", note: document.getElementById("comp-note").value.trim(), product_id: productId, store_id: state.detail.product.store_id } })
      .then(function () { document.getElementById("comp-asin").value = ""; document.getElementById("comp-name").value = ""; banner("竞品已添加", "info"); return loadCompetitors(); })
      .catch(function (e) { banner(e.message, "error"); });
  });
  document.getElementById("comp-list").addEventListener("click", function (e) {
    var sync = e.target.closest("[data-sync-comp]");
    if (sync) { sync.disabled = true; sync.textContent = "同步中…"; api("/api/operations/competitors/" + sync.getAttribute("data-sync-comp") + "/sync", { method: "POST" }).then(function () { banner("竞品数据已同步", "info"); return loadCompetitors(); }).catch(function (err) { banner(err.message, "error"); sync.disabled = false; sync.textContent = "同步数据"; }); return; }
    var hist = e.target.closest("[data-history-comp]");
    if (hist) { openHistory(hist.getAttribute("data-history-comp"), hist.getAttribute("data-comp-name")); return; }
    var manual = e.target.closest("[data-manual-comp]");
    if (manual) {
      state.manualComp = manual.getAttribute("data-manual-comp");
      document.getElementById("cm-date").value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      ["cm-price","cm-rating","cm-reviews","cm-activity"].forEach(function (id) { document.getElementById(id).value = ""; });
      document.getElementById("comp-manual-mask").classList.add("show");
      return;
    }
    var un = e.target.closest("[data-unlink]");
    if (un) { if (!confirm("取消该产品与竞品的关联？竞品档案不会删除。")) return; api("/api/operations/competitors/" + un.getAttribute("data-unlink") + "/unlink", { method: "POST", body: { link_id: un.getAttribute("data-unlink") } }).then(function () { banner("已取消关联", "info"); return loadCompetitors(); }).catch(function (err) { banner(err.message, "error"); }); }
  });

  document.getElementById("save-comp-manual").addEventListener("click", function () {
    if (!state.manualComp) return;
    var date = document.getElementById("cm-date").value;
    var body = {
      observed_at: date ? new Date(date + "T12:00:00Z").toISOString() : new Date().toISOString(),
      currency: document.getElementById("cm-currency").value,
      price: document.getElementById("cm-price").value === "" ? null : Number(document.getElementById("cm-price").value),
      rating: document.getElementById("cm-rating").value === "" ? null : Number(document.getElementById("cm-rating").value),
      reviews: document.getElementById("cm-reviews").value === "" ? null : Number(document.getElementById("cm-reviews").value),
      activity_description: document.getElementById("cm-activity").value.trim() || undefined
    };
    if (body.price == null && body.rating == null && !body.activity_description) { banner("至少填写售价、评分或活动说明之一", "error"); return; }
    api("/api/operations/competitors/" + state.manualComp + "/observations", { method: "POST", body: body }).then(function () {
      document.getElementById("comp-manual-mask").classList.remove("show");
      banner("竞品观察已保存", "info"); return loadCompetitors();
    }).catch(function (e) { banner(e.message, "error"); });
  });

  fetch("/api/session", { credentials: "same-origin" }).then(function (r) { return r.json(); }).then(function (d) { csrf = d.csrf_token || null; })
    .catch(function () { location.href = "/login"; })
    .then(function () { return loadOverview(); })
    .then(function () { return loadDetail(); })
    .then(function () { initNameEdit(); seedScenarios(); switchTab(new URLSearchParams(location.search).get("view") || "profile"); })
    .catch(function (e) { banner(e.message, "error"); });
})();
