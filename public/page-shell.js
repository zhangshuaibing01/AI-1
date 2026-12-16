/* P08-UI-001 统一工作台外壳：固定十二项一级导航、顶部业务上下文、主体工作区、右侧详情抽屉。
   十二页共用；旧 workspace.js 导航由本文件接管并移除，禁止双导航并存。 */
(function () {
  "use strict";
  if (window.AI1PageShell) return;

  // 兼容旧页面脚本：/calendar?id= 规范化为旧脚本已支持的 product_id 参数。
  try {
    if (location.pathname === "/calendar" || location.pathname === "/calendar.html") {
      var cu = new URL(location.href);
      if (cu.searchParams.get("id") && !cu.searchParams.get("product_id")) {
        cu.searchParams.set("product_id", cu.searchParams.get("id"));
        history.replaceState(null, "", cu.pathname + cu.search);
      }
    }
  } catch (e) {}

  var PAGES = [
    { id: "01", name: "运营工作台", href: "/#/overview", sections: ["待人工处理", "今日待执行", "AI执行中", "今日已完成", "经营异常", "重点运营任务", "AI工作动态", "重点运营产品"] },
    { id: "02", name: "产品运营中心", href: "/products", sections: ["产品档案", "运营阶段及目标", "商品经营数据", "AI运营判断", "关联待办", "过去现在未来运营进程"] },
    { id: "03", name: "运营节奏与计划", href: "/calendar", sections: ["当前主要目标", "当前运行方案", "AI分析与判断", "运营节奏图", "年/月/周/日视图", "计划版本", "近期执行安排"] },
    { id: "04", name: "市场与竞品", href: "/products?view=competitors", sections: ["当前市场概况", "AI市场分析与判断", "重点竞品监控", "竞品对比", "市场需求与竞品趋势", "市场预警与动态"] },
    { id: "05", name: "关键词与广告", href: "/products?view=ads", sections: ["关键词与广告概况", "AI关键词与广告判断", "关键词库及推广目标", "广告活动及广告组", "搜索词及转化分析", "推广计划", "待优化事项"] },
    { id: "06", name: "价格与利润", href: "/products?view=profit", sections: ["价格与利润概况", "AI价格竞争力与利润判断", "自身与竞品价格比较", "同周期价格及经营效果趋势", "成本与利润结构", "情景测算", "价格计划与风险预警"] },
    { id: "07", name: "库存与货件", href: "/products?view=inventory", sections: ["库存与货件概况", "AI库存与供应链判断", "未来库存动态预测", "补货计划", "货件跟踪", "库龄与成本", "库存风险预警"] },
    { id: "08", name: "运营记录", href: "/products?view=logs", sections: ["运营历史概况", "AI运营历史总结", "运营时间轴", "效果复盘", "运营经验", "复核待办"] },
    { id: "09", name: "任务与巡检", href: "/intel#tasks", sections: ["执行队列", "任务配置", "巡检配置", "AI处理策略", "异常处理", "执行记录"] },
    { id: "10", name: "运营知识库", href: "/intel#knowledge", sections: ["知识管理", "规则管理", "AI知识整理", "审核与版本", "调用记录"] },
    { id: "11", name: "AI智能中心", href: "/intel#assistant", sections: ["AI对话", "AI接入管理", "AI能力配置", "调用策略", "费用与预算", "调用记录"] },
    { id: "12", name: "软件对接中心", href: "/#/integrations", sections: ["软件接入", "客户与店铺", "数据能力与映射", "接口权限", "测试与运行记录", "模型配置（统一归口）"] }
  ];
  var CATALOG_IDS = ["02", "03", "04", "05", "06", "07", "08"];
  var VIEW_TO_PAGE = { competitors: "04", ads: "05", profit: "06", inventory: "07", logs: "08", calendar: "03", profile: "02" };
  var MANAGED_SELECTOR = ".pc-shell,.op-shell,.cal-shell,.intel-shell,.ai-wrap,.mc-wrap,.shell";

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }
  function currentPage() {
    var path = location.pathname.replace(/\.html$/, "");
    var q = new URL(location.href).searchParams;
    if (path === "/model-config") return "12";
    if (path === "/product") return VIEW_TO_PAGE[q.get("view")] || "02";
    if (path === "/products") return VIEW_TO_PAGE[q.get("view")] || "02";
    if (path === "/calendar") return "03";
    if (path === "/ai") return "11";
    if (path === "/intel") {
      var h = location.hash.replace(/^#/, "");
      if (h === "knowledge") return "10";
      if (h === "assistant") return "11";
      return "09";
    }
    if (path === "/" && /^#\/integrations(\/|$)/.test(location.hash)) return "12";
    return "01";
  }
  function pageById(id) {
    return PAGES.filter(function (p) { return p.id === id; })[0];
  }
  function readJSON(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key) || "null"); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function writeJSON(key, value) {
    try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  var state = {
    pageId: currentPage(),
    stores: [],
    audit: { mapped: [], unmapped: [] },
    overviewError: "",
    session: null,
    scope: readJSON("ai1.scope", null) || { store_id: "" },
    product: readJSON("ai1.productContext", null),
    storesVersion: 0
  };

  function buildShell() {
    var body = document.body;
    body.classList.add("ps-shell-body");
    document.querySelectorAll(".workspace-nav").forEach(function (n) { n.remove(); });
    var app = el("div", "ps-app");
    app.id = "ps-app";
    var nav = el("aside", "ps-nav");
    nav.id = "ps-nav";
    nav.setAttribute("aria-label", "一级业务导航");
    var brand = el("div", "ps-brand", '<span class="mark">AI-1</span><span><b>AI-1</b><span>智能运营管理中心</span></span>');
    var list = el("div", "ps-nav-list");
    list.id = "ps-nav-list";
    var foot = el("div", "ps-nav-foot");
    foot.innerHTML =
      '<a class="ps-nav-item" href="/#/settings" data-system="settings">⚙ 系统设置</a>' +
      '<a class="ps-nav-item" href="/#/logs" data-system="logs">▤ 系统运行日志</a>' +
      '<a class="ps-nav-item" href="/ai" data-system="ai-accounts">◎ AI账号与权限</a>' +
      '<a class="ps-nav-item" href="/model-config.html" data-system="model-config">◇ 模型API与密钥</a>';
    var note = el("div", "ps-nav-note", "系统管理与账号安全统一归口，不作为一级业务页面。");
    nav.append(brand, list, foot, note);

    var main = el("div", "ps-main");
    var ctx = el("header", "ps-context");
    ctx.id = "ps-context";
    ctx.innerHTML =
      '<button class="ps-menu-btn" id="ps-menu-btn" type="button" aria-label="打开业务导航">☰ 菜单</button>' +
      '<div class="ps-page-label"><span class="no" id="ps-page-no"></span><h1 id="ps-page-title"></h1></div>' +
      '<div class="ps-context-fields" id="ps-context-fields"></div>' +
      '<div class="ps-context-right"><span class="ps-user" id="ps-user">当前管理员会话</span><button class="btn btn-ghost btn-sm" id="ps-logout" type="button">退出</button></div>';
    var subnav = el("div", "ps-subnav");
    subnav.id = "ps-subnav";
    subnav.hidden = true;
    var row = el("div", "ps-body-row");
    row.id = "ps-body-row";
    var catalogSlot = el("aside", "ps-catalog-slot");
    catalogSlot.id = "ps-catalog-slot";
    catalogSlot.setAttribute("aria-label", "共享产品目录");
    var content = el("main", "ps-content");
    content.id = "ps-content";
    row.append(catalogSlot, content);
    main.append(ctx, subnav, row);
    var backdrop = el("div", "ps-nav-backdrop");
    backdrop.id = "ps-nav-backdrop";
    app.append(nav, main, backdrop);
    body.prepend(app);
    // 兼容旧 app.js 对已移除旧侧栏/欢迎区节点的写入（隐藏占位，不参与展示）。
    var compat = el("div", "ps-compat-hidden", '<span id="side-version"></span><span id="side-env"></span><span id="session-info"></span>');
    compat.style.display = "none";
    body.appendChild(compat);

    // 迁移既有页面主体到统一内容区，保留旧的遮罩/弹窗在 body 下以维持 fixed 定位。
    var oldShell = body.querySelector(":scope > .shell");
    if (oldShell) {
      var oldMain = oldShell.querySelector(".main");
      if (oldMain) content.appendChild(oldMain);
      // 保留旧侧栏/遮罩为隐藏兼容节点：旧 app.js 的路由与侧栏事件仍会访问 #sidebar / #bg-mask。
      ["#sidebar", "#bg-mask"].forEach(function (sel) {
        var keep = oldShell.querySelector(sel);
        if (keep) compat.appendChild(keep);
      });
      oldShell.remove();
      document.querySelectorAll(".mobile-bar").forEach(function (n) { n.remove(); });
    } else {
      Array.from(body.children).forEach(function (child) {
        if (child === app || child === backdrop) return;
        if (/^(SCRIPT|STYLE|LINK)$/.test(child.tagName)) return;
        if (child.matches(MANAGED_SELECTOR)) content.appendChild(child);
      });
    }
    buildDrawerDom();
    renderNav();
    renderHero();
    window.dispatchEvent(new CustomEvent("ai1:shell-ready"));
  }

  function buildDrawerDom() {
    var mask = el("div", "ps-drawer-mask");
    mask.id = "ps-drawer-mask";
    var drawer = el("aside", "ps-drawer");
    drawer.id = "ps-drawer";
    drawer.setAttribute("role", "dialog");
    drawer.setAttribute("aria-modal", "true");
    drawer.setAttribute("aria-labelledby", "ps-drawer-title");
    drawer.innerHTML =
      '<header><h3 id="ps-drawer-title">详情</h3><button class="close" id="ps-drawer-close" type="button" aria-label="关闭详情抽屉">×</button></header>' +
      '<div class="ps-drawer-body" id="ps-drawer-body"></div><div class="ps-drawer-foot" id="ps-drawer-foot"></div>';
    document.body.appendChild(mask);
    document.body.appendChild(drawer);
    return mask;
  }

  function navHref(page) {
    var href = page.href;
    if (CATALOG_IDS.indexOf(page.id) >= 0 && state.product && state.product.product_id) {
      var u = new URL(href, location.origin);
      u.searchParams.set("id", state.product.product_id);
      if (page.id === "03") return u.pathname + u.search;
      return u.pathname + u.search;
    }
    return href;
  }

  function renderNav() {
    var list = document.getElementById("ps-nav-list");
    if (!list) return;
    list.innerHTML = PAGES.map(function (p) {
      var active = p.id === state.pageId ? " active" : "";
      return '<a class="ps-nav-item' + active + '" href="' + esc(navHref(p)) + '" data-page-id="' + p.id + '"' + (active ? ' aria-current="page"' : "") + '>' +
        '<span class="no">' + p.id + '</span><span>' + esc(p.name) + '</span></a>';
    }).join("");
    document.querySelectorAll(".ps-nav-foot .ps-nav-item").forEach(function (a) {
      var p12 = state.pageId === "12" && a.dataset.system === "model-config";
      a.classList.toggle("active", p12);
    });
    var page = pageById(state.pageId);
    document.getElementById("ps-page-no").textContent = page.id;
    document.getElementById("ps-page-title").textContent = page.name;
    document.title = page.name + " · AI-1";
    renderSubnav();
  }

  function renderSubnav() {
    var box = document.getElementById("ps-subnav");
    if (!box) return;
    var page = pageById(state.pageId);
    if (["09", "10", "11", "12"].indexOf(page.id) < 0) { box.hidden = true; box.innerHTML = ""; return; }
    box.hidden = false;
    box.setAttribute("aria-label", page.name + "功能分区");
    var mapping = {
      "09": [["执行队列", "#tasks"], ["任务配置", "#tasks"], ["巡检配置", "#inspections"], ["AI处理策略", "#assistant"], ["异常处理", "#inspections"], ["执行记录", "#tasks"]],
      "10": [["知识管理", "#knowledge"], ["规则管理", "#knowledge"], ["AI知识整理", "#knowledge"], ["审核与版本", "#knowledge"], ["调用记录", "#knowledge"]],
      "11": [["AI对话", "#assistant"], ["AI接入管理", "/ai"], ["AI能力配置", "/model-config.html"], ["调用策略", "/model-config.html"], ["费用与预算", "/model-config.html"], ["调用记录", "/model-config.html"]],
      "12": [["软件接入", "/#/integrations"], ["客户与店铺", "/#/integrations"], ["数据能力与映射", "/#/integrations"], ["接口权限", "/#/integrations"], ["测试与运行记录", "/#/integrations"], ["模型配置", "/model-config.html"]]
    };
    var items = mapping[page.id] || [];
    box.innerHTML = items.map(function (it) {
      var active = (location.pathname === "/model-config" && it[1] === "/model-config.html") ||
        (location.pathname === "/ai" && it[1] === "/ai") ||
        (location.pathname === "/intel" && it[1] === "#" + (location.hash.slice(1) || "tasks"));
      if (it[1].charAt(0) === "#") return '<button type="button" data-sub-hash="' + it[1] + '" class="' + (active ? "active" : "") + '">' + esc(it[0]) + "</button>";
      return '<a href="' + it[1] + '" class="' + (active ? "active" : "") + '">' + esc(it[0]) + "</a>";
    }).join("");
    box.onclick = function (e) {
      var b = e.target.closest("button[data-sub-hash]");
      if (!b) return;
      var h = b.dataset.subHash.slice(1);
      if (location.pathname === "/intel") { location.hash = h; } else { location.href = "/intel#" + h; }
    };
  }

  function renderHero() {
    var row = document.getElementById("ps-body-row");
    if (!row) return;
    var needs = CATALOG_IDS.indexOf(state.pageId) >= 0;
    row.classList.toggle("no-catalog", !needs);
    var page = pageById(state.pageId);
    var host = document.getElementById("ps-content");
    if (!host) return;
    var old = document.getElementById("ps-page-head");
    if (old) old.remove();
    var head = el("section", "ps-page-head");
    head.id = "ps-page-head";
    head.dataset.pageId = page.id;
    head.innerHTML = '<h2>' + page.id + " " + esc(page.name) + '</h2><p>' + esc(page.sections.join(" · ")) + "</p>";
    host.prepend(head);
  }

  function selectedStore() {
    var sid = state.scope && state.scope.store_id;
    return state.stores.filter(function (s) { return s.store_id === sid; })[0] || null;
  }
  function mappedEntities(storeId) {
    var hit = (state.audit.mapped || []).filter(function (m) { return m.store_id === storeId; })[0];
    return hit && Array.isArray(hit.entity_ids) ? hit.entity_ids : [];
  }
  function getScope() {
    var s = selectedStore();
    if (!s) return { ok: false, status: "unauthorized", message: "尚未选择已授权店铺" };
    var entities = mappedEntities(s.store_id);
    var marketplace = s.marketplace_id || s.country_code || "";
    if (!entities.length) return { ok: false, status: "unauthorized", message: "店铺未映射业务主体（客户），请先在第12页完成授权", store: s };
    if (!marketplace) return { ok: false, status: "incomplete", message: "店铺缺少站点字段", store: s };
    return {
      ok: true, status: "ok", store: s,
      scope: { entity_id: entities[0], connection: "lingxing", store_id: s.store_id, marketplace: String(marketplace).toUpperCase() }
    };
  }

  function renderContext() {
    var box = document.getElementById("ps-context-fields");
    if (!box) return;
    var page = pageById(state.pageId);
    var s = selectedStore();
    var scopeInfo = getScope();
    var storeOptions = '<option value="">请选择店铺</option>' + state.stores.map(function (x) {
      return '<option value="' + esc(x.store_id) + '"' + (x.store_id === state.scope.store_id ? " selected" : "") + '>' + esc(x.store_name || x.store_id) + "</option>";
    }).join("");
    var entityText = scopeInfo.ok ? scopeInfo.scope.entity_id : (s ? "未配置" : "未选择");
    var siteText = s ? (s.marketplace_id || s.country_code || "缺失") : "—";
    var storeControl = state.overviewError
      ? '<span class="ps-ctx-item"><span>店铺</span><b>接口异常</b></span>'
      : '<label class="ps-ctx-item"><span>店铺</span><select id="ps-store-select" aria-label="当前店铺">' + storeOptions + "</select></label>";
    box.innerHTML =
      '<span class="ps-ctx-item" title="客户/业务主体来自授权映射"><span>客户</span><b>' + esc(entityText) + "</b></span>" +
      storeControl +
      '<span class="ps-ctx-item"><span>站点</span><b>' + esc(siteText) + "</b></span>" +
      '<span class="ps-ctx-item"><span>连接</span><b>' + (scopeInfo.ok ? "领星 MCP" : "未授权/未配置") + "</b></span>";
    var sel = document.getElementById("ps-store-select");
    if (sel) sel.onchange = function () { changeStore(sel.value); };
  }

  function changeStore(storeId) {
    var prev = state.scope.store_id || "";
    if (prev === (storeId || "")) return;
    state.scope = { store_id: storeId || "" };
    state.product = null;
    writeJSON("ai1.scope", state.scope);
    writeJSON("ai1.productContext", null);
    var url = new URL(location.href);
    url.searchParams.delete("id");
    url.searchParams.delete("product_id");
    history.replaceState(null, "", url);
    renderNav();
    renderContext();
    window.dispatchEvent(new CustomEvent("ai1:scope-changed", { detail: { scope: getScope(), previousStore: prev } }));
  }

  function setProductContext(ctx) {
    state.product = ctx || null;
    writeJSON("ai1.productContext", state.product);
    renderNav();
    window.dispatchEvent(new CustomEvent("ai1:product-context", { detail: { context: state.product } }));
  }

  function loadSession() {
    return fetch("/api/session", { credentials: "same-origin" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      state.session = d || null;
      var user = document.getElementById("ps-user");
      if (!d) { if (user) user.textContent = "会话异常"; return; }
      if (user) user.textContent = "当前管理员会话";
    }).catch(function () { var user = document.getElementById("ps-user"); if (user) user.textContent = "会话校验失败"; });
  }
  function loadStores() {
    var version = ++state.storesVersion;
    return Promise.all([
      fetch("/api/products/overview", { credentials: "same-origin", cache: "no-store" }).then(function (r) { return r.ok ? r.json() : Promise.reject(new Error("OVERVIEW_" + r.status)); }),
      fetch("/api/models/identity/audit", { credentials: "same-origin", cache: "no-store" }).then(function (r) { return r.ok ? r.json() : { mapped: [], unmapped: [], unavailable: true }; }).catch(function () { return { mapped: [], unmapped: [], unavailable: true }; })
    ]).then(function (res) {
      if (version !== state.storesVersion) return;
      var d = res[0], a = res[1];
      state.stores = Array.isArray(d.stores) ? d.stores : [];
      state.audit = { mapped: Array.isArray(a.mapped) ? a.mapped : [], unmapped: Array.isArray(a.unmapped) ? a.unmapped : [] };
      state.overviewError = "";
      if (state.scope.store_id && !state.stores.some(function (s) { return s.store_id === state.scope.store_id; })) {
        // 旧店铺不再存在或授权变化：清除旧上下文与不合法商品，不自动选择其他店铺。
        state.scope = { store_id: "" };
        state.product = null;
        writeJSON("ai1.scope", state.scope);
        writeJSON("ai1.productContext", null);
      }
      // 刷新/深链恢复时重新校验本地缓存的商品上下文：授权/店铺不匹配立即清除。
      if (state.product) {
        var sc = getScope();
        if (!sc.ok || !state.product.store_id || state.product.store_id !== sc.scope.store_id || state.product.entity_id !== sc.scope.entity_id || state.product.marketplace !== sc.scope.marketplace) {
          state.product = null;
          writeJSON("ai1.productContext", null);
          window.dispatchEvent(new CustomEvent("ai1:context-cleared", { detail: { status: "identity_conflict", message: "本地缓存商品与当前授权范围不一致，已清除" } }));
        }
      }
      renderContext();
      renderNav();
      window.dispatchEvent(new CustomEvent("ai1:stores-loaded", { detail: { stores: state.stores, scope: getScope() } }));
    }).catch(function (e) {
      if (version !== state.storesVersion) return;
      state.overviewError = e && e.message ? e.message : "OVERVIEW_FAILED";
      state.stores = [];
      renderContext();
      window.dispatchEvent(new CustomEvent("ai1:stores-loaded", { detail: { stores: [], error: state.overviewError } }));
    });
  }

  // Drawer public API
  var drawerReturnFocus = null;
  function openDrawer(opts) {
    var o = opts || {};
    var mask = document.getElementById("ps-drawer-mask");
    var drawer = document.getElementById("ps-drawer");
    if (!mask || !drawer) return;
    drawerReturnFocus = document.activeElement;
    document.getElementById("ps-drawer-title").textContent = o.title || "详情";
    var body = document.getElementById("ps-drawer-body");
    body.innerHTML = "";
    if (o.node) body.appendChild(o.node); else body.innerHTML = o.content || "";
    var foot = document.getElementById("ps-drawer-foot");
    foot.innerHTML = o.footer || "";
    if (typeof o.onOpen === "function") o.onOpen(body, foot);
    mask.classList.add("open");
    drawer.classList.add("open");
    var closeBtn = document.getElementById("ps-drawer-close");
    if (closeBtn) closeBtn.focus();
    document.body.dataset.drawerOpen = "1";
  }
  function closeDrawer() {
    var mask = document.getElementById("ps-drawer-mask");
    var drawer = document.getElementById("ps-drawer");
    if (!mask || !drawer) return;
    mask.classList.remove("open");
    drawer.classList.remove("open");
    delete document.body.dataset.drawerOpen;
    if (drawerReturnFocus && typeof drawerReturnFocus.focus === "function") { try { drawerReturnFocus.focus(); } catch (e) {} }
    drawerReturnFocus = null;
  }

  function bindEvents() {
    var menu = document.getElementById("ps-menu-btn");
    if (menu) menu.onclick = function () { document.body.classList.toggle("ps-nav-open"); };
    var backdrop = document.getElementById("ps-nav-backdrop");
    if (backdrop) backdrop.onclick = function () { document.body.classList.remove("ps-nav-open"); };
    document.addEventListener("click", function (e) {
      if (e.target.closest(".ps-nav-item")) document.body.classList.remove("ps-nav-open");
    });
    var logout = document.getElementById("ps-logout");
    if (logout) logout.onclick = function () {
      fetch("/api/auth/logout", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "x-csrf-token": (state.session && state.session.csrf_token) || "" }, body: "{}" })
        .finally(function () { location.href = "/login"; });
    };
    var mask = document.getElementById("ps-drawer-mask");
    if (mask) mask.onclick = closeDrawer;
    var close = document.getElementById("ps-drawer-close");
    if (close) close.onclick = closeDrawer;
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && document.body.dataset.drawerOpen) closeDrawer();
      if (e.key === "Escape") document.body.classList.remove("ps-nav-open");
    });
    window.addEventListener("popstate", function () { state.pageId = currentPage(); renderNav(); renderHero(); });
    window.addEventListener("hashchange", function () { state.pageId = currentPage(); renderNav(); renderHero(); });
    window.addEventListener("workspacechange", function () { state.pageId = currentPage(); renderNav(); });
  }

  function mount() {
    if (document.getElementById("ps-app")) return;
    buildShell();
    bindEvents();
    loadSession();
    loadStores();
  }

  window.AI1PageShell = {
    pages: PAGES,
    catalogPages: CATALOG_IDS,
    getPageId: function () { return state.pageId; },
    getScope: getScope,
    getStores: function () { return state.stores.slice(); },
    getProduct: function () { return state.product; },
    setProductContext: setProductContext,
    refreshStores: loadStores,
    openDrawer: openDrawer,
    closeDrawer: closeDrawer,
    changeStore: changeStore,
    escape: esc
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();