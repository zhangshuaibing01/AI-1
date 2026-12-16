/* AI-1 管理后台前端（原生 JS，无构建步骤） */
(function () {
  "use strict";

  var state = {
    csrf: null,
    app: { name: "AI-1", version: "0.1.0", env: "production" },
    integrations: [],
    statusLabels: {},
    currentKey: null,
    logCategory: ""
  };

  var view = document.getElementById("view");
  var pageTitle = document.getElementById("page-title");

  /* -------------------- 基础工具 -------------------- */

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  var toastTimer = null;
  function toast(message, isError) {
    var el = document.getElementById("toast");
    el.textContent = message;
    el.className = "toast show" + (isError ? " err" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = "toast"; }, 3200);
  }

  function api(path, options) {
    options = options || {};
    var init = {
      method: options.method || "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: {}
    };
    if (options.body !== undefined) {
      init.headers["content-type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }
    if (init.method !== "GET") {
      if (state.csrf) init.headers["x-csrf-token"] = state.csrf;
    }
    return fetch(path, init).then(function (resp) {
      if (resp.status === 401 && path !== "/api/auth/login") {
        location.replace("/login");
        return Promise.reject(new Error("unauthenticated"));
      }
      return resp.json().catch(function () { return {}; }).then(function (data) {
        if (!resp.ok) {
          var err = new Error(data.message || "请求失败");
          err.payload = data;
          err.status = resp.status;
          throw err;
        }
        return data;
      });
    });
  }

  function fmtTime(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return esc(iso);
    var p = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " +
      p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  }

  var STATUS_FALLBACK = {
    unconfigured: "未配置", pending_verify: "待验证", unadapted: "待适配", checking: "检测中",
    connected: "已连接", connected_no_tools: "已连接但无可用工具", credential_invalid: "认证失败",
    forbidden: "权限不足", not_found: "地址错误", protocol_mismatch: "协议不兼容",
    rate_limited: "服务限流", timeout: "连接超时", error: "连接异常", disabled: "已停用"
  };

  function badge(status) {
    var label = state.statusLabels[status] || STATUS_FALLBACK[status] || status;
    return '<span class="badge ' + esc(status) + '">' + esc(label) + "</span>";
  }

  /* -------------------- 弹窗 -------------------- */

  var modalMask = document.getElementById("modal-mask");
  var modalTitle = document.getElementById("modal-title");
  var modalBody = document.getElementById("modal-body");
  var modalFoot = document.getElementById("modal-foot");

  function openModal(title, bodyHtml, footHtml) {
    modalTitle.textContent = title;
    modalBody.innerHTML = bodyHtml;
    modalFoot.innerHTML = footHtml || "";
    modalMask.classList.add("show");
  }

  function closeModal() {
    modalMask.classList.remove("show");
    modalBody.innerHTML = "";
    modalFoot.innerHTML = "";
  }

  document.getElementById("modal-close").addEventListener("click", closeModal);
  modalMask.addEventListener("click", function (event) {
    if (event.target === modalMask) closeModal();
  });

  /* -------------------- 路由 -------------------- */

  function parseRoute() {
    var hash = location.hash.replace(/^#\/?/, "");
    var qi = hash.indexOf("?");
    var queryStr = qi >= 0 ? hash.slice(qi + 1) : "";
    var pathPart = qi >= 0 ? hash.slice(0, qi) : hash;
    var parts = pathPart.split("/").filter(Boolean);
    if (!parts.length) return { name: "overview", query: new URLSearchParams(queryStr) };
    return { name: parts[0], param: parts[1], query: new URLSearchParams(queryStr) };
  }

  function setActiveNav(name) {
    Array.prototype.forEach.call(document.querySelectorAll("#nav a"), function (a) {
      a.classList.toggle("active", a.getAttribute("data-route") === name);
    });
  }

  var titles = {
    overview: "运营工作台",
    integrations: "软件对接",
    workflows: "自动化工作流",
    agents: "AI 模型与智能体",
    logs: "运行日志",
    settings: "系统设置"
  };

  function route() {
    var r = parseRoute();
    setActiveNav(r.name);
    pageTitle.textContent = titles[r.name] || "AI-1";
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("bg-mask").classList.remove("show");

    if (r.name === "overview") return renderOverview();
    if (r.name === "integrations") {
      if (r.param) return renderIntegrationDetail(r.param);
      var sec = (r.query && r.query.get("section")) || "software";
      if (sec !== "software" && window.AI1IntegrationsSections && window.AI1IntegrationsSections.render(sec, view)) return;
      return renderIntegrations();
    }
    // 历史链接兼容：自动化工作流归第09页任务配置区；AI模型与智能体归第11页 AI能力配置。
    if (r.name === "workflows") { location.replace("/intel#workflows"); return; }
    if (r.name === "agents") { location.replace("/intel#assistant/capability"); return; }
    if (r.name === "logs") return renderLogs();
    if (r.name === "settings") return renderSettings(r.query && r.query.get("section") === "security" ? "security" : "settings");
    return renderOverview();
  }

  window.addEventListener("hashchange", route);

  /* -------------------- 系统总览 -------------------- */

  function renderOverview() {
    view.innerHTML = '<div class="empty"><div class="big">加载中…</div></div>';
    Promise.all([api("/api/overview"), api("/api/intel/overview").catch(function () { return null; })]).then(function (responses) {
      if (parseRoute().name !== "overview") return;
      var data = responses[0], ops = responses[1];
      state.app = data.app || state.app;
      var c = data.counts || {};
      var checks = data.last_checks || [];
      var logs = data.recent_logs || [];

      var html = "";
      if (ops) {
        html += '<div class="section-title"><h3>运营工作台 · '+esc(ops.business_day)+' 北京时间</h3></div><div class="grid cols-4">';
        html += '<a href="/intel#inspections">'+statCard("今日巡检记录",ops.findings_today,"")+'</a>';
        html += '<a href="/intel#assistant">'+statCard("待处理计划",ops.plans_open,"warn")+'</a>';
        html += '<a href="/intel#tasks">'+statCard("全部任务",ops.tasks,"")+'</a>';
        html += '<a href="/intel#knowledge">'+statCard("已发布知识",ops.knowledge_published,"ok")+'</a></div>';
      } else { html += '<p class="muted">运营汇总暂不可用，请稍后重试。</p>'; }
      html += '<p><a href="#/integrations">软件对接</a> · 已连接 '+esc(c.connected)+' / '+esc(c.integrations_total)+' · 异常 '+esc(c.abnormal)+'</p>';
      var rt = data.runtime || {};
      var dep = data.deployment || {};
      html += '<div class="section-title"><h3>系统状态</h3></div>';
      html += '<div class="card"><table><tbody>';
      html += row2("系统版本", esc(state.app.version));
      html += row2("运行环境", esc(state.app.env));
      html += row2("Worker 状态", (rt.worker && rt.worker.status === "running") ? "运行中 · " + esc(rt.worker.name) : "未知");
      html += row2("D1 数据库状态", (rt.d1 && rt.d1.status === "ok") ? "正常 · " + esc(rt.d1.database) : "异常");
      html += row2("云端存储状态", esc((rt.storage && rt.storage.r2) || "未启用") + ' <span class="hint">' + esc((rt.storage && rt.storage.note) || "") + "</span>");
      html += row2("最近部署时间", fmtTime(dep.deployed_at));
      html += row2("对应 Commit", dep.commit_sha ? '<span class="mono">' + esc(String(dep.commit_sha).slice(0, 12)) + "</span>" : '<span class="hint">未记录</span>');
      html += row2("工作流运行数量", String(data.workflow_runs_today || 0) + ' <span class="hint">（' + esc(data.workflow_note || "") + "）</span>");
      html += row2("当前时间", fmtTime(new Date().toISOString()));
      html += "</tbody></table></div>";

      html += '<div class="section-title"><h3>最近检测记录</h3></div>';
      if (!checks.length) {
        html += '<div class="card"><div class="empty">暂无检测记录。请前往「软件对接」执行连接检测。</div></div>';
      } else {
        html += '<div class="card" style="padding:6px 14px"><table><thead><tr><th>模块</th><th>结果</th><th>HTTP</th><th>耗时</th><th>时间</th></tr></thead><tbody>';
        checks.forEach(function (x) {
          html += "<tr><td>" + esc(x.integration_name || x.integration_key) + "</td><td>" + badge(x.status) +
            "</td><td>" + esc(x.http_status == null ? "—" : x.http_status) + "</td><td>" +
            esc(x.latency_ms == null ? "—" : x.latency_ms + " ms") + "</td><td>" + fmtTime(x.checked_at) + "</td></tr>";
        });
        html += "</tbody></table></div>";
      }

      html += '<div class="section-title"><h3>最近操作记录</h3></div>';
      html += '<div class="card" style="padding:6px 14px">' + logTable(logs) + "</div>";

      view.innerHTML = html;
      updateSideMeta();
    }).catch(function (err) {
      view.innerHTML = '<div class="card"><div class="empty">加载失败：' + esc(err.message) + "</div></div>";
    });
  }

  function statCard(label, value, tone) {
    return '<div class="card stat"><div class="label">' + esc(label) + '</div><div class="value ' + tone + '">' + value + "</div></div>";
  }

  function row2(label, valueHtml) {
    return "<tr><th style=\"width:200px\">" + esc(label) + "</th><td>" + valueHtml + "</td></tr>";
  }

  function updateSideMeta() {
    document.getElementById("side-version").textContent = "版本 " + state.app.version;
    document.getElementById("side-env").textContent = state.app.env === "production" ? "生产环境" : esc(state.app.env);
  }

  /* -------------------- 软件对接 -------------------- */

  function loadIntegrations() {
    return api("/api/integrations").then(function (data) {
      state.integrations = data.integrations || [];
      state.statusLabels = data.status_labels || {};
      return state.integrations;
    });
  }

  function renderIntegrations() {
    view.innerHTML = '<div class="empty"><div class="big">加载中…</div></div>';
    loadIntegrations().then(function (list) {
      var html = '<div class="note" style="margin-bottom:14px">领先 MCP、SIF、AI 模型尚未取得官方接口规范，仅登记配置，状态显示为「待验证」，不视为已对接。GitHub 与 Cloudflare 使用官方接口做真实身份校验。</div>';
      html += '<div class="grid cols-2">';
      list.forEach(function (i) {
        html += '<div class="card integration-card">';
        html += '<div class="integration-head"><div><div class="name">' + esc(i.name) + "</div>" +
          '<div class="desc">' + esc(i.description || "暂无描述") + "</div></div>" + badge(i.status) + "</div>";
        html += '<div class="integration-meta">';
        html += "<span>适配器：" + esc(i.adapter_label) + "</span>";
        html += "<span>凭证：" + esc(i.active_credential ? i.active_credential.mask : "未配置") + "</span>";
        html += "<span>最近检测：" + fmtTime(i.last_checked_at) + "</span>";
        html += "</div>";
        if (i.last_error) {
          html += '<div class="hint">' + esc(i.last_error) + "</div>";
        }
        html += '<div class="integration-actions">';
        html += '<button class="btn btn-ghost btn-sm" data-open="' + esc(i.key) + '">管理配置</button>';
        html += "</div></div>";
      });
      html += "</div>";
      view.innerHTML = html;

      Array.prototype.forEach.call(view.querySelectorAll("[data-open]"), function (btn) {
        btn.addEventListener("click", function () {
          location.hash = "#/integrations/" + btn.getAttribute("data-open");
        });
      });
    }).catch(function (err) {
      view.innerHTML = '<div class="card"><div class="empty">加载失败：' + esc(err.message) + "</div></div>";
    });
  }

  function renderIntegrationDetail(key) {
    state.currentKey = key;
    view.innerHTML = '<div class="empty"><div class="big">加载中…</div></div>';

    api("/api/integrations/" + encodeURIComponent(key)).then(function (data) {
      var i = data.integration;
      var creds = data.credentials || [];
      if (i.is_mcp) {
        renderMcpDetail(i, data.mcp || {}, data.test_listings);
        return;
      }

      var html = '<div class="section-title"><h3>' + esc(i.name) + " " + badge(i.status) +
        '</h3><a class="btn btn-ghost btn-sm" href="#/integrations">返回列表</a></div>';

      html += '<div class="card" style="margin-bottom:14px">';
      html += '<div class="integration-meta" style="margin-bottom:10px">';
      html += "<span>适配器：" + esc(i.adapter_label) + "</span>";
      html += "<span>业务级验证：" + (i.business_level ? "是" : "否") + "</span>";
      html += "<span>最近检测：" + fmtTime(i.last_checked_at) + "</span>";
      html += "</div>";
      html += '<div class="note">' + esc(i.adapter_note) + "</div>";
      if (i.last_error) html += '<div class="hint" style="color:#b02a2a">最近错误：' + esc(i.last_error) + "</div>";
      html += "</div>";

      html += '<div class="card" style="margin-bottom:14px"><h3>基础配置</h3>';
      html += '<form id="cfg-form"><div class="row">';
      html += '<div class="field"><label>显示名称</label><input id="cfg-name" type="text" value="' + esc(i.name) + '" maxlength="60" /></div>';
      html += '<div class="field"><label>认证方式</label><select id="cfg-auth">' +
        option("bearer", "Bearer Token", i.auth_type) +
        option("api_key", "API Key", i.auth_type) +
        option("basic", "Basic", i.auth_type) +
        "</select></div>";
      html += "</div>";
      html += '<div class="field"><label>服务地址（仅允许白名单内的 HTTPS 域名）</label><input id="cfg-url" type="text" value="' + esc(i.base_url || "") + '" placeholder="https://api.example.com" /></div>';
      html += '<div class="field"><label>描述</label><textarea id="cfg-desc" rows="2" maxlength="300">' + esc(i.description || "") + "</textarea></div>";
      html += '<div class="row"><label style="display:flex;align-items:center;gap:8px;font-size:13.5px"><input id="cfg-enabled" type="checkbox" ' + (i.enabled ? "checked" : "") + ' style="width:auto" /> 启用该对接模块</label></div>';
      html += '<div class="row" style="margin-top:14px"><button class="btn" type="submit">保存配置</button>';
      html += '<button class="btn btn-ghost" type="button" id="btn-test">使用当前凭证检测连接</button></div>';
      html += "</form></div>";

      html += '<div class="section-title"><h3>凭证管理</h3><button class="btn btn-sm" id="btn-add-cred" type="button">录入新凭证</button></div>';
      html += '<div class="card" style="padding:6px 14px">';
      if (!creds.length) {
        html += '<div class="empty">尚未录入凭证。录入后需先「检测」，通过后才能「启用」。</div>';
      } else {
        html += "<table><thead><tr><th>标签</th><th>掩码</th><th>状态</th><th>创建时间</th><th>操作</th></tr></thead><tbody>";
        creds.forEach(function (c) {
          html += "<tr><td>" + esc(c.label) + '</td><td class="mono">' + esc(c.mask) + "</td><td>" + credStatusBadge(c.status) +
            "</td><td>" + fmtTime(c.created_at) + "</td><td>";
          if (i.adapter !== "unsupported") {
            html += '<button class="btn btn-ghost btn-sm" data-cred-test="' + c.id + '">检测</button> ';
          }
          if (c.status === "verified") {
            html += '<button class="btn btn-sm" data-cred-activate="' + c.id + '">启用</button> ';
          }
          if (c.status !== "active") {
            html += '<button class="btn btn-ghost btn-sm" data-cred-del="' + c.id + '">删除</button>';
          }
          html += "</td></tr>";
        });
        html += "</tbody></table>";
      }
      html += "</div>";

      view.innerHTML = html;
      bindDetail(i, creds);
    }).catch(function (err) {
      view.innerHTML = '<div class="card"><div class="empty">加载失败：' + esc(err.message) + "</div></div>";
    });
  }

  function option(value, label, current) {
    return '<option value="' + value + '"' + (value === current ? " selected" : "") + ">" + esc(label) + "</option>";
  }

  function credStatusBadge(status) {
    var map = { pending: "待验证", verified: "已验证", failed: "验证失败", active: "生效中", retired: "已停用" };
    var cls = status === "active" ? "connected" : status === "failed" ? "error" : "unconfigured";
    return '<span class="badge ' + cls + '">' + esc(map[status] || status) + "</span>";
  }

  function bindDetail(i, creds) {
    var form = document.getElementById("cfg-form");
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var body = {
        name: document.getElementById("cfg-name").value.trim(),
        auth_type: document.getElementById("cfg-auth").value,
        base_url: document.getElementById("cfg-url").value.trim() || null,
        description: document.getElementById("cfg-desc").value.trim(),
        enabled: document.getElementById("cfg-enabled").checked
      };
      api("/api/integrations/" + encodeURIComponent(i.key), { method: "PATCH", body: body })
        .then(function () { toast("配置已保存"); renderIntegrationDetail(i.key); })
        .catch(function (err) { toast(err.message, true); });
    });

    document.getElementById("btn-test").addEventListener("click", function (event) {
      var btn = event.currentTarget;
      btn.disabled = true;
      btn.textContent = "检测中…";
      api("/api/integrations/" + encodeURIComponent(i.key) + "/test", { method: "POST" })
        .then(function (data) {
          toast("检测完成：" + (data.result && data.result.message ? data.result.message : "已提交"));
          renderIntegrationDetail(i.key);
        })
        .catch(function (err) {
          toast(err.message, true);
          btn.disabled = false;
          btn.textContent = "使用当前凭证检测连接";
        });
    });

    document.getElementById("btn-add-cred").addEventListener("click", function () {
      openModal("录入新凭证",
        '<div class="field"><label>凭证标签</label><input id="cred-label" type="text" maxlength="60" placeholder="例如：主账号 Token" /></div>' +
        '<div class="field"><label>凭证内容</label><textarea id="cred-secret" rows="3" placeholder="粘贴 API Key / Token"></textarea>' +
        '<div class="hint">凭证将在服务端使用 AES-256-GCM 加密后存入数据库，页面不会回显明文。</div></div>',
        '<button class="btn btn-ghost" type="button" id="modal-cancel">取消</button><button class="btn" type="button" id="cred-save">保存</button>');

      document.getElementById("modal-cancel").addEventListener("click", closeModal);
      document.getElementById("cred-save").addEventListener("click", function () {
        var label = document.getElementById("cred-label").value.trim() || "默认配置";
        var secret = document.getElementById("cred-secret").value;
        if (!secret || secret.length < 8) { toast("凭证内容至少 8 位", true); return; }
        api("/api/integrations/" + encodeURIComponent(i.key) + "/credentials", {
          method: "POST",
          body: { label: label, secret: secret }
        }).then(function () {
          closeModal();
          toast("凭证已加密保存，请先检测再启用");
          renderIntegrationDetail(i.key);
        }).catch(function (err) { toast(err.message, true); });
      });
    });

    Array.prototype.forEach.call(view.querySelectorAll("[data-cred-test]"), function (btn) {
      btn.addEventListener("click", function () {
        btn.disabled = true;
        btn.textContent = "检测中…";
        api("/api/integrations/" + encodeURIComponent(i.key) + "/credentials/" + btn.getAttribute("data-cred-test") + "/test", { method: "POST" })
          .then(function (data) {
            toast("检测完成：" + (data.result && data.result.message ? data.result.message : ""));
            renderIntegrationDetail(i.key);
          })
          .catch(function (err) {
            toast(err.message, true);
            btn.disabled = false;
            btn.textContent = "检测";
          });
      });
    });

    Array.prototype.forEach.call(view.querySelectorAll("[data-cred-activate]"), function (btn) {
      btn.addEventListener("click", function () {
        btn.disabled = true;
        btn.textContent = "切换中…";
        api("/api/integrations/" + encodeURIComponent(i.key) + "/credentials/" + btn.getAttribute("data-cred-activate") + "/activate", { method: "POST" })
          .then(function () {
            toast("已切换生效凭证");
            renderIntegrationDetail(i.key);
          })
          .catch(function (err) {
            toast(err.message, true);
            btn.disabled = false;
            btn.textContent = "启用";
          });
      });
    });

    Array.prototype.forEach.call(view.querySelectorAll("[data-cred-del]"), function (btn) {
      btn.addEventListener("click", function () {
        if (!confirm("确认删除该凭证？删除后不可恢复。")) return;
        api("/api/integrations/" + encodeURIComponent(i.key) + "/credentials/" + btn.getAttribute("data-cred-del"), { method: "DELETE" })
          .then(function () { toast("已删除"); renderIntegrationDetail(i.key); })
          .catch(function (err) { toast(err.message, true); });
      });
    });
  }

  /* -------------------- 工作流 / 智能体 -------------------- */

  function renderWorkflows() {
    api("/api/workflows").then(function (data) {
      view.innerHTML =
        '<div class="card"><div class="empty"><div class="big">' + ((data.total_definitions || 0) ? "工作流定义" : "暂无工作流") + "</div>" +
        "<div>" + esc(data.message || ("共 " + (data.total_definitions || 0) + " 个定义，累计运行 " + (data.total_runs || 0) + " 次")) + "</div>" +
        '<div class="hint" style="margin-top:10px">工作流引擎：' + (data.engine_ready ? "已就绪" : "未启用") + "</div></div></div>";
    }).catch(function (err) {
      view.innerHTML = '<div class="card"><div class="empty">加载失败：' + esc(err.message) + "</div></div>";
    });
  }

  function renderAgents() {
    api("/api/agents").then(function (data) {
      view.innerHTML = '<div class="card"><div class="empty"><div class="big">暂无智能体</div><div>' +
        esc(data.message) + "</div></div></div>";
    }).catch(function (err) {
      view.innerHTML = '<div class="card"><div class="empty">加载失败：' + esc(err.message) + "</div></div>";
    });
  }

  /* -------------------- 运行日志 -------------------- */

  function logTable(logs) {
    if (!logs || !logs.length) return '<div class="empty">暂无记录</div>';
    var cat = { auth: "认证", check: "检测", config: "配置", operation: "操作", workflow: "工作流" };
    var html = "<table><thead><tr><th style=\"width:110px\">分类</th><th style=\"width:200px\">动作</th><th>对象</th><th style=\"width:170px\">时间</th></tr></thead><tbody>";
    logs.forEach(function (l) {
      html += "<tr><td>" + esc(cat[l.category] || l.category) + "</td><td class=\"mono\">" + esc(l.action) +
        "</td><td>" + esc(l.target || "—") + "</td><td>" + fmtTime(l.created_at) + "</td></tr>";
    });
    html += "</tbody></table>";
    return html;
  }

  function renderLogs() {
    var cats = [
      { v: "", t: "全部" },
      { v: "auth", t: "认证" },
      { v: "check", t: "连接检测" },
      { v: "config", t: "配置变更" },
      { v: "operation", t: "系统操作" },
      { v: "workflow", t: "工作流" }
    ];
    var bar = '<div class="row" style="margin-bottom:14px;max-width:520px">' +
      '<select id="log-cat">' + cats.map(function (c) {
        return '<option value="' + c.v + '"' + (c.v === state.logCategory ? " selected" : "") + ">" + c.t + "</option>";
      }).join("") + "</select></div>";

    view.innerHTML = bar + '<div class="card" style="padding:6px 14px"><div class="empty">加载中…</div></div>';

    document.getElementById("log-cat").addEventListener("change", function (event) {
      state.logCategory = event.target.value;
      renderLogs();
    });

    var q = state.logCategory ? "?category=" + encodeURIComponent(state.logCategory) : "";
    api("/api/logs" + q).then(function (data) {
      view.querySelector(".card").innerHTML = logTable(data.logs);
    }).catch(function (err) {
      view.querySelector(".card").innerHTML = '<div class="empty">加载失败：' + esc(err.message) + "</div>";
    });
  }

  /* -------------------- 系统设置 -------------------- */

  function renderSettings(mode) {
    var securityOnly = mode === "security";
    api("/api/settings").then(function (data) {
      var html = "";
      if (!securityOnly) {
        html += '<div class="card" style="margin-bottom:14px"><h3>系统设置</h3><table><tbody>';
        html += row2("项目名称", esc(data.app.name));
        html += row2("版本", esc(data.app.version));
        html += row2("运行环境", esc(data.app.env));
        html += row2("会话有效期", data.security.session_ttl_hours + " 小时（最长 " + data.security.session_max_lifetime_hours + " 小时）");
        html += "</tbody></table></div>";
        html += '<div class="card"><h3>非敏感配置导出</h3><p class="muted">导出对接模块的公开配置，不包含任何凭证与日志。</p>' +
          '<button class="btn btn-ghost" id="btn-export" type="button">下载 JSON</button></div>';
      } else {
        html += '<div class="card" style="margin-bottom:14px"><h3>系统登录账号与安全</h3><table><tbody>';
        html += row2("管理员账号", "admin（会话登录）");
        html += row2("凭证加密", esc(data.security.credential_encryption));
        html += row2("会话有效期", data.security.session_ttl_hours + " 小时（最长 " + data.security.session_max_lifetime_hours + " 小时）");
        html += row2("密码派生", "PBKDF2-SHA256 / " + data.security.pbkdf2_iterations + " 次迭代");
        html += "</tbody></table></div>";
        html += '<div class="card" style="margin-bottom:14px"><h3>修改管理员密码</h3>' +
          '<form id="pwd-form">' +
          '<div class="field"><label>当前密码</label><input id="pwd-cur" type="password" autocomplete="current-password" /></div>' +
          '<div class="field"><label>新密码（不少于 ' + data.security.password_min_length + ' 位，需含字母与数字）</label><input id="pwd-new" type="password" autocomplete="new-password" /></div>' +
          '<div class="field"><label>确认新密码</label><input id="pwd-new2" type="password" autocomplete="new-password" /></div>' +
          '<button class="btn" type="submit">更新密码</button>' +
          '<div class="hint">密码更新后所有会话立即失效，需要使用新密码重新登录。</div>' +
          "</form></div>";
        html += '<div class="card" style="margin-bottom:14px"><h3>会话管理</h3><div style="padding:6px 0">';
        var sessions = data.sessions || [];
        if (!sessions.length) html += '<div class="empty">暂无活动会话</div>';
        else {
          html += "<table><thead><tr><th>设备</th><th>最近活动</th><th>到期</th><th>操作</th></tr></thead><tbody>";
          sessions.forEach(function (s) {
            html += "<tr><td>" + (s.current ? "<strong>当前会话</strong><br>" : "") + '<span class="hint">' + esc((s.user_agent || "未知设备").slice(0, 60)) + "</span></td><td>" +
              fmtTime(s.last_seen_at) + "</td><td>" + fmtTime(s.expires_at) + "</td><td>" +
              (s.current ? "—" : '<button class="btn btn-ghost btn-sm" data-revoke="' + s.id + '">注销</button>') + "</td></tr>";
          });
          html += "</tbody></table>";
        }
        html += "</div></div>";
      }
      view.innerHTML = html;

      if (securityOnly) {
        document.getElementById("pwd-form").addEventListener("submit", function (event) {
          event.preventDefault();
          var cur = document.getElementById("pwd-cur").value;
          var np = document.getElementById("pwd-new").value;
          var np2 = document.getElementById("pwd-new2").value;
          if (np !== np2) { toast("两次输入的新密码不一致", true); return; }
          api("/api/auth/change-password", { method: "POST", body: { current_password: cur, new_password: np } })
            .then(function () {
              toast("密码已更新，请重新登录");
              setTimeout(function () { location.replace("/login"); }, 1200);
            })
            .catch(function (err) { toast(err.message, true); });
        });
        Array.prototype.forEach.call(view.querySelectorAll("[data-revoke]"), function (btn) {
          btn.addEventListener("click", function () {
            api("/api/sessions/" + btn.getAttribute("data-revoke"), { method: "DELETE" })
              .then(function () { toast("会话已注销"); renderSettings("security"); })
              .catch(function (err) { toast(err.message, true); });
          });
        });
      } else {
        document.getElementById("btn-export").addEventListener("click", function () {
          api("/api/settings/export").then(function (res) {
            var blob = new Blob([JSON.stringify(res.data, null, 2)], { type: "application/json" });
            var a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = "ai-1-config-export.json";
            a.click();
            URL.revokeObjectURL(a.href);
            toast("已导出");
          }).catch(function (err) { toast(err.message, true); });
        });
      }
    }).catch(function (err) {
      view.innerHTML = '<div class="card"><div class="empty">加载失败：' + esc(err.message) + "</div></div>";
    });
  }

  /* -------------------- 启动 -------------------- */

  document.getElementById("logout-btn").addEventListener("click", function () {
    api("/api/auth/logout", { method: "POST" })
      .then(function () { location.replace("/login"); })
      .catch(function () { location.replace("/login"); });
  });

  document.getElementById("menu-btn").addEventListener("click", function () {
    document.getElementById("sidebar").classList.add("open");
    document.getElementById("bg-mask").classList.add("show");
  });

  document.getElementById("bg-mask").addEventListener("click", function () {
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("bg-mask").classList.remove("show");
  });


  /* ---------------------- 领星 MCP 专用面板 ---------------------- */

  function mcpStateMeta(status) {
    var map = {
      unconfigured: "尚未配置密钥",
      checking: "正在握手",
      connected: "握手成功，可正常调用",
      connected_no_tools: "握手成功，但服务端未返回工具",
      credential_invalid: "密钥无效或已失效",
      forbidden: "账号权限不足或无 MCP 开通",
      not_found: "服务地址不正确",
      protocol_mismatch: "协议不兼容",
      rate_limited: "请求过于频繁",
      timeout: "连接超时",
      error: "连接异常",
      disabled: "已停用"
    };
    return map[status] || status;
  }

  function mcpKv(label, value) {
    return '<div class="mcp-kv"><span class="mcp-k">' + esc(label) + '</span><span class="mcp-v">' + (value || "—") + "</span></div>";
  }

  function renderMcpDetail(i, mcp, testListings) {
    state.currentKey = i.key;
    var html = '<div class="section-title"><h3>' + esc(i.name) + " " + badge(i.status) +
      '</h3><a class="btn btn-ghost btn-sm" href="#/integrations">返回列表</a></div>';

    html += '<div class="card" style="margin-bottom:14px">';
    html += '<div class="mcp-head"><div><div class="mcp-title">' + esc(mcpStateMeta(mcp.status)) + '</div>' +
      '<div class="note">' + esc(i.adapter_note || "") + "</div></div>" +
      '<div class="mcp-time">最近连接：' + fmtTime(mcp.connected_at || mcp.last_checked_at) + "</div></div>";
    html += '<div class="mcp-grid">';
    html += mcpKv("服务地址", mcp.base_url ? '<span class="mono">' + esc(mcp.base_url) + "</span>" : "—");
    html += mcpKv("请求头名称", '<span class="mono">' + esc(mcp.header_name || "X-Mcp-Key") + "</span>");
    var firstAccount = (mcp.accounts && mcp.accounts[0]) || null;
    var maskHtml = mcp.mask
      ? '<span class="mono">' + esc(mcp.mask) + "</span>"
      : firstAccount
        ? '<span class="mono">' + esc(firstAccount.mask) + '</span><span class="note">（待验证）</span>'
        : "未配置";
    html += mcpKv("密钥掩码", maskHtml);
    html += mcpKv("当前生效账号", esc(mcp.account_label || "—") + (mcp.account_note ? '<span class="note">（' + esc(mcp.account_note) + "）</span>" : ""));
    html += mcpKv("协议版本", esc(mcp.protocol_version || "—"));
    html += mcpKv("服务端", esc((mcp.server_name || "—") + (mcp.server_version ? " " + mcp.server_version : "")));
    html += mcpKv("MCP 工具数量", mcp.tools_count === null || mcp.tools_count === undefined ? "—" : String(mcp.tools_count));
    html += mcpKv("业务工具数量", mcp.business_tools_count === null || mcp.business_tools_count === undefined ? "未返回" : String(mcp.business_tools_count));
    html += mcpKv("是否还有更多工具", mcp.has_more ? "是（可继续分页拉取）" : "否");
    html += "</div>";
    if (mcp.last_error) html += '<div class="hint" style="color:#b02a2a">最近失败原因：' + esc(mcp.last_error) + "</div>";
    html += '<div id="mcp-result"></div>';
    html += "</div>";

    html += '<div class="card" style="margin-bottom:14px"><h3>连接配置</h3>';
    html += '<form id="mcp-form">';
    html += '<div class="field"><label>MCP 服务器地址（URL）</label><input id="mcp-url" type="text" value="' +
      esc(mcp.base_url || (mcp.defaults && mcp.defaults.url) || "") + '" placeholder="https://openmcp.lingxing.com/mcp-servers/lingxing-mcp" /></div>';
    html += '<div class="row"><div class="field"><label>请求头名称（Name）</label><input id="mcp-header" type="text" value="' +
      esc(mcp.header_name || "X-Mcp-Key") + '" /></div>';
    html += '<div class="field"><label>账号备注（可选）</label><input id="mcp-note" type="text" maxlength="60" value="" placeholder="例如：主账号 / 美国站" /></div></div>';
    html += '<div class="field"><label>密钥（Value）</label><div class="secret-wrap">' +
      '<input id="mcp-secret" type="password" autocomplete="new-password" placeholder="' +
      (mcp.mask ? "已保存 " + esc(mcp.mask) + "，留空表示沿用当前密钥" : "粘贴领星 MCP 密钥") + '" />' +
      '<button type="button" class="btn btn-ghost btn-sm" id="mcp-toggle">显示</button></div>' +
      '<div class="hint">密钥仅在服务端加密保存（AES-256-GCM），保存后只显示掩码，无法再次获取明文。</div></div>';
    html += '<div class="row" style="margin-top:8px">' +
      '<button class="btn" type="submit">保存并连接</button>' +
      '<button class="btn btn-ghost" type="button" id="mcp-recheck">重新检测</button>' +
      '<button class="btn btn-ghost" type="button" id="mcp-change">更换密钥</button>' +
      '<button class="btn btn-ghost" type="button" id="mcp-tools">查看工具</button>' +
      (i.enabled
        ? '<button class="btn btn-ghost" type="button" id="mcp-disable">停用连接</button>'
        : '<button class="btn btn-ghost" type="button" id="mcp-enable">启用连接</button>') +
      "</div></form></div>";

    var accounts = mcp.accounts || [];
    html += '<div class="section-title"><h3>账号与凭证</h3><span class="note">共 ' + accounts.length + " 个账号，切换无需改动云端配置</span></div>";
    html += '<div class="card" style="padding:6px 14px">';
    if (!accounts.length) {
      html += '<div class="empty">尚未保存任何账号。填写上方三项信息后点击「保存并连接」，系统会自动完成协议握手与工具发现。</div>';
    } else {
      html += "<table><thead><tr><th>账号</th><th>请求头</th><th>密钥掩码</th><th>状态</th><th>最近验证</th><th>操作</th></tr></thead><tbody>";
      accounts.forEach(function (a) {
        html += "<tr><td>" + esc(a.label || "—") + (a.account_note ? '<div class="note">' + esc(a.account_note) + "</div>" : "") +
          '</td><td class="mono">' + esc(a.header_name || "X-Mcp-Key") + '</td><td class="mono">' + esc(a.mask) +
          "</td><td>" + credStatusBadge(a.status) + "</td><td>" + fmtTime(a.last_verified_at) + "</td><td>";
        if (!a.is_active) {
          html += '<button class="btn btn-ghost btn-sm" data-mcp-switch="' + a.id + '">测试并切换</button>';
        } else {
          html += '<span class="note">当前生效</span>';
        }
        html += "</td></tr>";
      });
      html += "</tbody></table>";
    }
    html += "</div>";

    if (testListings) {
      html += '<div class="card"><h3>测试连接 · 同 ASIN 双店核对</h3>' +
        '<p>使用当前测试连接。依次填写第一家店的两个不同 MSKU 商品编号和第二家店的一个商品编号，均须为同一 ASIN。只核对匹配和字段覆盖。</p>' +
        '<form id="test-listings"><div class="row">' +
        ["店铺 A 商品一","店铺 A 商品二","店铺 B 商品"].map(label =>
          '<label class="field">'+label+'<input required name="id" placeholder="pc_…" autocomplete="off"></label>').join("") +
        '</div><button class="btn" type="submit">只读核对</button><p role="status"></p></form></div>';
    }
    view.innerHTML = html;
    bindMcpDetail(i, mcp);
    if (testListings) {
      const form = document.getElementById("test-listings");
      const button = form.querySelector("button"), result = form.querySelector("p");
      form.oninput = () => { result.textContent = ""; };
      form.onsubmit = async event => {
        event.preventDefault();
        if (button.disabled) return;
        const ids = new FormData(form).getAll("id").map(id=>id.trim());
        button.disabled = true;
        result.textContent = "正在核对两个店铺…";
        try {
          const {coverage:c} = await api("/api/intel/live/test-listings",{method:"POST",body:{ids}});
          const status = ok => ok ? "有数据" : "未验证";
          result.textContent = "商品匹配 " + c.listing.filter(Boolean).length + "/3 · " +
            c.stores.map((row,index)=> "店铺 " + (index ? "B" : "A") + " 业绩 " + status(row.performance) + "，利润 " + status(row.profit)).join(" · ");
        } catch (error) { result.textContent = error.message; }
        finally {
          button.disabled = false;
          if (new FormData(form).getAll("id").some((v,i)=>v.trim()!==ids[i])) result.textContent="商品已变更，请重新核对";
        }
      };
    }
  }

  function mcpShowResult(kind, title, message, hint, stages) {
    var box = document.getElementById("mcp-result");
    if (!box) return;
    var html = '<div class="mcp-alert ' + kind + '"><div class="mcp-alert-title">' + esc(title) + "</div>";
    if (message) html += '<div class="mcp-alert-msg">' + esc(message) + "</div>";
    if (hint) html += '<div class="mcp-alert-hint">建议：' + esc(hint) + "</div>";
    if (stages && stages.length) {
      html += '<ul class="mcp-stages">';
      stages.forEach(function (st) {
        html += "<li>" + (st.ok ? "✓" : "✕") + " " + esc(st.stage) + (st.detail ? " · " + esc(st.detail) : "") + "</li>";
      });
      html += "</ul>";
    }
    html += "</div>";
    box.innerHTML = html;
  }

  function bindMcpDetail(i, mcp) {
    var form = document.getElementById("mcp-form");
    var secretInput = document.getElementById("mcp-secret");

    document.getElementById("mcp-toggle").addEventListener("click", function (event) {
      var btn = event.currentTarget;
      if (secretInput.type === "password") {
        secretInput.type = "text";
        btn.textContent = "隐藏";
      } else {
        secretInput.type = "password";
        btn.textContent = "显示";
      }
    });

    function submitConnect(btn) {
      var payload = {
        base_url: document.getElementById("mcp-url").value.trim(),
        header_name: document.getElementById("mcp-header").value.trim(),
        account_note: document.getElementById("mcp-note").value.trim()
      };
      if (secretInput.value.trim()) payload.secret = secretInput.value.trim();
      if (!payload.secret && !(mcp.accounts && mcp.accounts.length)) {
        toast("请填写领星 MCP 密钥", true);
        return;
      }
      var label = btn.textContent;
      btn.disabled = true;
      btn.textContent = "连接中…";
      mcpShowResult("pending", "正在执行 MCP 握手", "步骤：initialize → notifications/initialized → tools/list → 鉴权探针，约需 4-6 秒。");
      api("/api/integrations/" + encodeURIComponent(i.key) + "/mcp/connect", { method: "POST", body: payload })
        .then(function (data) {
          var r = data.result || {};
          toast("已连接：" + (data.integration ? data.integration.status_label : "成功"));
          renderMcpDetail(data.integration, data.mcp);
          mcpShowResult("ok", "连接成功",
            "协议 " + (r.protocol_version || "—") + "；MCP 工具 " + (r.tools_count || 0) + " 个" +
            (r.business_tools_count === null || r.business_tools_count === undefined ? "" : "；业务工具 " + r.business_tools_count + " 个"),
            null, r.stages);
        })
        .catch(function (err) {
          var p = err.payload || {};
          if (p.integration && p.mcp) {
            renderMcpDetail(p.integration, p.mcp);
          }
          mcpShowResult("fail", "连接失败", p.message || err.message, p.hint, p.stages);
          var again = document.getElementById("mcp-form");
          if (again) {
            var submitBtn = again.querySelector('button[type="submit"]');
            if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = label; }
          }
        });
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      submitConnect(event.submitter || form.querySelector('button[type="submit"]'));
    });

    document.getElementById("mcp-recheck").addEventListener("click", function (event) {
      var btn = event.currentTarget;
      btn.disabled = true;
      btn.textContent = "检测中…";
      mcpShowResult("pending", "正在重新检测", "使用当前生效凭证重新握手。");
      api("/api/integrations/" + encodeURIComponent(i.key) + "/mcp/recheck", { method: "POST", body: {} })
        .then(function (data) {
          var r = data.result || {};
          renderMcpDetail(data.integration, data.mcp);
          mcpShowResult("ok", "检测通过", "协议 " + (r.protocol_version || "—") + "；工具 " + (r.tools_count || 0) + " 个", null, r.stages);
        })
        .catch(function (err) {
          var p = err.payload || {};
          if (p.integration && p.mcp) {
            renderMcpDetail(p.integration, p.mcp);
          }
          mcpShowResult("fail", "检测未通过", p.message || err.message, p.hint, p.stages);
          var again = document.getElementById("mcp-recheck");
          if (again) { again.disabled = false; again.textContent = "重新检测"; }
        });
    });

    document.getElementById("mcp-change").addEventListener("click", function () {
      secretInput.value = "";
      secretInput.type = "password";
      document.getElementById("mcp-toggle").textContent = "显示";
      secretInput.focus();
      toast("请输入新密钥后点击「保存并连接」，旧连接在新密钥验证通过前不受影响");
    });

    document.getElementById("mcp-tools").addEventListener("click", function () {
      openMcpTools(i.key, null, []);
    });

    var disableBtn = document.getElementById("mcp-disable");
    if (disableBtn) {
      disableBtn.addEventListener("click", function () {
        api("/api/integrations/" + encodeURIComponent(i.key) + "/mcp/disable", { method: "POST" })
          .then(function (data) {
            toast("已停用连接");
            renderMcpDetail(data.integration, data.mcp);
          })
          .catch(function (err) { toast(err.message, true); });
      });
    }
    var enableBtn = document.getElementById("mcp-enable");
    if (enableBtn) {
      enableBtn.addEventListener("click", function () {
        api("/api/integrations/" + encodeURIComponent(i.key) + "/mcp/enable", { method: "POST" })
          .then(function (data) {
            toast("已启用，请点击重新检测确认连接");
            renderMcpDetail(data.integration, data.mcp);
          })
          .catch(function (err) { toast(err.message, true); });
      });
    }

    Array.prototype.forEach.call(view.querySelectorAll("[data-mcp-switch]"), function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-mcp-switch");
        btn.disabled = true;
        btn.textContent = "测试中…";
        mcpShowResult("pending", "正在验证该账号", "验证通过后才会切换为生效账号，失败不影响当前连接。");
        api("/api/integrations/" + encodeURIComponent(i.key) + "/mcp/connect", {
          method: "POST",
          body: { credential_id: id, base_url: document.getElementById("mcp-url").value.trim() || mcp.base_url }
        })
          .then(function (data) {
            var r = data.result || {};
            mcpShowResult("ok", "已切换到该账号", "协议 " + (r.protocol_version || "—") + "；工具 " + (r.tools_count || 0) + " 个", null, r.stages);
            setTimeout(function () { renderMcpDetail(data.integration, data.mcp); }, 900);
          })
          .catch(function (err) {
            var p = err.payload || {};
            mcpShowResult("fail", "切换失败，原连接保持不变", p.message || err.message, p.hint, p.stages);
            btn.disabled = false;
            btn.textContent = "测试并切换";
          });
      });
    });
  }

  function openMcpTools(key, cursor, acc) {
    var body = '<div class="hint">数据来自真实 tools/list 调用，不含预设内容。</div>' +
      '<div id="mcp-tools-list"><div class="empty">加载中…</div></div>' +
      '<div style="margin-top:10px"><button class="btn btn-ghost btn-sm" type="button" id="mcp-tools-more" style="display:none">加载更多</button></div>';
    openModal("MCP 工具列表", body, '<button class="btn btn-ghost" type="button" id="modal-cancel">关闭</button>');
    document.getElementById("modal-cancel").addEventListener("click", closeModal);

    function load(nextCursor) {
      var url = "/api/integrations/" + encodeURIComponent(key) + "/mcp/tools" + (nextCursor ? "?cursor=" + encodeURIComponent(nextCursor) : "");
      api(url).then(function (data) {
        var list = data.tools || [];
        acc = acc.concat(list);
        var html = "";
        if (!acc.length) {
          html = '<div class="empty">服务端未返回工具</div>';
        } else {
          html += '<div class="tools-list">';
          acc.forEach(function (t) {
            html += '<div class="tool-item"><div class="tool-name mono">' + esc(t.name) + "</div>" +
              '<div class="tool-desc">' + esc(t.description || "无描述") + "</div></div>";
          });
          html += "</div>";
        }
        document.getElementById("mcp-tools-list").innerHTML = html;
        var more = document.getElementById("mcp-tools-more");
        if (data.next_cursor) {
          more.style.display = "inline-block";
          more.onclick = function () {
            more.disabled = true;
            load(data.next_cursor);
            more.disabled = false;
          };
        } else {
          more.style.display = "none";
        }
      }).catch(function (err) {
        var p = err.payload || {};
        document.getElementById("mcp-tools-list").innerHTML = '<div class="empty">加载失败：' + esc(p.message || err.message) + "</div>";
      });
    }
    load(cursor);
  }

  api("/api/session").then(function (data) {
    state.csrf = data.csrf_token;
    var exp = new Date(data.expires_at);
    document.getElementById("session-info").textContent = "会话至 " + exp.getHours() + ":" + String(exp.getMinutes()).padStart(2, "0");
    if (!location.hash) location.hash = "#/overview";
    route();
  }).catch(function () {
    location.replace("/login");
  });
})();
