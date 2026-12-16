/* 第 11 页：内置模型助手（官方 API 路线，独立于上方规则助手）。不回退规则回复；不接触密钥。 */
(function () {
  "use strict";
  var root = document.getElementById("model-assistant");
  if (!root) return;
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var csrfToken = null;
  var state = { status: null, configs: [], sessions: [], sessionId: null, messages: [], busy: false, controller: null };
  var MODE_LABEL = {
    model: "内置模型助手（官方 API）",
    model_unconfigured: "模型未配置",
    model_connection_failed: "模型连接失败",
    model_service_unavailable: "模型服务不可用"
  };
  root.innerHTML =
    '<div class="card" style="margin-top:18px;padding:14px" id="ma-panel">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
        '<div><b>内置模型助手</b> <span class="mc-badge" id="ma-mode">加载中…</span>' +
        '<div class="muted" style="font-size:12px;margin-top:2px">独立模式：与上方规则助手分开统计、互不冒充；模型不可用时明确提示，不回退规则回复。未经确认不写任何真实经营数据。</div></div>' +
        '<a class="btn btn-ghost btn-sm" href="/model-config.html">模型配置（第 12 页）</a>' +
      "</div>" +
      '<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
        '<select id="ma-config" style="max-width:260px"></select>' +
        '<button class="btn btn-ghost btn-sm" id="ma-new" type="button">+ 新建模型会话</button>' +
        '<span class="muted" id="ma-usage" style="font-size:12px"></span>' +
      "</div>" +
      '<div id="ma-error" style="display:none;margin-top:8px;padding:8px 10px;border-radius:8px;background:#fdeaea;color:#a4262c;font-size:13px"></div>' +
      '<div id="ma-sessions" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"></div>' +
      '<div id="ma-messages" style="margin-top:10px;min-height:110px;max-height:360px;overflow:auto;border:1px solid #e6ebf3;border-radius:10px;padding:10px;background:#fafbfe">' +
        '<div class="muted" style="font-size:12.5px">选择已启用的内置模型配置后，在下方输入问题；历史会话可多轮继续。</div>' +
      "</div>" +
      '<form id="ma-form" style="margin-top:8px;display:flex;gap:8px">' +
        '<textarea id="ma-input" rows="2" placeholder="输入问题，Enter 发送，Shift+Enter 换行" style="flex:1"></textarea>' +
        '<button class="btn btn-sm" id="ma-send" type="submit">发送</button>' +
        '<button class="btn btn-ghost btn-sm" id="ma-cancel" type="button" disabled>取消</button>' +
      "</form>" +
    "</div>";

  var el = function (id) { return document.getElementById(id); };
  function showError(text) {
    var box = el("ma-error");
    box.style.display = text ? "block" : "none";
    box.textContent = text || "";
  }
  function loadSession() {
    return fetch("/api/session", { credentials: "same-origin" }).then(function (r) { return r.json(); })
      .then(function (d) { csrfToken = d.csrf_token || null; });
  }
  function api(path, opts) {
    opts = opts || {};
    var method = (opts.method || "GET").toUpperCase();
    var headers = { "content-type": "application/json" };
    if (method !== "GET" && csrfToken) headers["x-csrf-token"] = csrfToken;
    return fetch(path, {
      method: method, headers: headers, credentials: "same-origin",
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal
    }).then(function (res) {
      if (res.status === 401) { location.href = "/login"; throw new Error("未登录"); }
      return res.json().then(function (data) {
        if (!res.ok || data.success === false) {
          var e = new Error(data.message || "请求失败");
          e.code = data.code || ""; e.mode = data.mode || "";
          throw e;
        }
        return data;
      });
    });
  }
  function renderMode() {
    var s = state.status && state.status.builtin_model;
    var m = s ? s.state : "model_unconfigured";
    var badge = el("ma-mode");
    badge.textContent = MODE_LABEL[m] || m;
    badge.style.cssText = "display:inline-block;font-size:11.5px;padding:1px 8px;border-radius:999px;" +
      (m === "model" ? "background:#e8f7f0;color:#0b6b4a" : m === "model_connection_failed" ? "background:#fff4d6;color:#8a6100" : "background:#eef1f7;color:#5a6579");
    var select = el("ma-config");
    var usable = state.configs.filter(function (c) { return c.enabled && c.status === "connected"; });
    if (!usable.length) {
      select.innerHTML = '<option value="">无可用内置模型（请到第 12 页配置并验证）</option>';
      select.disabled = true;
      el("ma-usage").textContent = s && s.configured ? "已有配置但未启用或连接失败" : "尚未配置内置模型";
    } else {
      select.disabled = false;
      select.innerHTML = usable.map(function (c) {
        return '<option value="' + esc(c.id) + '"' + (state.activeConfigId === c.id ? " selected" : "") + ">" +
          esc(c.name) + " · " + esc(c.model) + (c.is_default ? "（默认）" : "") + "</option>";
      }).join("");
      if (!select.value) select.value = usable[0].id;
      state.activeConfigId = select.value;
      el("ma-usage").textContent = "预算口径：未配置预算/单价会被拒绝调用；用量在模型配置页查看";
    }
  }
  function renderSessions() {
    el("ma-sessions").innerHTML = state.sessions.map(function (s) {
      return '<button type="button" class="btn btn-ghost btn-sm" data-session="' + esc(s.id) + '"' +
        (state.sessionId === s.id ? ' style="border-color:#2f6bf6;color:#2f6bf6"' : "") + ">" +
        esc(s.title || "未命名对话") + ' <span class="muted">' + esc(s.model || "") + "</span></button>";
    }).join("");
  }
  function renderMessages() {
    var box = el("ma-messages");
    if (!state.messages.length) {
      box.innerHTML = '<div class="muted" style="font-size:12.5px">当前会话为空。发送后将调用你配置的官方模型 API；若预算/密钥/上游异常会显示明确错误码。</div>';
      return;
    }
    box.innerHTML = state.messages.map(function (m) {
      var mine = m.role === "user";
      return '<div style="margin-bottom:8px;text-align:left"><span style="font-size:11.5px;color:#6b7891">' +
        (mine ? "你" : "内置模型助手") + "</span>" +
        '<div style="white-space:pre-wrap;font-size:13px;line-height:1.6;padding:6px 9px;border-radius:8px;margin-top:2px;' +
        (mine ? "background:#eaf1ff;color:#1b3a77" : "background:#f4f6fb;color:#26334d;border:1px solid #e6ebf3") + '">' +
        esc(m.content || "") + "</div></div>";
    }).join("");
    box.scrollTop = box.scrollHeight;
  }
  function loadAll() {
    return Promise.all([
      api("/api/models/status").then(function (d) { state.status = d; }),
      api("/api/models/configs").then(function (d) { state.configs = d.configs || []; }),
      api("/api/models/sessions").then(function (d) { state.sessions = d.sessions || []; })
    ]).then(function () { renderMode(); renderSessions(); renderMessages(); }).catch(function (e) {
      showError("加载模型状态失败：" + e.message);
    });
  }
  function openSession(id) {
    if (!id) { state.sessionId = null; state.messages = []; renderSessions(); renderMessages(); return; }
    api("/api/models/sessions/" + encodeURIComponent(id)).then(function (d) {
      state.sessionId = id;
      state.messages = (d.messages || []).map(function (m) { return { role: m.role, content: m.content }; });
      if (d.session && d.session.config_id) state.activeConfigId = d.session.config_id;
      renderMode(); renderSessions(); renderMessages();
    }).catch(function (e) { showError("加载会话失败：" + e.message); });
  }
  function send() {
    if (state.busy) return;
    var text = el("ma-input").value.trim();
    if (!text) return;
    if (el("ma-config").disabled || !el("ma-config").value) { showError("内置模型不可用：请先到第 12 页完成模型配置、连接测试并启用。"); return; }
    showError("");
    var history = state.messages.slice(-19).map(function (m) { return { role: m.role, content: m.content }; });
    history.push({ role: "user", content: text });
    state.messages.push({ role: "user", content: text });
    el("ma-input").value = "";
    renderMessages();
    state.busy = true;
    el("ma-send").disabled = true;
    el("ma-cancel").disabled = false;
    state.controller = new AbortController();
    var payload = { config_id: el("ma-config").value, messages: history, source: "manual" };
    if (state.sessionId) payload.session_id = state.sessionId;
    api("/api/models/chat", { method: "POST", body: payload, signal: state.controller.signal }).then(function (d) {
      state.sessionId = d.session_id || state.sessionId;
      state.messages.push({ role: "assistant", content: d.reply || "" });
      var u = d.usage || {};
      var cost = d.cost || {};
      el("ma-usage").textContent = "本次：" + (d.model || "") + " · tokens " + (u.total_tokens == null ? "—" : u.total_tokens) +
        " · 耗时 " + (u.duration_ms == null ? "—" : u.duration_ms + " ms") + " · 费用 " +
        (cost.cost_status === "estimated" || cost.cost_status === "actual" ? cost.cost_amount + " " + (cost.currency || "") : cost.cost_status || "unknown");
      renderMessages();
      return api("/api/models/sessions").then(function (r) { state.sessions = r.sessions || []; renderSessions(); });
    }).catch(function (e) {
      if (e && e.name === "AbortError") { showError("已取消本次模型请求（客户端中止）。"); return; }
      var label = MODE_LABEL[e.mode] || "模型调用失败";
      showError(label + (e.code ? "（" + e.code + "）" : "") + "：" + e.message + "。不会回退为规则助手回复。");
      if (e.mode === "model_connection_failed" || e.mode === "model_unconfigured" || e.mode === "model_service_unavailable") renderMode();
    }).then(function () {
      state.busy = false; state.controller = null;
      el("ma-send").disabled = false; el("ma-cancel").disabled = true;
    });
  }

  boot();
  function boot() {
    loadSession().then(function () { return loadAll(); });
    el("ma-form").addEventListener("submit", function (ev) { ev.preventDefault(); send(); });
    el("ma-input").addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); send(); }
    });
    el("ma-cancel").onclick = function () { if (state.controller) state.controller.abort(); };
    el("ma-new").onclick = function () { showError(""); openSession(null); };
    el("ma-config").onchange = function () { state.activeConfigId = el("ma-config").value; };
    el("ma-sessions").addEventListener("click", function (ev) {
      var btn = ev.target.closest("[data-session]");
      if (btn) openSession(btn.getAttribute("data-session"));
    });
  }
})();
