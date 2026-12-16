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
    { id: "12", name: "软件对接中心", href: "/#/integrations", sections: ["软件接入", "客户与店铺", "数据能力与映射", "接口权限", "测试与运行记录", "模型配置"] }
  ];
  // 09-12 二级功能唯一定义：id/label/route/section_id；与 00_PROJECT/page-registry.json 的 subnav 保持镜像，自动化测试强制校验。
  var SUBNAV = {
    "09": [
      { id: "queue", label: "执行队列", route: "/intel#tasks", section_id: "S1_EXECUTION_QUEUE", state: "wired" },
      { id: "task-config", label: "任务配置", route: "/intel#tasks/config", section_id: "S2_TASK_CONFIG", state: "wired" },
      { id: "inspections", label: "巡检配置", route: "/intel#inspections", section_id: "S3_INSPECTION_CONFIG", state: "wired" },
      { id: "strategy", label: "AI处理策略", route: "/intel#strategy", section_id: "S4_AI_STRATEGY", state: "defined" },
      { id: "exceptions", label: "异常处理", route: "/intel#exceptions", section_id: "S5_EXCEPTION", state: "wired" },
      { id: "runs", label: "执行记录", route: "/intel#runs", section_id: "S6_RUN_RECORDS", state: "wired" }
    ],
    "10": [
      { id: "knowledge", label: "知识管理", route: "/intel#knowledge", section_id: "S1_KNOWLEDGE", state: "wired" },
      { id: "rules", label: "规则管理", route: "/intel#knowledge/rules", section_id: "S2_RULES", state: "wired" },
      { id: "organize", label: "AI知识整理", route: "/intel#knowledge/organize", section_id: "S3_AI_ORGANIZE", state: "wired" },
      { id: "review", label: "审核与版本", route: "/intel#knowledge/review", section_id: "S4_REVIEW_VERSION", state: "wired" },
      { id: "calls", label: "调用记录", route: "/intel#knowledge/calls", section_id: "S5_CALL_RECORDS", state: "defined" }
    ],
    "11": [
      { id: "chat", label: "AI对话", route: "/intel#assistant", section_id: "S1_AI_CHAT", state: "wired" },
      { id: "access", label: "AI接入管理", route: "/ai", section_id: "S2_AI_ACCESS", state: "wired" },
      { id: "capability", label: "AI能力配置", route: "/intel#assistant/capability", section_id: "S3_CAPABILITY", state: "wired" },
      { id: "strategy", label: "调用策略", route: "/intel#assistant/strategy", section_id: "S4_CALL_STRATEGY", state: "wired" },
      { id: "budget", label: "费用与预算", route: "/intel#assistant/budget", section_id: "S5_COST_BUDGET", state: "wired" },
      { id: "logs", label: "调用记录", route: "/intel#assistant/logs", section_id: "S6_CALL_RECORDS", state: "wired" }
    ],
    "12": [
      { id: "software", label: "软件接入", route: "/#/integrations?section=software", section_id: "S1_SOFTWARE_ACCESS", state: "wired" },
      { id: "customers", label: "客户与店铺", route: "/#/integrations?section=customers", section_id: "S2_CUSTOMERS_STORES", state: "wired" },
      { id: "capabilities", label: "数据能力与映射", route: "/#/integrations?section=capabilities", section_id: "S3_CAPABILITY_MAPPING", state: "wired" },
      { id: "permissions", label: "接口权限", route: "/#/integrations?section=permissions", section_id: "S4_API_PERMISSIONS", state: "wired" },
      { id: "tests", label: "测试与运行记录", route: "/#/integrations?section=tests", section_id: "S5_TEST_RUN_RECORDS", state: "wired" },
      { id: "model-config", label: "模型配置", route: "/model-config.html", section_id: "S6_MODEL_CONFIG", state: "wired" }
    ]
  };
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
      var h = location.hash.replace(/^#/, "").split("?")[0];
      var root = h.split("/")[0];
      if (root === "knowledge" || root === "rules") return "10";
      if (root === "assistant") return "11";
      return "09";
    }
    if (path === "/" && /^#\/integrations(\/|\?|$)/.test(location.hash)) return "12";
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
      '<a class="ps-nav-item" href="/#/settings?section=security" data-system="security">⚿ 系统登录账号与安全</a>' +
      '<a class="ps-nav-item" href="/#/logs" data-system="logs">▤ 系统运行日志</a>';
    var note = el("div", "ps-nav-note", "系统层仅保留以上三项；业务功能统一归口 01–12，历史链接保留兼容。");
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
    var currentHash = location.hash || "";
    document.querySelectorAll(".ps-nav-foot .ps-nav-item").forEach(function (a) {
      var active = false;
      if (location.pathname === "/" || location.pathname === "/index.html") {
        if (a.dataset.system === "settings") active = /^#\/settings(?![?].*section=security)/.test(currentHash);
        if (a.dataset.system === "security") active = /^#\/settings\?section=security/.test(currentHash);
        if (a.dataset.system === "logs") active = /^#\/logs(\/|\?|$)/.test(currentHash);
      }
      a.classList.toggle("active", active);
    });
    var page = pageById(state.pageId);
    document.getElementById("ps-page-no").textContent = page.id;
    document.getElementById("ps-page-title").textContent = page.name;
    document.title = page.name + " · AI-1";
    renderSubnav();
  }

  function currentSubnavId(pageId) {
    var path = location.pathname.replace(/\.html$/, "");
    if (pageId === "12") {
      if (path === "/model-config") return "model-config";
      var hash = location.hash || "";
      var m = hash.match(/^#\/integrations\/?(?:\?([^#]*))?/);
      if (m) {
        var q = new URLSearchParams(m[1] || "");
        var sec = q.get("section") || "software";
        var valid = ["software", "customers", "capabilities", "permissions", "tests"];
        return valid.indexOf(sec) >= 0 ? sec : "software";
      }
      return "software";
    }
    if (path === "/ai") return "access";
    if (path !== "/intel") return "";
    var raw = (location.hash || "").replace(/^#/, "").split("?")[0] || "tasks";
    if (raw === "workflows") return pageId === "09" ? "task-config" : "";
    if (raw === "tasks") return pageId === "09" ? "queue" : "";
    if (raw === "tasks/config") return pageId === "09" ? "task-config" : "";
    if (raw === "inspections") return pageId === "09" ? "inspections" : "";
    if (raw === "strategy") return pageId === "09" ? "strategy" : "";
    if (raw === "exceptions") return pageId === "09" ? "exceptions" : "";
    if (raw === "runs") return pageId === "09" ? "runs" : "";
    if (raw === "knowledge") return pageId === "10" ? "knowledge" : "";
    if (raw === "knowledge/rules") return pageId === "10" ? "rules" : "";
    if (raw === "knowledge/organize") return pageId === "10" ? "organize" : "";
    if (raw === "knowledge/review") return pageId === "10" ? "review" : "";
    if (raw === "knowledge/calls") return pageId === "10" ? "calls" : "";
    if (raw === "assistant") return pageId === "11" ? "chat" : "";
    if (raw === "assistant/capability") return pageId === "11" ? "capability" : "";
    if (raw === "assistant/strategy") return pageId === "11" ? "strategy" : "";
    if (raw === "assistant/budget") return pageId === "11" ? "budget" : "";
    if (raw === "assistant/logs") return pageId === "11" ? "logs" : "";
    if (pageId === "09") return "queue";
    if (pageId === "10") return "knowledge";
    if (pageId === "11") return "chat";
    return "";
  }

  function renderSubnav() {
    var box = document.getElementById("ps-subnav");
    if (!box) return;
    var page = pageById(state.pageId);
    if (["09", "10", "11", "12"].indexOf(page.id) < 0) { box.hidden = true; box.innerHTML = ""; return; }
    box.hidden = false;
    box.setAttribute("aria-label", page.name + "功能分区");
    var items = SUBNAV[page.id] || [];
    var activeId = currentSubnavId(page.id);
    box.innerHTML = items.map(function (it) {
      var active = it.id === activeId;
      return '<a href="' + esc(it.route) + '" class="ps-subnav-item' + (active ? " active" : "") + '" data-sub-id="' + esc(it.id) + '" data-section-id="' + esc(it.section_id) + '"' + (active ? ' aria-current="page"' : "") + '>' + esc(it.label) + "</a>";
    }).join("");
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
  function storeMappings(storeId) {
    return (state.audit.mapped || []).filter(function (m) { return m && m.store_id === storeId; });
  }
  function mappedEntities(storeId) {
    var seen = [];
    storeMappings(storeId).forEach(function (m) {
      (Array.isArray(m.entity_ids) ? m.entity_ids : []).forEach(function (id) { if (id && seen.indexOf(id) < 0) seen.push(id); });
    });
    return seen;
  }
  function getScope() {
    var s = selectedStore();
    if (!s) return { ok: false, status: "unauthorized", message: "尚未选择已授权店铺" };
    var marketplace = s.marketplace_id || s.country_code || "";
    var maps = storeMappings(s.store_id);
    if (!maps.length) return { ok: false, status: "unauthorized", message: "店铺未映射业务主体（客户），请先在第12页完成授权", store: s };
    var integrations = [];
    maps.forEach(function (m) { if (m.integration_key && integrations.indexOf(m.integration_key) < 0) integrations.push(m.integration_key); });
    if (!integrations.length) return { ok: false, status: "incomplete", message: "连接身份缺失，禁止默认使用未经确认的连接", store: s };
    if (integrations.length > 1) return { ok: false, status: "identity_conflict", message: "该店铺关联多个连接，连接身份未确认，禁止默认选择", store: s, entities: mappedEntities(s.store_id) };
    var entities = mappedEntities(s.store_id);
    if (!entities.length) return { ok: false, status: "unauthorized", message: "店铺未映射业务主体（客户），请先在第12页完成授权", store: s };
    if (!marketplace) return { ok: false, status: "incomplete", message: "店铺缺少站点字段", store: s };
    var chosen = state.scope && state.scope.entity_id ? state.scope.entity_id : "";
    if (entities.length > 1) {
      if (!chosen || entities.indexOf(chosen) < 0) {
        return { ok: false, status: "identity_conflict", code: "BUSINESS_ENTITY_CONFLICT", message: "该店铺关联多个业务主体，请明确选择合法业务主体后再访问业务数据", store: s, entities: entities, integration_key: integrations[0] };
      }
    } else {
      chosen = entities[0];
    }
    return {
      ok: true, status: "ok", store: s,
      scope: { entity_id: chosen, connection: integrations[0], integration_key: integrations[0], store_id: s.store_id, marketplace: String(marketplace).toUpperCase() }
    };
  }

  function renderContext() {
    var box = document.getElementById("ps-context-fields");
    if (!box) return;
    var s = selectedStore();
    var scopeInfo = getScope();
    var storeOptions = '<option value="">请选择店铺</option>' + state.stores.map(function (x) {
      return '<option value="' + esc(x.store_id) + '"' + (x.store_id === state.scope.store_id ? " selected" : "") + '>' + esc(x.store_name || x.store_id) + "</option>";
    }).join("");
    var entities = s ? mappedEntities(s.store_id) : [];
    var entityControl;
    if (!s) {
      entityControl = '<span class="ps-ctx-item"><span>客户</span><b>未选择</b></span>';
    } else if (!entities.length) {
      entityControl = '<span class="ps-ctx-item"><span>客户</span><b>未授权</b></span>';
    } else if (entities.length === 1) {
      entityControl = '<span class="ps-ctx-item" title="唯一有效授权映射"><span>客户</span><b>' + esc(entities[0]) + "</b></span>";
    } else {
      var selectedEntity = state.scope.entity_id || "";
      var eopts = '<option value="">请选择业务主体</option>' + entities.map(function (id) {
        return '<option value="' + esc(id) + '"' + (id === selectedEntity ? " selected" : "") + '>' + esc(id) + "</option>";
      }).join("");
      entityControl = '<label class="ps-ctx-item" title="多个有效授权映射，必须明确选择业务主体"><span>客户</span><select id="ps-entity-select" aria-label="当前业务主体">' + eopts + "</select></label>";
    }
    var siteText = s ? (s.marketplace_id || s.country_code || "缺失") : "—";
    var storeControl = state.overviewError
      ? '<span class="ps-ctx-item"><span>店铺</span><b>接口异常</b></span>'
      : '<label class="ps-ctx-item"><span>店铺</span><select id="ps-store-select" aria-label="当前店铺">' + storeOptions + "</select></label>";
    var connText = !s ? "未选择" : !scopeInfo.ok ? (scopeInfo.status === "identity_conflict" ? "待确认主体" : "未授权/未配置") : scopeInfo.scope.connection;
    box.innerHTML = entityControl + storeControl +
      '<span class="ps-ctx-item"><span>站点</span><b>' + esc(siteText) + "</b></span>" +
      '<span class="ps-ctx-item"><span>连接</span><b>' + esc(connText) + "</b></span>" +
      (s && scopeInfo.status === "identity_conflict" ? '<span class="ps-ctx-item" style="color:#b42318;border-color:#fecdca"><b>' + esc(scopeInfo.message || "身份冲突") + "</b></span>" : "");
    var sel = document.getElementById("ps-store-select");
    if (sel) sel.onchange = function () { changeStore(sel.value); };
    var esel = document.getElementById("ps-entity-select");
    if (esel) esel.onchange = function () { changeEntity(esel.value); };
  }

  function changeEntity(entityId) {
    var prev = state.scope && state.scope.entity_id || "";
    if (prev === (entityId || "")) return;
    state.scope = { store_id: state.scope.store_id || "", entity_id: entityId || "" };
    state.product = null;
    writeJSON("ai1.scope", state.scope);
    writeJSON("ai1.productContext", null);
    var url = new URL(location.href);
    url.searchParams.delete("id");
    url.searchParams.delete("product_id");
    history.replaceState(null, "", url);
    renderNav();
    renderContext();
    window.dispatchEvent(new CustomEvent("ai1:scope-changed", { detail: { scope: getScope(), previousStore: state.scope.store_id, previousEntity: prev } }));
  }

  function changeStore(storeId) {
    var prev = state.scope.store_id || "";
    if (prev === (storeId || "")) return;
    state.scope = { store_id: storeId || "", entity_id: "" };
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
        state.scope = { store_id: "", entity_id: "" };
        state.product = null;
        writeJSON("ai1.scope", state.scope);
        writeJSON("ai1.productContext", null);
      }
      // 业务主体被移除后清除旧选择与商品上下文，不默认回退到第一个主体。
      if (state.scope.entity_id && mappedEntities(state.scope.store_id).indexOf(state.scope.entity_id) < 0) {
        state.scope.entity_id = "";
        state.product = null;
        writeJSON("ai1.scope", state.scope);
        writeJSON("ai1.productContext", null);
      }
      // 刷新/深链恢复时重新校验本地缓存的商品上下文：授权/店铺/主体/连接不匹配立即清除。
      if (state.product) {
        var sc = getScope();
        if (!sc.ok || !state.product.store_id || state.product.store_id !== sc.scope.store_id || state.product.entity_id !== sc.scope.entity_id || state.product.marketplace !== sc.scope.marketplace || state.product.connection !== sc.scope.connection) {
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

  // 统一为同源 /api 请求附带已确认的授权上下文，配合服务端按 store_id + entity_id 强制校验。
  var nativeFetch = window.fetch ? window.fetch.bind(window) : null;
  if (nativeFetch && !window.__ai1ScopeFetchInstalled) {
    window.__ai1ScopeFetchInstalled = true;
    window.fetch = function (input, init) {
      try {
        var rawUrl = typeof input === "string" ? input : (input && input.url) || "";
        var isApi = rawUrl.indexOf("/api/") === 0 || rawUrl.indexOf(location.origin + "/api/") === 0;
        var sc = getScope();
        if (isApi && sc && sc.ok) {
          var headers = new Headers((init && init.headers) || (typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined));
          if (!headers.has("x-ai1-entity-id")) headers.set("x-ai1-entity-id", sc.scope.entity_id);
          if (!headers.has("x-ai1-integration-key")) headers.set("x-ai1-integration-key", sc.scope.connection);
          if (!headers.has("x-ai1-store-id")) headers.set("x-ai1-store-id", sc.scope.store_id);
          if (!headers.has("x-ai1-marketplace")) headers.set("x-ai1-marketplace", sc.scope.marketplace);
          init = Object.assign({}, init || {}, { headers: headers });
        }
      } catch (e) {}
      return nativeFetch(input, init);
    };
  }

  window.AI1PageShell = {
    pages: PAGES,
    subnav: SUBNAV,
    scopeHeaders: function () {
      var sc = getScope();
      if (!sc.ok) return {};
      return { "x-ai1-entity-id": sc.scope.entity_id, "x-ai1-integration-key": sc.scope.connection, "x-ai1-store-id": sc.scope.store_id, "x-ai1-marketplace": sc.scope.marketplace };
    },
    validateRegistry: function (registry) {
      if (!registry || !Array.isArray(registry.pages)) return ["registry.pages 缺失"];
      var errs = [];
      if (registry.pages.length !== PAGES.length) errs.push("一级页面数量不一致");
      PAGES.forEach(function (p, i) {
        var rp = registry.pages[i];
        if (!rp || rp.page_id !== p.id || rp.page_name !== p.name) errs.push("一级页面顺序/名称不一致: " + p.id);
      });
      Object.keys(SUBNAV).forEach(function (pid) {
        var rp = registry.pages.filter(function (x) { return x.page_id === pid; })[0] || {};
        var rs = rp.subnav || [];
        var local = SUBNAV[pid];
        if (rs.length !== local.length) errs.push("page " + pid + " 二级功能数量不一致");
        local.forEach(function (it, idx) {
          var x = rs[idx] || {};
          if (x.id !== it.id || x.label !== it.label || x.route !== it.route || x.section_id !== it.section_id) errs.push("page " + pid + " 二级功能不一致: " + it.id);
        });
      });
      return errs;
    },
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
    changeEntity: changeEntity,
    escape: esc
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
