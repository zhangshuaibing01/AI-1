/* 产品资料库：店铺 → 父 ASIN → 子 ASIN，只展示 SKU/ASIN/FNSKU 与标签 */
(function () {
  "use strict";

  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };

  const target = new URLSearchParams(location.search).get("view");
  const labels = new Map([["competitors","市场与竞品"],["ads","关键词与广告"],["profit","价格与利润"],["inventory","库存与货件"],["logs","运营记录"]]);
  const targetView = labels.has(target) ? "&view="+target : "";
  if (targetView) {
    document.querySelector(".pc-top h1").textContent=labels.get(target);
    document.querySelector(".pc-top .sub").textContent="请先选择店铺，再选择商品进入"+labels.get(target);
  }
  var csrfToken = null;
  var state = {
    stores: [],
    tags: [],
    stats: {},
    storeId: null,
    q: "",
    tagId: "",
    offset: 0,
    limit: 50,
    total: 0,
    items: [],
    expanded: {},
    children: {},
    syncing: false
  };

  function loadSession() {
    return fetch("/api/session", { credentials: "same-origin" })
      .then(function (r) { return r.json(); })
      .then(function (d) { csrfToken = d.csrf_token || null; });
  }

  function api(path, options) {
    var opts = options || {};
    var method = (opts.method || "GET").toUpperCase();
    var headers = Object.assign({ "content-type": "application/json" }, opts.headers || {});
    if (method !== "GET" && method !== "HEAD" && csrfToken) headers["x-csrf-token"] = csrfToken;
    return fetch(path, {
      method: method,
      headers: headers,
      credentials: "same-origin",
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
      if (res.status === 401) { location.href = "/login"; throw new Error("未登录"); }
      return res.json().then(function (data) {
        if (!res.ok || data.success === false) throw new Error(data.message || "请求失败");
        return data;
      });
    });
  }

  function banner(text, kind) {
    var el = document.getElementById("banner");
    el.className = "banner " + (kind || "info");
    el.textContent = text;
    if (kind === "info") setTimeout(function () { el.className = "banner"; }, 3000);
  }

  function tagChips(tags, productId) {
    var html = (tags || []).map(function (t) {
      return '<span class="tag" style="background:' + esc(t.color) + '" data-edit-tags="' + esc(productId) + '">' + esc(t.name) + "</span>";
    }).join("");
    return html + '<button class="tag-add" data-edit-tags="' + esc(productId) + '">+ 标签</button>';
  }

  function renderStores() {
    var box = document.getElementById("store-list");
    if (!state.stores.length) {
      box.innerHTML = '<div class="pc-empty">还没有店铺。点击「刷新店铺列表」从领星读取。</div>';
      return;
    }
    box.innerHTML = state.stores.map(function (s) {
      var active = s.store_id === state.storeId ? " active" : "";
      var status = s.sync_status === "syncing" ? "同步中…" : s.sync_status === "error" ? "同步失败" : s.product_count ? "已同步" : "未同步";
      return '<div class="store-item' + active + '" data-store="' + esc(s.store_id) + '">' +
        '<div class="name">' + esc(s.store_name) + "</div>" +
        '<div class="meta"><span>' + esc(s.country_code || "") + " · " + s.product_count + " 条</span><span>" + status + "</span></div>" +
        '<div class="meta"><span>' + (s.last_synced_at ? "最近 " + s.last_synced_at.slice(0, 16).replace("T", " ") : "未同步") + "</span></div>" +
        "</div>";
    }).join("");
  }

  function renderStats() {
    var st = state.stats || {};
    document.getElementById("stats").innerHTML =
      "<span>全库：父 ASIN " + (st.parents || 0) + "</span>" +
      "<span>子 ASIN " + (st.children || 0) + "</span>" +
      "<span>独立产品 " + (st.standalone || 0) + "</span>" +
      "<span>待识别 " + (st.pending || 0) + "</span>" +
      "<span>当前店铺 " + state.total + " 条（父/独立/待识别）</span>";
  }

  function kindBadge(item) {
    if (item.node_type === "standalone") return '<span class="node-kind standalone">独立</span>';
    if (item.node_type === "pending") return '<span class="node-kind pending">待识别</span>';
    return "";
  }

  function rowHtml(item, isChild) {
    var expandable = item.node_type === "parent" && item.child_count > 0;
    var open = !!state.expanded[item.id];
    var arrow = expandable ? '<button class="expander" data-toggle="' + esc(item.id) + '">' + (open ? "▾" : "▸") + "</button>" : "";
    var html = '<tr class="' + (isChild ? "child-row" : "") + '" data-id="' + esc(item.id) + '">' +
      '<td data-label="品名"><span class="name-view' + (item.display_name ? '' : ' empty') + '" data-edit-name="' + esc(item.id) + '">' + esc(item.display_name || '填写品名') + '</span></td>' +
      '<td class="mono" data-label="SKU">' + (isChild ? '<span style="display:inline-block;width:12px"></span>' : arrow) + esc(item.sku || "") + "</td>" +
      '<td class="mono" data-label="ASIN">' + esc(item.asin || "") + kindBadge(item) + "</td>" +
      '<td class="mono" data-label="FNSKU">' + esc(item.fnsku || "") + "</td>" +
      '<td data-label="标签">' + tagChips(item.tags, item.id) + "</td>" +
      '<td data-label="子体数">' + (item.node_type === "parent" ? item.child_count : "") + '<a class="op-link" href="/product?id=' + encodeURIComponent(item.id) + targetView + '">' + (labels.get(target)||"运营") + '</a></td>' +
      "</tr>";
    if (expandable && open && state.children[item.id]) {
      html += state.children[item.id].map(function (c) { return rowHtml(c, true); }).join("");
    }
    return html;
  }

  function renderRows() {
    var box = document.getElementById("rows");
    if (!state.storeId) { box.innerHTML = '<tr><td colspan="6" class="pc-empty">请选择左侧店铺</td></tr>'; return; }
    if (!state.items.length) {
      box.innerHTML = '<tr><td colspan="6" class="pc-empty">' +
        (state.q || state.tagId ? "没有匹配的产品" : "该店铺还没有产品数据，点击「同步当前店铺」") + "</td></tr>";
      return;
    }
    box.innerHTML = state.items.map(function (i) { return rowHtml(i, false); }).join("");
    var more = document.getElementById("more-wrap");
    more.style.display = state.items.length < state.total ? "block" : "none";
  }

  var overviewVersion = 0;
  var listVersion = 0;
  var scopeVersion = 0;

  function resetScope() {
    scopeVersion++;
    listVersion++;
    state.items = [];
    state.total = 0;
    state.offset = 0;
    state.children = {};
    state.expanded = {};
    document.getElementById("more-wrap").style.display = "none";
    renderRows();
    renderStats();
  }

  function selectStore(id) {
    clearTimeout(timer);
    state.storeId = id;
    state.q = "";
    state.tagId = "";
    tagTarget = null;
    document.getElementById("tag-mask").classList.remove("show");
    document.getElementById("q").value = "";
    document.getElementById("tag-filter").value = "";
    resetScope();
    renderStores();
  }

  function loadOverview() {
    var version = ++overviewVersion;
    return api("/api/products/overview").then(function (d) {
      if (version !== overviewVersion) return;
      state.stores = d.stores || [];
      state.tags = d.tags || [];
      state.stats = d.stats || {};
      var shellScope = window.AI1PageShell ? window.AI1PageShell.getScope() : null;
      var shellStore = shellScope && shellScope.store ? shellScope.store.store_id : "";
      if (shellScope && !shellScope.ok && !shellStore) {
        if (state.storeId) selectStore(null);
      } else if (shellStore) {
        state.storeId = shellStore;
      } else if (state.storeId && !state.stores.some(function (s) { return s.store_id === state.storeId; })) {
        selectStore(null);
      }
      renderStores();
      renderTagFilter();
      renderStats();
    });
  }

  window.addEventListener("ai1:scope-changed", function () {
    var shellScope = window.AI1PageShell ? window.AI1PageShell.getScope() : null;
    var id = shellScope && shellScope.store ? shellScope.store.store_id : "";
    selectStore(id);
    if (id) loadProducts(true).catch(function () {});
  });

  function renderTagFilter() {
    var sel = document.getElementById("tag-filter");
    sel.innerHTML = '<option value="">全部标签</option>' + state.tags.map(function (t) {
      return '<option value="' + esc(t.id) + '"' + (state.tagId === t.id ? " selected" : "") + ">" + esc(t.name) + "</option>";
    }).join("");
  }

  function loadProducts(reset) {
    if (!state.storeId) return Promise.resolve();
    if (reset) {
      resetScope();
      document.getElementById("rows").innerHTML = '<tr><td colspan="6" class="pc-empty">正在加载…</td></tr>';
    } else { state.offset = state.items.length; }
    var version = ++listVersion;
    var qs = "store_id=" + encodeURIComponent(state.storeId) +
      "&q=" + encodeURIComponent(state.q) +
      "&tag_id=" + encodeURIComponent(state.tagId) +
      "&offset=" + state.offset + "&limit=" + state.limit;
    return api("/api/products?" + qs).then(function (d) {
      if (version !== listVersion) return;
      if (!Array.isArray(d.items) || d.items.some(function (item) { return item.store_id !== state.storeId; })) {
        throw Error("产品店铺不匹配，请刷新");
      }
      state.total = d.total || 0;
      state.items = reset ? d.items : state.items.concat(d.items);
      renderRows();
      renderStats();
    }).catch(function (e) {
      if (version !== listVersion) return;
      if (reset) document.getElementById("rows").innerHTML = '<tr><td colspan="6" class="pc-empty">产品加载失败，请重试</td></tr>';
      banner(e.message, "error");
    });
  }

  function loadChildren(parentId) {
    var scope = scopeVersion;
    return api("/api/products/" + parentId + "/children?limit=200").then(function (d) {
      if (scope !== scopeVersion) return;
      if (!Array.isArray(d.items) || d.items.some(function (item) {
        return item.store_id !== state.storeId || item.parent_id !== parentId;
      })) throw Error("子体归属不匹配，请刷新");
      state.children[parentId] = d.items;
    }).catch(function (e) {
      if (scope !== scopeVersion) return;
      state.expanded[parentId] = false;
      throw e;
    });
  }

  function syncStore(storeId, label) {
    var offset = 0;
    var jobId = "";
    var total = 0;
    var bar = document.getElementById("sync-bar");
    bar.style.display = "block";
    bar.firstElementChild.style.width = "0%";
    function step() {
      return api("/api/products/sync", { method: "POST", body: { store_id: storeId, offset: offset, job_id: jobId } })
        .then(function (d) {
          var p = d.progress;
          jobId = p.job_id; total = p.total || 0; offset = p.offset;
          var pct = total ? Math.min(100, Math.round((offset / total) * 100)) : 10;
          bar.firstElementChild.style.width = pct + "%";
          banner("正在同步 " + (label || storeId) + "：" + offset + " / " + total, "info");
          if (!p.done) return step();
          bar.style.display = "none";
          banner("同步完成：" + (label || storeId) + "，共 " + total + " 条", "info");
          return loadOverview().then(function () { return loadProducts(true); });
        });
    }
    return step().catch(function (e) {
      bar.style.display = "none";
      banner(e.message, "error");
      throw e;
    });
  }

  /* ----------------------------- 标签 ----------------------------- */

  var tagTarget = null;

  function openTagModal(productId, title) {
    tagTarget = productId;
    document.getElementById("tag-title").textContent = "设置标签 · " + (title || "");
    renderTagOptions();
    document.getElementById("tag-mask").classList.add("show");
  }

  function renderTagOptions() {
    var box = document.getElementById("tag-options");
    if (!state.tags.length) { box.innerHTML = '<div class="pc-empty">还没有标签，先在「标签管理」新增。</div>'; return; }
    var current = {};
    var item = findItem(tagTarget);
    (item && item.tags ? item.tags : []).forEach(function (t) { current[t.id] = true; });
    box.innerHTML = state.tags.map(function (t) {
      return '<label class="tag-row"><input type="checkbox" data-tag="' + esc(t.id) + '"' + (current[t.id] ? " checked" : "") + " />" +
        '<span class="tag-dot" style="background:' + esc(t.color) + '"></span><span>' + esc(t.name) + "</span></label>";
    }).join("");
  }

  function findItem(id) {
    for (var i = 0; i < state.items.length; i++) if (state.items[i].id === id) return state.items[i];
    var keys = Object.keys(state.children);
    for (var k = 0; k < keys.length; k++) {
      var arr = state.children[keys[k]] || [];
      for (var j = 0; j < arr.length; j++) if (arr[j].id === id) return arr[j];
    }
    return null;
  }

  function refreshItemTags(id) {
    return api("/api/products/" + id).then(function (d) {
      var item = findItem(id);
      if (item) {
        return api("/api/products/" + id + "/children?limit=1").catch(function () { return null; }).then(function () {
          return null;
        });
      }
      return null;
    });
  }

  /* --------------------------- 标签管理 --------------------------- */

  function renderTagManage() {
    var box = document.getElementById("tag-rows");
    box.innerHTML = state.tags.map(function (t) {
      return '<div class="tm-row" data-tag-row="' + esc(t.id) + '">' +
        '<input type="color" value="' + esc(t.color) + '" data-color="' + esc(t.id) + '" />' +
        '<input type="text" value="' + esc(t.name) + '" data-name="' + esc(t.id) + '" maxlength="20" />' +
        '<button class="btn btn-ghost btn-sm" data-save-tag="' + esc(t.id) + '">保存</button>' +
        '<button class="btn btn-ghost btn-sm" data-del-tag="' + esc(t.id) + '">删除</button>' +
        "</div>";
    }).join("");
  }

  /* ----------------------------- 事件 ----------------------------- */

  document.getElementById("store-list").addEventListener("click", function (ev) {
    var el = ev.target.closest("[data-store]");
    if (!el) return;
    selectStore(el.getAttribute("data-store"));
    loadProducts(true);
  });

  document.getElementById("rows").addEventListener("click", function (ev) {
    var toggle = ev.target.closest("[data-toggle]");
    if (toggle) {
      var id = toggle.getAttribute("data-toggle");
      if (state.expanded[id]) {
        state.expanded[id] = false;
        renderRows();
        return;
      }
      state.expanded[id] = true;
      var done = function () { renderRows(); };
      if (state.children[id]) { done(); return; }
      loadChildren(id).then(done).catch(function (e) { banner(e.message, "error"); });
      return;
    }
    var tagBtn = ev.target.closest("[data-edit-tags]");
    if (tagBtn) {
      var pid = tagBtn.getAttribute("data-edit-tags");
      var item = findItem(pid);
      openTagModal(pid, item ? (item.asin || item.sku || "") : "");
    }
  });

  document.getElementById("tag-options").addEventListener("change", function (ev) {
    var input = ev.target;
    if (!input || !input.getAttribute("data-tag")) return;
    var tagId = input.getAttribute("data-tag");
    if (input.checked) {
      api("/api/products/" + tagTarget + "/tags", { method: "POST", body: { tag_id: tagId } })
        .then(function () { return reloadItem(); })
        .catch(function (e) { banner(e.message, "error"); input.checked = false; });
    } else {
      api("/api/products/" + tagTarget + "/tags/" + tagId, { method: "DELETE" })
        .then(function () { return reloadItem(); })
        .catch(function (e) { banner(e.message, "error"); input.checked = true; });
    }
  });

  function reloadItem() {
    return loadProducts(true).then(function () { renderTagOptions(); }).catch(function () { return null; });
  }

  document.getElementById("tag-close").addEventListener("click", function () {
    document.getElementById("tag-mask").classList.remove("show");
    loadProducts(true);
  });
  document.getElementById("tag-done").addEventListener("click", function () {
    document.getElementById("tag-mask").classList.remove("show");
    loadProducts(true);
  });

  document.getElementById("manage-tags").addEventListener("click", function () {
    var box = document.getElementById("tags-manage");
    box.classList.toggle("show");
    if (box.classList.contains("show")) renderTagManage();
  });

  document.getElementById("add-tag").addEventListener("click", function () {
    var name = document.getElementById("new-tag-name").value.trim();
    var color = document.getElementById("new-tag-color").value.trim();
    if (!name) { banner("请输入标签名称", "error"); return; }
    api("/api/products/tags", { method: "POST", body: { name: name, color: color } })
      .then(function () { return loadOverview(); })
      .then(function () { renderTagManage(); document.getElementById("new-tag-name").value = ""; })
      .catch(function (e) { banner(e.message, "error"); });
  });

  document.getElementById("tag-rows").addEventListener("click", function (ev) {
    var save = ev.target.closest("[data-save-tag]");
    if (save) {
      var id = save.getAttribute("data-save-tag");
      var row = document.querySelector('[data-tag-row="' + id + '"]');
      var name = row.querySelector("[data-name]").value.trim();
      var color = row.querySelector("[data-color]").value.trim();
      api("/api/products/tags/" + id, { method: "PATCH", body: { name: name, color: color } })
        .then(function () { return loadOverview(); })
        .then(renderTagManage)
        .catch(function (e) { banner(e.message, "error"); });
      return;
    }
    var del = ev.target.closest("[data-del-tag]");
    if (del) {
      if (!confirm("删除该标签？所有产品上的该标签关联也会移除。")) return;
      api("/api/products/tags/" + del.getAttribute("data-del-tag"), { method: "DELETE" })
        .then(function () { return loadOverview(); })
        .then(function () { renderTagManage(); return loadProducts(true); })
        .catch(function (e) { banner(e.message, "error"); });
    }
  });

  function startNameEdit(span) {
    var id = span.getAttribute("data-edit-name");
    var current = span.classList.contains("empty") ? "" : span.textContent;
    var wrap = document.createElement("span");
    wrap.style.display = "inline-flex";
    wrap.style.alignItems = "center";
    wrap.style.gap = "4px";
    var input = document.createElement("input");
    input.className = "name-input";
    input.maxLength = 120;
    input.value = current;
    var save = document.createElement("button");
    save.textContent = "保存";
    var cancel = document.createElement("button");
    cancel.textContent = "取消";
    var actions = document.createElement("span");
    actions.className = "name-actions";
    actions.appendChild(save); actions.appendChild(cancel);
    wrap.appendChild(input); wrap.appendChild(actions);
    span.style.display = "none";
    span.parentNode.appendChild(wrap);
    input.focus(); input.select();
    function done(ok) {
      var value = input.value.trim();
      if (!ok) { wrap.remove(); span.style.display = ""; return; }
      api("/api/operations/product/" + id + "/name", { method: "PATCH", body: { name: value } })
        .then(function () {
          span.textContent = value || "填写品名";
          span.className = "name-view" + (value ? "" : " empty");
          state.items.forEach(function (it) { if (it.id === id) it.display_name = value || null; });
          Object.keys(state.children).forEach(function (pid) {
            (state.children[pid] || []).forEach(function (it) { if (it.id === id) it.display_name = value || null; });
          });
          banner("品名已保存", "info");
          wrap.remove(); span.style.display = "";
        })
        .catch(function (e) { banner(e.message, "error"); input.focus(); });
    }
    save.addEventListener("click", function (e) { e.stopPropagation(); done(true); });
    cancel.addEventListener("click", function (e) { e.stopPropagation(); done(false); });
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); done(true); }
      if (e.key === "Escape") { e.preventDefault(); done(false); }
    });
    input.addEventListener("click", function (e) { e.stopPropagation(); });
  }

  document.getElementById("rows").addEventListener("click", function (ev) {
    var name = ev.target.closest("[data-edit-name]");
    if (name) { startNameEdit(name); }
  });

  var timer = null;
  document.getElementById("q").addEventListener("input", function (ev) {
    state.q = ev.target.value.trim();
    clearTimeout(timer);
    timer = setTimeout(function () { loadProducts(true); }, 300);
  });
  document.getElementById("tag-filter").addEventListener("change", function (ev) {
    state.tagId = ev.target.value;
    loadProducts(true);
  });

  document.getElementById("more").addEventListener("click", function () {
    state.offset = state.items.length;
    loadProducts(false);
  });

  document.getElementById("refresh-stores").addEventListener("click", function () {
    api("/api/products/stores/refresh", { method: "POST" })
      .then(function (d) { banner("已刷新 " + d.count + " 个店铺", "info"); return loadOverview(); })
      .then(function () { renderStores(); })
      .catch(function (e) { banner(e.message, "error"); });
  });

  document.getElementById("sync-store").addEventListener("click", function () {
    if (!state.storeId) { banner("请先选择店铺", "error"); return; }
    var s = state.stores.filter(function (x) { return x.store_id === state.storeId; })[0];
    syncStore(state.storeId, s ? s.store_name : "");
  });

  document.getElementById("sync-all").addEventListener("click", function () {
    if (!state.stores.length) { banner("先刷新店铺列表", "error"); return; }
    if (!confirm("将依次同步 " + state.stores.length + " 个店铺，可能耗时数分钟，确认开始？")) return;
    var i = 0;
    function next() {
      if (i >= state.stores.length) { banner("全部店铺同步完成", "info"); return; }
      var s = state.stores[i++];
      return syncStore(s.store_id, s.store_name).then(next).catch(function () { return next(); });
    }
    next();
  });

  loadSession()
    .catch(function () { location.href = "/login"; })
    .then(function () {
      return loadOverview();
    })
    .then(function () {
      if (state.storeId) return loadProducts(true);
    })
    .catch(function (e) { banner(e.message, "error"); });
})();
