/* AI 智能账号管理中心：仅通过受保护的 /api/ai/* 读写，不接触任何上游密钥 */
(function () {
  "use strict";

  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };

  var csrfToken = null;

  function loadSession() {
    return fetch("/api/session", { credentials: "same-origin" })
      .then(function (r) { return r.json(); })
      .then(function (d) { csrfToken = d.csrf_token || null; return d; });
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
      if (res.status === 401) {
        location.href = "/login";
        throw new Error("未登录");
      }
      return res.json().then(function (data) {
        if (!res.ok || data.success === false) throw new Error(data.message || "请求失败");
        return data;
      });
    });
  }

  function fmt(ts) {
    if (!ts) return "—";
    var d = new Date(ts);
    if (isNaN(d.getTime())) return "—";
    var p = function (n) { return n < 10 ? "0" + n : "" + n; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }

  var state = { accounts: [], overview: null };

  function renderGateway() {
    var g = state.overview.gateway;
    document.getElementById("gateway-info").className = "";
    document.getElementById("gateway-info").innerHTML =
      '<div class="kv"><b>服务地址</b><span class="mono">' + esc(g.url) + "</span></div>" +
      '<div class="kv"><b>传输协议</b><span>' + esc(g.protocol) + "</span></div>" +
      '<div class="kv"><b>鉴权方式</b><span class="mono">' + esc(g.header) + "</span></div>" +
      '<div class="kv"><b>令牌有效期</b><span>' + esc(g.token_days) + " 天，可随时撤销</span></div>" +
      '<div class="kv"><b>工具统计</b><span>读取 ' + state.overview.counts.tools_read + " · 写入 " + state.overview.counts.tools_write +
      " · 未确认 " + state.overview.counts.tools_unknown + "</span></div>";
  }

  function renderPlatforms() {
    const model = state.overview.builtin_model;
    document.getElementById("model-status").textContent = !model || model.adapter === "unsupported"
      ? "供应商适配待完成。专项分析未启用付费模型，外部账号连接不提供模型额度。"
      : "对接状态 " + model.status + " · 最近检测 " + (model.last_checked_at || "暂无") + " · 专项模型及额度待验证";
    var box = document.getElementById("platforms");
    box.className = "";
    box.innerHTML = state.overview.platforms
      .map(function (p) {
        var tag = p.capability === "available" ? '<span class="tag ok">可接入</span>'
          : p.capability === "cloud_limited" ? '<span class="tag lim">云端受限</span>'
          : '<span class="tag unk">待验证</span>';
        return '<div class="plat"><h4>' + esc(p.name) + tag + '</h4><p>' + esc(p.auth_mode) + " · " + esc(p.note) + "</p></div>";
      })
      .join("");
  }

  function toggleHtml(acc, field) {
    return '<label class="sw"><input type="checkbox" data-perm="' + field + '" data-id="' + acc.id + '"' +
      (acc[field] ? " checked" : "") + ' /><span></span></label>';
  }

  function renderAccounts() {
    var box = document.getElementById("accounts-box");
    if (!state.accounts.length) {
      box.innerHTML = '<div class="empty">还没有 AI 账号。先新增一个账号，再生成连接令牌。</div>';
      return;
    }
    var html = "<table><thead><tr><th>平台 / 备注</th><th>授权状态</th><th>读取权限</th><th>写入权限</th><th>最近调用</th><th>操作</th></tr></thead><tbody>";
    state.accounts.forEach(function (a) {
      html += "<tr><td><b>" + esc(a.label) + '</b><div class="note" style="border:none;background:none;padding:0;margin-top:2px">' +
        esc(a.platform) + (a.note ? " · " + esc(a.note) : "") + "</div></td>" +
        "<td>" + esc(a.status_label) + "</td>" +
        "<td>" + toggleHtml(a, "can_read") + "</td>" +
        "<td>" + toggleHtml(a, "can_write") + "</td>" +
        "<td>" + fmt(a.last_used_at) + "</td>" +
        '<td><button class="btn btn-sm" data-token="' + a.id + '">生成令牌</button> ' +
        '<button class="btn btn-ghost btn-sm" data-logs="' + a.id + '">日志</button> ' +
        (a.status === "disabled"
          ? '<button class="btn btn-ghost btn-sm" data-enable="' + a.id + '">启用</button> '
          : '<button class="btn btn-ghost btn-sm" data-disable="' + a.id + '">停用</button> ') +
        '<button class="btn btn-ghost btn-sm" data-revoke="' + a.id + '">撤销授权</button></td></tr>';
    });
    box.innerHTML = html + "</tbody></table>";
  }

  function renderLogs(logs, target) {
    var box = document.getElementById(target || "logs-box");
    if (!logs || !logs.length) {
      box.innerHTML = '<div class="empty">暂无调用记录。</div>';
      return;
    }
    var html = "<table><thead><tr><th>时间</th><th>平台</th><th>工具</th><th>类型</th><th>状态</th><th>耗时</th><th>错误码</th></tr></thead><tbody>";
    logs.forEach(function (l) {
      html += "<tr><td>" + fmt(l.created_at) + "</td><td>" + esc(l.platform || "—") + "</td><td class=\"mono\">" + esc(l.tool_name || "—") +
        "</td><td>" + esc(l.kind || "—") + "</td><td>" + esc(l.status) + "</td><td>" + (l.latency_ms == null ? "—" : l.latency_ms + " ms") +
        "</td><td class=\"mono\">" + esc(l.error_code || "—") + "</td></tr>";
    });
    box.innerHTML = html + "</tbody></table>";
  }

  function renderTools(tools) {
    var box = document.getElementById("tools-box");
    if (!tools.length) {
      box.innerHTML = '<div class="empty">注册表为空。领星 MCP 已连接时点击下方「同步工具」。</div>';
    } else {
      var html = "<table><thead><tr><th>对外名称</th><th>上游工具</th><th>类型</th><th>行为确认</th><th>最近发现</th></tr></thead><tbody>";
      tools.forEach(function (t) {
        html += '<tr><td class="mono">' + esc(t.name) + '</td><td class="mono">' + esc(t.upstream_name) + "</td><td>" + esc(t.kind) +
          "</td><td>" + (t.behavior_verified ? "是" : "否（不开放）") + "</td><td>" + fmt(t.last_seen_at) + "</td></tr>";
      });
      box.innerHTML = html + "</tbody></table>";
    }
    if (!document.getElementById("sync-tools")) {
      var btn = document.createElement("div");
      btn.style.marginTop = "10px";
      btn.innerHTML = '<button class="btn btn-ghost btn-sm" id="sync-tools">同步工具</button>';
      box.appendChild(btn);
      document.getElementById("sync-tools").addEventListener("click", function () {
        api("/api/ai/tools/sync", { method: "POST" })
          .then(function (d) {
            alert("同步完成：共 " + d.sync.total + " 个工具（读 " + d.sync.read + " / 写 " + d.sync.write + " / 未确认 " + d.sync.unknown + "）");
            loadTools();
            loadOverview();
          })
          .catch(function (e) { alert(e.message); });
      });
    }
  }

  function loadOverview() {
    return api("/api/ai/overview").then(function (d) {
      state.overview = d;
      renderGateway();
      renderPlatforms();
      renderLogs(d.recent_logs, "logs-box");
    });
  }

  function loadAccounts() {
    return api("/api/ai/accounts").then(function (d) {
      state.accounts = d.accounts || [];
      renderAccounts();
    });
  }

  function loadTools() {
    return api("/api/ai/tools").then(function (d) { renderTools(d.tools || []); });
  }

  function applyPermission(id, field, value) {
    var body = {};
    body[field] = value;
    if (field === "can_write" && value) {
      if (!confirm("开启写入权限后，该 AI 将获得上游 MCP 支持且当前账号有权执行的全部业务写入能力。确认开启？")) {
        loadAccounts();
        return;
      }
    }
    api("/api/ai/accounts/" + id, { method: "PATCH", body: body })
      .then(function () { return loadAccounts(); })
      .catch(function (e) { alert(e.message); loadAccounts(); });
  }

  function showToken(id) {
    api("/api/ai/accounts/" + id + "/token", { method: "POST" })
      .then(function (d) {
        document.getElementById("token-text").textContent = d.token;
        document.getElementById("token-config").innerHTML =
          '<div class="kv"><b>服务器 URL</b><span class="mono">' + esc(d.connect.url) + "</span></div>" +
          '<div class="kv"><b>传输类型</b><span>HTTP（Streamable HTTP）</span></div>' +
          '<div class="kv"><b>请求头</b><span class="mono">Authorization: ' + esc(d.connect.headers.Authorization) + "</span></div>" +
          '<div class="kv"><b>到期时间</b><span>' + fmt(d.expires_at) + "</span></div>" +
          '<p class="hint" style="margin-top:8px">' + esc(d.warning) + "</p>";
        var mask = document.getElementById("token-mask");
        mask.hidden = false;
        mask.classList.add("show");
        loadAccounts();
        loadOverview();
      })
      .catch(function (e) { alert(e.message); });
  }

  document.getElementById("create-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var platform = document.getElementById("new-platform").value;
    var label = document.getElementById("new-label").value.trim();
    if (!label) { alert("请填写账号备注"); return; }
    api("/api/ai/accounts", { method: "POST", body: { platform: platform, label: label, note: document.getElementById("new-note").value.trim() } })
      .then(function () {
        document.getElementById("new-label").value = "";
        document.getElementById("new-note").value = "";
        loadAccounts(); loadOverview();
      })
      .catch(function (e) { alert(e.message); });
  });

  document.getElementById("accounts-box").addEventListener("change", function (ev) {
    var input = ev.target;
    if (input && input.getAttribute("data-perm")) {
      applyPermission(input.getAttribute("data-id"), input.getAttribute("data-perm"), input.checked);
    }
  });

  document.getElementById("accounts-box").addEventListener("click", function (ev) {
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    var id = t.getAttribute("data-token");
    if (id) return showToken(id);
    if ((id = t.getAttribute("data-logs"))) {
      api("/api/ai/accounts/" + id + "/logs").then(function (d) { renderLogs(d.logs, "logs-box"); });
      return;
    }
    if ((id = t.getAttribute("data-disable"))) {
      api("/api/ai/accounts/" + id + "/disable", { method: "POST" }).then(function () { loadAccounts(); loadOverview(); });
      return;
    }
    if ((id = t.getAttribute("data-enable"))) {
      api("/api/ai/accounts/" + id + "/enable", { method: "POST" }).then(function () { loadAccounts(); loadOverview(); });
      return;
    }
    if ((id = t.getAttribute("data-revoke"))) {
      if (!confirm("撤销后该账号的全部令牌立即失效，且读写权限关闭。确认撤销？")) return;
      api("/api/ai/accounts/" + id + "/revoke", { method: "POST" }).then(function () { loadAccounts(); loadOverview(); });
    }
  });

  document.getElementById("show-steps").addEventListener("click", function () {
    api("/api/ai/connect-info").then(function (d) {
      var el = document.getElementById("steps");
      el.style.display = el.style.display === "none" ? "block" : "none";
      el.textContent = d.doubao_steps.map(function (s, i) { return i + 1 + ". " + s; }).join("\n");
    });
  });

  document.getElementById("show-tools").addEventListener("click", function () {
    document.getElementById("tools-box").scrollIntoView({ behavior: "smooth" });
  });

  document.getElementById("token-copy").addEventListener("click", function () {
    var text = document.getElementById("token-text").textContent;
    if (navigator.clipboard) navigator.clipboard.writeText(text);
  });
  function hideTokenModal() {
    var mask = document.getElementById("token-mask");
    mask.classList.remove("show");
    mask.hidden = true;
  }
  document.getElementById("token-close").addEventListener("click", hideTokenModal);
  document.getElementById("token-done").addEventListener("click", hideTokenModal);
  document.getElementById("token-mask").addEventListener("click", function (ev) {
    if (ev.target === this) hideTokenModal();
  });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") hideTokenModal();
  });
  document.getElementById("logout").addEventListener("click", function () {
    api("/api/auth/logout", { method: "POST" }).then(function () { location.href = "/login"; }).catch(function () { location.href = "/login"; });
  });

  loadSession()
    .catch(function () { location.href = "/login"; })
    .then(function () {
      loadOverview().catch(function (e) { alert(e.message); });
      loadAccounts().catch(function () {});
      loadTools().catch(function () {});
    });
})();