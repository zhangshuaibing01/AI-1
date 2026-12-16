/* P08-UI-001 统一产品目录（02–08 共用）。真实读取 /api/products 与 children 接口，不伪造数据、不默认选择产品。 */
import { createProductContext } from "/product-context.js";

(function () {
  "use strict";
  if (window.AI1Catalog) return;
  var state = {
    stores: [], tags: [], storeId: "", site: "", q: "", tagId: "",
    items: [], children: {}, expanded: {}, total: 0, loading: false, error: "", unauthorized: "",
    requestVersion: 0, collapsed: false, tagsError: "", overviewError: ""
  };
  var qTimer = null;

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function shell() { return window.AI1PageShell; }
  function api(path) {
    return fetch(path, { credentials: "same-origin", cache: "no-store" }).then(function (r) {
      if (r.status === 401) return Promise.reject({ code: "unauthorized", message: "未登录或会话已失效" });
      if (r.status === 403) return Promise.reject({ code: "unauthorized", message: "权限不足，无法读取产品目录" });
      return r.json().then(function (d) {
        if (!r.ok || d.success === false) return Promise.reject({ code: r.status === 404 ? "not_found" : "error", message: d.message || "请求失败" });
        return d;
      });
    });
  }
  function isCatalogPage() {
    var s = shell();
    return s && s.catalogPages.indexOf(s.getPageId()) >= 0;
  }
  function mount() {
    var slot = document.getElementById("ps-catalog-slot");
    if (!slot) return;
    if (!isCatalogPage()) { slot.innerHTML = ""; return; }
    slot.innerHTML =
      '<div class="ps-catalog" id="ps-catalog">' +
        '<div class="ps-cat-head"><b>产品目录</b><button type="button" class="ps-cat-toggle" id="ps-cat-toggle">收起</button></div>' +
        '<div class="ps-cat-body">' +
          '<div class="ps-cat-scope" id="ps-cat-scope">读取授权范围…</div>' +
          '<select class="ps-cat-filter" id="ps-cat-store" aria-label="店铺筛选"><option value="">全部/请选择店铺</option></select>' +
          '<select class="ps-cat-filter" id="ps-cat-site" aria-label="站点筛选"><option value="">全部站点</option></select>' +
          '<input class="ps-cat-filter" id="ps-cat-q" type="search" placeholder="搜索 ASIN / SKU / MSKU / 人工品名" aria-label="搜索产品" />' +
          '<select class="ps-cat-filter" id="ps-cat-tag" aria-label="标签筛选"><option value="">全部标签</option></select>' +
          '<div class="ps-cat-list" id="ps-cat-list"><div class="ps-cat-state">请选择店铺后加载产品目录</div></div>' +
        '</div>' +
      '</div>';
    document.getElementById("ps-cat-toggle").onclick = function () {
      state.collapsed = !state.collapsed;
      var row = document.getElementById("ps-body-row");
      if (row) row.classList.toggle("catalog-collapsed", state.collapsed);
      this.textContent = state.collapsed ? "展开" : "收起";
    };
    document.getElementById("ps-cat-store").onchange = function (e) {
      var s = shell(); if (s) s.changeStore(e.target.value);
    };
    document.getElementById("ps-cat-site").onchange = function (e) {
      state.site = e.target.value;
      renderStoreOptions();
      var stores = filteredStores();
      if (state.storeId && !stores.some(function (x) { return x.store_id === state.storeId; })) {
        var s = shell(); if (s) s.changeStore(stores[0] ? stores[0].store_id : "");
      }
    };
    document.getElementById("ps-cat-q").oninput = function (e) {
      state.q = e.target.value.trim();
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { loadProducts(); }, 220);
    };
    document.getElementById("ps-cat-tag").onchange = function (e) { state.tagId = e.target.value; loadProducts(); };
    document.getElementById("ps-cat-list").onclick = onListClick;
    loadOverview();
  }

  function filteredStores() {
    if (!state.site) return state.stores;
    return state.stores.filter(function (s) { return String(s.marketplace_id || s.country_code || "").toUpperCase() === state.site; });
  }
  function renderStoreOptions() {
    var storeSel = document.getElementById("ps-cat-store");
    var siteSel = document.getElementById("ps-cat-site");
    if (!storeSel || !siteSel) return;
    var sites = Array.from(new Set(state.stores.map(function (s) { return String(s.marketplace_id || s.country_code || "").toUpperCase(); }).filter(Boolean))).sort();
    siteSel.innerHTML = '<option value="">全部站点</option>' + sites.map(function (x) { return '<option value="' + esc(x) + '"' + (x === state.site ? " selected" : "") + '>' + esc(x) + "</option>"; }).join("");
    var stores = filteredStores();
    storeSel.innerHTML = '<option value="">请选择店铺</option>' + stores.map(function (s) {
      return '<option value="' + esc(s.store_id) + '"' + (s.store_id === state.storeId ? " selected" : "") + ">" + esc(s.store_name || s.store_id) + "</option>";
    }).join("");
  }

  function loadOverview() {
    api("/api/products/overview").then(function (d) {
      state.stores = Array.isArray(d.stores) ? d.stores : [];
      state.tags = Array.isArray(d.tags) ? d.tags : [];
      state.overviewError = "";
      var s = shell();
      var scope = s ? s.getScope() : null;
      state.storeId = scope && scope.ok ? scope.scope.store_id : ((scope && scope.store) ? scope.store.store_id : "");
      renderStoreOptions();
      renderTagOptions();
      renderScope();
      if (state.storeId) loadProducts();
      renderList();
    }).catch(function (e) {
      state.overviewError = e.message || "产品目录读取失败";
      renderScope();
      renderList();
    });
  }
  function renderTagOptions() {
    var sel = document.getElementById("ps-cat-tag");
    if (!sel) return;
    sel.innerHTML = '<option value="">全部标签</option>' + state.tags.map(function (t) {
      return '<option value="' + esc(t.id) + '"' + (state.tagId === t.id ? " selected" : "") + ">" + esc(t.name) + "</option>";
    }).join("");
  }
  function renderScope() {
    var box = document.getElementById("ps-cat-scope");
    if (!box) return;
    var s = shell();
    var scope = s ? s.getScope() : null;
    if (state.overviewError) { box.textContent = "接口异常：" + state.overviewError; box.className = "ps-cat-scope"; return; }
    if (!scope || !scope.ok) {
      state.unauthorized = (scope && scope.message) || "未选择已授权店铺/客户";
      box.textContent = "未授权/未配置：" + state.unauthorized;
      box.className = "ps-cat-scope";
      return;
    }
    state.unauthorized = "";
    box.textContent = "客户 " + scope.scope.entity_id + " · 店铺 " + (scope.store.store_name || scope.store.store_id) + " · 站点 " + scope.scope.marketplace + " · " + scope.scope.connection;
  }

  function loadProducts() {
    var s = shell();
    var scope = s ? s.getScope() : null;
    state.storeId = scope && scope.ok ? scope.scope.store_id : ((scope && scope.store) ? scope.store.store_id : "");
    renderScope();
    if (!scope || !scope.ok) { state.items = []; state.total = 0; state.children = {}; state.expanded = {}; renderList(); return Promise.resolve(); }
    var version = ++state.requestVersion;
    state.loading = true; state.error = ""; state.unauthorized = "";
    renderList();
    var qs = "store_id=" + encodeURIComponent(state.storeId) +
      "&q=" + encodeURIComponent(state.q) +
      "&tag_id=" + encodeURIComponent(state.tagId) +
      "&offset=0&limit=60";
    return api("/api/products?" + qs).then(function (d) {
      if (version !== state.requestVersion) return;
      if (!Array.isArray(d.items) || d.items.some(function (x) { return x.store_id !== state.storeId; })) {
        throw { code: "identity_conflict", message: "返回产品店铺与当前授权店铺不一致，已拒绝展示" };
      }
      state.items = d.items;
      state.total = d.total || d.items.length;
      state.children = {};
      state.expanded = {};
      state.loading = false;
      renderList();
    }).catch(function (e) {
      if (version !== state.requestVersion) return;
      state.loading = false;
      state.items = []; state.children = {}; state.expanded = {};
      if (e && e.code === "unauthorized") state.unauthorized = e.message || "权限不足";
      else state.error = (e && e.message) || "产品目录加载失败";
      renderList();
    });
  }

  function nodeKind(item) {
    if (item.node_type === "standalone") return '<span class="ps-cat-badge standalone">独立</span>';
    if (item.node_type === "pending") return '<span class="ps-cat-badge pending">待识别</span>';
    return "";
  }
  function productRow(item, isChild) {
    var s = shell();
    var current = s && s.getProduct();
    var active = current && current.product_id === item.id ? " active" : "";
    var expandable = item.node_type === "parent" && Number(item.child_count) > 0;
    var open = !!state.expanded[item.id];
    var exp = expandable ? '<button type="button" class="ps-cat-exp" data-exp="' + esc(item.id) + '" aria-label="展开或收起子ASIN">' + (open ? "▾" : "▸") + "</button>" : "";
    var name = item.display_name || item.asin || item.sku || "未命名产品";
    return '<div class="ps-cat-item' + (isChild ? " child" : "") + active + '" data-product-id="' + esc(item.id) + '" role="button" tabindex="0">' +
      '<div class="ps-cat-line"><span class="ps-cat-name">' + exp + esc(name) + "</span>" + nodeKind(item) + "</div>" +
      '<div class="ps-cat-meta">ASIN ' + esc(item.asin || "—") + " · SKU " + esc(item.sku || "—") + " · MSKU " + esc(item.sku || "—") + "</div>" +
      "</div>";
  }
  function renderList() {
    var box = document.getElementById("ps-cat-list");
    if (!box) return;
    if (state.overviewError) { box.innerHTML = '<div class="ps-cat-state error">产品目录接口异常：' + esc(state.overviewError) + "</div>"; return; }
    if (state.unauthorized) { box.innerHTML = '<div class="ps-cat-state error">权限不足或未授权：' + esc(state.unauthorized) + "</div>"; return; }
    if (!state.storeId) { box.innerHTML = '<div class="ps-cat-state">未选择店铺。请先在顶部工作栏选择已授权店铺；未配置客户/站点时不会默认加载。</div>'; return; }
    if (state.loading) { box.innerHTML = '<div class="ps-cat-state">正在加载产品目录…</div>'; return; }
    if (state.error) { box.innerHTML = '<div class="ps-cat-state error">' + esc(state.error) + '</div><div style="text-align:center"><button class="btn btn-ghost btn-sm" id="ps-cat-retry" type="button">重试</button></div>'; var r = document.getElementById("ps-cat-retry"); if (r) r.onclick = loadProducts; return; }
    if (!state.items.length) { box.innerHTML = '<div class="ps-cat-state">' + (state.q || state.tagId ? "没有匹配的产品" : "该店铺暂无已同步产品。请先在产品运营中心同步店铺。") + "</div>"; return; }
    var html = state.items.map(function (it) {
      var h = productRow(it, false);
      if (it.node_type === "parent" && state.expanded[it.id] && state.children[it.id]) {
        h += state.children[it.id].map(function (c) { return productRow(c, true); }).join("");
      }
      return h;
    }).join("");
    box.innerHTML = html + '<div class="ps-cat-scope" style="border:0;margin-top:4px">当前显示 ' + state.items.length + " / " + state.total + " 条顶层产品（按店铺与授权范围分页）</div>";
  }

  function onListClick(e) {
    var exp = e.target.closest("[data-exp]");
    if (exp) {
      e.stopPropagation();
      var id = exp.dataset.exp;
      if (state.expanded[id]) { state.expanded[id] = false; renderList(); return; }
      exp.textContent = "…";
      api("/api/products/" + encodeURIComponent(id) + "/children?offset=0&limit=100").then(function (d) {
        var parent = state.items.filter(function (x) { return x.id === id; })[0];
        var items = Array.isArray(d.items) ? d.items : [];
        if (items.some(function (x) { return x.store_id !== state.storeId; })) throw new Error("子产品店铺不一致，已拒绝展示");
        state.children[id] = items;
        state.expanded[id] = true;
        renderList();
        void parent;
      }).catch(function (err) {
        exp.textContent = "▸";
        state.error = err.message || "子 ASIN 加载失败";
        renderList();
      });
      return;
    }
    var row = e.target.closest("[data-product-id]");
    if (!row) return;
    selectProduct(row.dataset.productId);
  }

  function selectProduct(productId) {
    var s = shell();
    var scope = s ? s.getScope() : null;
    if (!scope || !scope.ok) { renderScope(); renderList(); return; }
    var all = [];
    state.items.forEach(function (it) { all.push(it); (state.children[it.id] || []).forEach(function (c) { all.push(c); }); });
    var item = all.filter(function (x) { return x.id === productId; })[0];
    if (!item) return;
    if (item.store_id !== scope.scope.store_id) {
      showCatalogMessage("产品身份冲突：所选产品不属于当前授权店铺，已拒绝切换", "identity_conflict");
      return;
    }
    var relation = item.node_type === "parent" ? "parent" : item.node_type === "child" ? "child" : item.node_type === "standalone" ? "standalone" : "unknown";
    var ctxRes = createProductContext({
      product_id: item.id, asin: item.asin, parent_asin: item.parent_asin, sku: item.sku, msku: item.sku, fnsku: item.fnsku,
      display_name: item.display_name, relation_type: relation, scope: scope.scope
    }, scope.scope, true);
    if (!ctxRes.ok) { showCatalogMessage(ctxRes.message || "产品身份解析失败", ctxRes.status); return; }
    s.setProductContext(ctxRes.context);
    renderList();
    var url = new URL(location.href);
    if (location.pathname === "/product") {
      url.searchParams.set("id", item.id);
      location.href = url.pathname + url.search;
      return;
    }
    if (location.pathname === "/calendar") url.searchParams.set("id", item.id);
    else if (location.pathname === "/products") url.searchParams.set("id", item.id);
    history.replaceState(null, "", url);
    window.dispatchEvent(new CustomEvent("ai1:product-selected", { detail: { context: ctxRes.context, item: item, source: "catalog" } }));
    if (location.pathname === "/products" || location.pathname === "/calendar") {
      // 保持当前页不刷新，由 page-workspaces 消费上下文；详情抽屉可查看完整字段。
    }
  }
  function showCatalogMessage(msg, status) {
    var box = document.getElementById("ps-cat-list");
    if (box) box.innerHTML = '<div class="ps-cat-state error" data-status="' + esc(status) + '">' + esc(msg) + "</div>";
  }

  function loadContextFromUrl() {
    var q = new URL(location.href).searchParams;
    var id = q.get("id") || q.get("product_id") || "";
    var s = shell();
    if (!id || !s) return;
    var scope = s.getScope();
    if (!scope || !scope.ok) return;
    api("/api/operations/product/" + encodeURIComponent(id) + "?period=14").then(function (d) {
      var p = d.detail && d.detail.product;
      if (!p) throw new Error("产品不存在或已失效");
      if (p.store_id !== scope.scope.store_id) {
        s.setProductContext(null);
        var url = new URL(location.href); url.searchParams.delete("id"); url.searchParams.delete("product_id");
        history.replaceState(null, "", url);
        window.dispatchEvent(new CustomEvent("ai1:context-cleared", { detail: { status: "identity_conflict", message: "URL 产品与当前授权店铺不一致，已清除旧上下文" } }));
        return;
      }
      var relation = p.node_type === "parent" ? "parent" : p.node_type === "child" ? "child" : p.node_type === "standalone" ? "standalone" : "unknown";
      var ctxRes = createProductContext({ product_id: p.id, asin: p.asin, parent_asin: p.parent_asin, sku: p.sku, msku: p.sku, fnsku: p.fnsku, display_name: p.display_name, relation_type: relation, scope: scope.scope }, scope.scope, true);
      if (ctxRes.ok) { s.setProductContext(ctxRes.context); renderList(); }
    }).catch(function (e) {
      s.setProductContext(null);
      var url = new URL(location.href); url.searchParams.delete("id"); url.searchParams.delete("product_id");
      history.replaceState(null, "", url);
      window.dispatchEvent(new CustomEvent("ai1:context-cleared", { detail: { status: "not_found", message: e.message || "产品不可访问，已清除旧上下文" } }));
    });
  }

  function bindShellEvents() {
    window.addEventListener("ai1:stores-loaded", function (e) {
      var d = e.detail || {};
      if (d.error) { state.overviewError = d.error; renderScope(); renderList(); return; }
      state.stores = d.stores || [];
      var s = shell(); var scope = s ? s.getScope() : null;
      state.storeId = scope && scope.ok ? scope.scope.store_id : ((scope && scope.store) ? scope.store.store_id : "");
      renderStoreOptions(); renderScope();
      if (state.storeId && scope && scope.ok) {
        loadProducts();
        var key = state.storeId + "|" + (scope && scope.ok ? scope.scope.marketplace : "");
        if (state.contextLoadedFor !== key) { state.contextLoadedFor = key; loadContextFromUrl(); }
      } else { state.items = []; renderList(); }
    });
    window.addEventListener("ai1:scope-changed", function () {
      var s = shell(); var scope = s ? s.getScope() : null;
      state.storeId = scope && scope.ok ? scope.scope.store_id : ((scope && scope.store) ? scope.store.store_id : "");
      state.items = []; state.children = {}; state.expanded = {}; state.error = ""; state.q = ""; state.tagId = "";
      var q = document.getElementById("ps-cat-q"); if (q) q.value = "";
      var tag = document.getElementById("ps-cat-tag"); if (tag) tag.value = "";
      renderStoreOptions(); renderScope(); renderList();
      if (state.storeId && scope && scope.ok) loadProducts();
      window.dispatchEvent(new CustomEvent("ai1:context-cleared", { detail: { status: "scope_changed", message: "已切换店铺/授权范围，旧请求与旧产品上下文已清除" } }));
    });
    window.addEventListener("ai1:product-context", function () { renderList(); });
    window.addEventListener("ai1:product-selected", function () { renderList(); });
    window.addEventListener("ai1:context-cleared", function () { renderList(); });
  }

  window.AI1Catalog = {
    reload: loadProducts,
    selectProduct: selectProduct,
    getState: function () { return { storeId: state.storeId, items: state.items, children: state.children, loading: state.loading, error: state.error, unauthorized: state.unauthorized }; }
  };

  function start() {
    var slot = document.getElementById("ps-catalog-slot");
    if (!shell() || !slot) { setTimeout(start, 30); return; }
    mount();
  }
  window.addEventListener("ai1:shell-ready", function () {
    if (!document.getElementById("ps-catalog") && isCatalogPage()) start();
  });
  bindShellEvents();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
