/* 第 12 页：内置模型（官方 API）配置中心。仅通过受保护的 /api/models/* 操作，不接触任何明文密钥回显。 */
(function () {
  "use strict";
  var csrfToken = null;
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var DEFAULTS = {
    "openai": { protocol: "openai-chat", base: "https://api.openai.com/v1" },
    "anthropic": { protocol: "anthropic-messages", base: "https://api.anthropic.com/v1" },
    "google-gemini": { protocol: "gemini-generate", base: "https://generativelanguage.googleapis.com/v1beta" },
    "deepseek": { protocol: "openai-chat", base: "https://api.deepseek.com" },
    "volcengine-ark": { protocol: "openai-chat", base: "https://ark.cn-beijing.volces.com/api/v3" }
  };
  var state = { meta: null, configs: [], usage: null, audit: null };

  function loadSession() {
    return fetch("/api/session", { credentials: "same-origin" }).then(function (r) { return r.json(); })
      .then(function (d) { csrfToken = d.csrf_token || null; });
  }
  function api(path, options) {
    var opts = options || {};
    var method = (opts.method || "GET").toUpperCase();
    var headers = { "content-type": "application/json" };
    if (method !== "GET" && method !== "HEAD" && csrfToken) headers["x-csrf-token"] = csrfToken;
    return fetch(path, {
      method: method, headers: headers, credentials: "same-origin",
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
      if (res.status === 401) { location.href = "/login"; throw new Error("未登录"); }
      return res.json().then(function (data) {
        if (!res.ok || data.success === false) {
          var err = new Error(data.message || "请求失败");
          err.code = data.code || "";
          err.detail = data;
          throw err;
        }
        return data;
      });
    });
  }
  function msg(text, kind) {
    var el = document.getElementById("mc-message");
    el.className = "mc-msg" + (text ? " show " + (kind || "ok") : "");
    el.textContent = text || "";
    if (text) setTimeout(function () { if (el.textContent === text) el.className = "mc-msg"; }, 8000);
  }
  function fmt(ts) {
    if (!ts) return "—";
    var d = new Date(ts);
    if (isNaN(d.getTime())) return "—";
    var p = function (n) { return n < 10 ? "0" + n : "" + n; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  function numOrNull(id) {
    var raw = document.getElementById(id).value.trim();
    if (raw === "") return null;
    var n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  function statusTag(c) {
    if (c.status === "connected") return '<span class="mc-tag ok">已验证 connected</span>';
    if (c.status === "pending_verify") return '<span class="mc-tag warn">待验证 pending_verify</span>';
    if (c.status === "error") return '<span class="mc-tag err">连接失败 error</span>';
    return '<span class="mc-tag">' + esc(c.status || "—") + "</span>";
  }

  function renderStatus() {
    var box = document.getElementById("mc-status");
    var active = state.configs.filter(function (c) { return c.enabled && c.status === "connected"; })[0];
    var stateText = state.configs.length === 0 ? "model_unconfigured（模型未配置）"
      : active ? "model（内置模型可用）" : "model_connection_failed（未启用或连接失败）";
    box.innerHTML = "<b>当前状态：</b>" + esc(stateText) +
      "　<b>规则助手：</b>可用（独立模式，不冒充内置模型）" +
      "　<b>默认可用模型：</b>" + (active ? esc(active.name + " / " + active.model) : "无") +
      "<br>安全说明：密钥只加密存 D1、服务端内存解密，前端仅显示掩码；未配置预算/单价时拒绝发起模型请求。";
  }

  function renderList() {
    var box = document.getElementById("mc-list");
    if (!state.configs.length) {
      box.innerHTML = '<div class="empty">尚未配置内置模型。点击右上角「新增模型配置」填写官方 API 信息，并完成连接测试后再启用。</div>';
      return;
    }
    var html = "";
    state.configs.forEach(function (c) {
      html += '<div class="card" style="padding:12px 14px;margin-bottom:10px">' +
        '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">' +
        "<div><b>" + esc(c.name) + "</b> " + statusTag(c) +
        (c.is_default ? ' <span class="mc-tag ok">默认</span>' : "") +
        (c.enabled ? ' <span class="mc-tag ok">已启用</span>' : ' <span class="mc-tag">未启用</span>') +
        "</div><div class=\"mc-actions\">" +
        '<button class="btn btn-sm" data-act="test" data-id="' + esc(c.id) + '">连接测试</button>' +
        (c.enabled ? '<button class="btn btn-ghost btn-sm" data-act="disable" data-id="' + esc(c.id) + '">停用</button>'
          : '<button class="btn btn-ghost btn-sm" data-act="enable" data-id="' + esc(c.id) + '">启用</button>') +
        (c.is_default ? "" : '<button class="btn btn-ghost btn-sm" data-act="default" data-id="' + esc(c.id) + '">设为默认</button>') +
        '<button class="btn btn-ghost btn-sm" data-act="edit" data-id="' + esc(c.id) + '">编辑</button>' +
        '<button class="btn btn-ghost btn-sm" data-act="key" data-id="' + esc(c.id) + '">更换密钥</button>' +
        '<button class="btn btn-ghost btn-sm" data-act="rollback" data-id="' + esc(c.id) + '">回滚历史密钥</button>' +
        "</div></div>" +
        '<div class="mc-meta" style="margin-top:6px">' +
        "供应商/协议：<b>" + esc(c.provider_label || c.provider) + " / " + esc(c.protocol) + "</b>　模型：<b>" + esc(c.model) + "</b><br>" +
        "API 地址：<span class=\"mono\">" + esc(c.base_url) + "</span><br>" +
        "当前密钥：" + (c.has_key ? esc(c.api_key_mask || "已保存") : "无") +
        (c.has_pending_key ? "　待验证密钥：" + esc(c.pending_key_mask || "已保存") + "（连接测试成功后替换）" : "") +
        "<br>最近验证：" + fmt(c.last_verified_at) +
        (c.last_error_code ? "　<b>最近错误：</b>" + esc(c.last_error_code) + " " + esc(c.last_error_message || "") : "") +
        "<br>预算：日 " + (c.daily_budget == null ? "未配置" : esc(c.daily_budget)) +
        " / 月 " + (c.monthly_budget == null ? "未配置" : esc(c.monthly_budget)) +
        " " + esc(c.currency || "") + "　次数/日 " + (c.max_requests_per_day == null ? "未配置" : esc(c.max_requests_per_day)) +
        "　并发 " + esc(c.max_concurrency) + "　输出上限 " + esc(c.max_output_tokens) + " tokens　超时 " + esc(c.timeout_ms) + " ms" +
        "</div></div>";
    });
    box.innerHTML = html;
  }

  function renderUsage() {
    var box = document.getElementById("mc-usage");
    var u = state.usage;
    if (!u || !u.summary) { box.textContent = "暂无用量数据"; return; }
    var s = u.summary;
    var html = "最近 " + esc(u.days) + " 天：请求 " + esc(s.requests == null ? "—" : s.requests) +
      "（成功 " + esc(s.success == null ? 0 : s.success) + " / 失败 " + esc(s.error == null ? 0 : s.error) + "）" +
      "　Token 合计 " + esc(s.total_tokens == null ? "—" : s.total_tokens) +
      "　费用 " + esc(s.cost_amount == null ? "unknown（未配置单价或供应商未返回 token）" : s.cost_amount + " " + (s.currency || "")) +
      "　费用口径：" + esc(s.cost_status || "unknown");
    if (u.recent && u.recent.length) {
      html += '<div class="table-wrap" style="margin-top:8px"><table><thead><tr><th>时间</th><th>模型</th><th>来源</th><th>状态</th><th>Token</th><th>耗时</th><th>费用</th><th>错误码</th></tr></thead><tbody>';
      u.recent.slice(0, 20).forEach(function (r) {
        html += "<tr><td>" + fmt(r.created_at) + "</td><td>" + esc(r.model) + "</td><td>" + esc(r.source) + "</td><td>" + esc(r.status) +
          "</td><td>" + (r.total_tokens == null ? "—" : esc(r.total_tokens)) + "</td><td>" + (r.duration_ms == null ? "—" : esc(r.duration_ms) + " ms") +
          "</td><td>" + (r.cost_status === "estimated" || r.cost_status === "actual" ? esc(r.cost_amount) + " " + esc(r.currency || "") : esc(r.cost_status)) +
          '</td><td class="mono">' + esc(r.error_code || "—") + "</td></tr>";
      });
      html += "</tbody></table></div>";
    }
    box.innerHTML = html;
  }

  function renderAudit() {
    var box = document.getElementById("mc-audit");
    var a = state.audit;
    if (!a) { box.textContent = "—"; return; }
    box.innerHTML = "未映射店铺：" + esc((a.unmapped_stores || []).length) +
      "　未映射连接：" + esc((a.unmapped_integrations || []).length) +
      "　已授权绑定：" + esc((a.bindings || []).length) +
      "<br>说明：" + esc(a.note || "");
  }

  function loadAll() {
    return Promise.all([
      api("/api/models/meta").then(function (d) { state.meta = d; }),
      api("/api/models/configs").then(function (d) { state.configs = d.configs || []; }),
      api("/api/models/usage?days=7").then(function (d) { state.usage = d; }).catch(function () { state.usage = null; }),
      api("/api/models/identity/audit").then(function (d) { state.audit = d; }).catch(function () { state.audit = null; })
    ]).then(function () { renderStatus(); renderList(); renderUsage(); renderAudit(); });
  }

  function fillProviders() {
    var sel = document.getElementById("mc-provider");
    var providers = (state.meta && state.meta.providers) || [];
    sel.innerHTML = providers.map(function (p) {
      return '<option value="' + esc(p.id) + '">' + esc(p.label || p.id) + "</option>";
    }).join("");
    syncProvider();
  }
  function syncProvider() {
    var id = document.getElementById("mc-provider").value;
    var d = DEFAULTS[id] || { protocol: "", base: "" };
    document.getElementById("mc-protocol").value = d.protocol;
    var base = document.getElementById("mc-base-url");
    if (!base.value || Object.keys(DEFAULTS).some(function (k) { return DEFAULTS[k].base === base.value; })) base.value = d.base;
  }
  function openModal(cfg) {
    document.getElementById("mc-modal").hidden = false;
    document.getElementById("mc-modal-title").textContent = cfg ? "编辑模型配置" : "新增模型配置";
    document.getElementById("mc-edit-id").value = cfg ? cfg.id : "";
    document.getElementById("mc-name").value = cfg ? cfg.name : "";
    document.getElementById("mc-provider").value = cfg ? cfg.provider : (state.meta && state.meta.providers[0] && state.meta.providers[0].id) || "openai";
    syncProvider();
    document.getElementById("mc-protocol").value = cfg ? cfg.protocol : document.getElementById("mc-protocol").value;
    document.getElementById("mc-base-url").value = cfg ? cfg.base_url : (DEFAULTS[document.getElementById("mc-provider").value] || {}).base || "";
    document.getElementById("mc-model").value = cfg ? cfg.model : "";
    document.getElementById("mc-key").value = "";
    document.getElementById("mc-key").placeholder = cfg ? "留空表示不更换密钥（新密钥请用「更换密钥」）" : "必填，8-512 位可见 ASCII 字符";
    document.getElementById("mc-timeout").value = cfg ? cfg.timeout_ms : 20000;
    document.getElementById("mc-max-tokens").value = cfg ? cfg.max_output_tokens : 1024;
    document.getElementById("mc-daily-budget").value = cfg && cfg.daily_budget != null ? cfg.daily_budget : "";
    document.getElementById("mc-monthly-budget").value = cfg && cfg.monthly_budget != null ? cfg.monthly_budget : "";
    document.getElementById("mc-max-req").value = cfg && cfg.max_requests_per_day != null ? cfg.max_requests_per_day : "";
    document.getElementById("mc-concurrency").value = cfg ? cfg.max_concurrency : 2;
    document.getElementById("mc-currency").value = cfg ? cfg.currency : "USD";
    document.getElementById("mc-price-in").value = cfg && cfg.price_input_per_mtok != null ? cfg.price_input_per_mtok : "";
    document.getElementById("mc-price-out").value = cfg && cfg.price_output_per_mtok != null ? cfg.price_output_per_mtok : "";
    document.getElementById("mc-price-source").value = (cfg && cfg.price_source) || "official";
  }
  function closeModal() { document.getElementById("mc-modal").hidden = true; }

  function saveModal() {
    var id = document.getElementById("mc-edit-id").value;
    var body = {
      name: document.getElementById("mc-name").value.trim(),
      provider: document.getElementById("mc-provider").value,
      protocol: document.getElementById("mc-protocol").value,
      base_url: document.getElementById("mc-base-url").value.trim(),
      model: document.getElementById("mc-model").value.trim(),
      timeout_ms: numOrNull("mc-timeout"),
      max_output_tokens: numOrNull("mc-max-tokens"),
      daily_budget: numOrNull("mc-daily-budget"),
      monthly_budget: numOrNull("mc-monthly-budget"),
      max_requests_per_day: numOrNull("mc-max-req"),
      max_concurrency: numOrNull("mc-concurrency"),
      currency: document.getElementById("mc-currency").value.trim().toUpperCase(),
      price_input_per_mtok: numOrNull("mc-price-in"),
      price_output_per_mtok: numOrNull("mc-price-out"),
      price_source: document.getElementById("mc-price-source").value
    };
    var key = document.getElementById("mc-key").value.trim();
    if (key) body.api_key = key;
    if (!id && !key) { msg("新增配置必须填写 API Key", "err"); return; }
    var req = id ? api("/api/models/configs/" + encodeURIComponent(id), { method: "PATCH", body: body })
      : api("/api/models/configs", { method: "POST", body: body });
    req.then(function () {
      closeModal();
      msg(id ? "配置已更新；如修改了供应商/地址/模型或更换了密钥，请重新执行连接测试" : "配置已保存为待验证状态，请执行连接测试验证后启用", "ok");
      return loadAll();
    }).catch(function (e) { msg("保存失败：" + e.message, "err"); });
  }
  function act(id, action) {
    var cfg = state.configs.filter(function (c) { return c.id === id; })[0];
    if (!cfg) return;
    if (action === "edit") { openModal(cfg); return; }
    if (action === "key") {
      document.getElementById("mc-key-id").value = id;
      document.getElementById("mc-new-key").value = "";
      document.getElementById("mc-key-modal").hidden = false;
      return;
    }
    if (action === "enable" && (cfg.status !== "connected" || !cfg.has_key)) { msg("请先完成连接测试并验证成功后再启用", "err"); return; }
    if (action === "default" && !cfg.enabled) { msg("请先启用该模型配置再设为默认", "err"); return; }
    if (action === "test" && !confirm("连接测试将向官方 API 发起一次最小真实调用（max_output_tokens=16），可能产生极少费用。继续？")) return;
    if (action === "rollback" && !confirm("将把上一把历史密钥恢复为待验证密钥，连接测试成功后才会生效。继续？")) return;
    api("/api/models/configs/" + encodeURIComponent(id) + "/" + action, { method: "POST", body: {} }).then(function (d) {
      msg(d.message || "操作成功", "ok");
      return loadAll();
    }).catch(function (e) { msg((e.code ? e.code + "：" : "") + e.message, "err"); });
  }
  function saveKey() {
    var id = document.getElementById("mc-key-id").value;
    var key = document.getElementById("mc-new-key").value.trim();
    if (!key) { msg("请输入新 API Key", "err"); return; }
    api("/api/models/configs/" + encodeURIComponent(id), { method: "PATCH", body: { api_key: key } }).then(function () {
      document.getElementById("mc-key-modal").hidden = true;
      msg("新密钥已保存为待验证密钥，请执行连接测试确认后才会替换当前密钥", "ok");
      return loadAll();
    }).catch(function (e) { msg("保存失败：" + e.message, "err"); });
  }

  function boot() {
    loadSession().then(function () { return loadAll(); }).then(fillProviders).catch(function (e) {
      document.getElementById("mc-status").textContent = "加载失败：" + e.message;
    });
    document.getElementById("mc-new").onclick = function () { openModal(null); };
    document.getElementById("mc-modal-close").onclick = closeModal;
    document.getElementById("mc-modal-cancel").onclick = closeModal;
    document.getElementById("mc-modal-save").onclick = saveModal;
    document.getElementById("mc-provider").onchange = function () { document.getElementById("mc-base-url").value = ""; syncProvider(); };
    document.getElementById("mc-key-close").onclick = function () { document.getElementById("mc-key-modal").hidden = true; };
    document.getElementById("mc-key-cancel").onclick = function () { document.getElementById("mc-key-modal").hidden = true; };
    document.getElementById("mc-key-save").onclick = saveKey;
    document.getElementById("mc-list").addEventListener("click", function (ev) {
      var btn = ev.target.closest("[data-act]");
      if (!btn) return;
      act(btn.getAttribute("data-id"), btn.getAttribute("data-act"));
    });
  }
  boot();
})();
