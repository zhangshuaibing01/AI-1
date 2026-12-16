/* P08-UI-001 第 01 页运营工作台。优先读取真实计划、任务、巡检与调用记录接口；
   按正确统计口径展示，未接入项明确显示状态与原因，不以总任务数/历史调用数冒充实时执行数。 */
(function () {
  "use strict";
  var PANEL_ID = "p08-ui-001-fixed-areas";

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function isOverview() {
    return !location.hash || location.hash === "#/overview" || location.hash === "#" || location.hash === "#/";
  }
  function get(path) {
    return fetch(path, { credentials: "same-origin", cache: "no-store" }).then(function (r) {
      if (!r.ok) return Promise.reject(new Error("HTTP " + r.status));
      return r.json().then(function (d) { if (d.success === false) throw new Error(d.message || "接口异常"); return d; });
    });
  }
  function cstDayRange(day) {
    var start = Date.parse(day + "T00:00:00+08:00");
    return [new Date(start).toISOString(), new Date(start + 86400000).toISOString()];
  }
  function inRange(value, startIso, endIso) {
    if (!value) return false;
    var t = Date.parse(value);
    return Number.isFinite(t) && t >= Date.parse(startIso) && t < Date.parse(endIso);
  }
  function localDay() { return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10); }
  function card(label, value, status, detail) {
    var labels = { not_connected: "未接入", upstream_error: "接口异常", unauthorized: "未授权", insufficient: "数据不足", identity_conflict: "身份冲突" };
    var bad = Object.prototype.hasOwnProperty.call(labels, status);
    return '<div class="card stat ps-wp-card"><div class="label">' + esc(label) + '</div><div class="value ' + esc(status) + '" data-status="' + esc(status) + '">' +
      (bad ? esc(labels[status]) : esc(value)) + '</div><div class="hint">' + esc(detail || "") + "</div></div>";
  }
  function removePanel() { var old = document.getElementById(PANEL_ID); if (old) old.remove(); }

  function render(view, data) {
    if (!isOverview() || !view || !view.textContent.includes("运营工作台")) { removePanel(); return; }
    var existing = document.getElementById(PANEL_ID);
    if (existing) existing.remove();
    var panel = document.createElement("section");
    panel.id = PANEL_ID;
    panel.setAttribute("aria-label", "运营工作台");
    var day = (data.overview && data.overview.business_day) || localDay();
    var range = cstDayRange(day);
    var overview = data.overview;
    var tasks = (data.tasks && Array.isArray(data.tasks.tasks)) ? data.tasks.tasks : null;
    var runs = (data.runs && Array.isArray(data.runs.runs)) ? data.runs.runs : null;
    var findings = (data.findings && Array.isArray(data.findings.findings)) ? data.findings.findings : null;
    var plans = (data.plans && Array.isArray(data.plans.plans)) ? data.plans.plans : null;

    var pendingValue = overview ? overview.plans_open : "接口异常";
    var pendingStatus = overview ? "ok" : "upstream_error";
    var pendingDetail = overview ? "来源 /api/intel/overview · 待处理计划（draft/partial）；业务时区 Asia/Shanghai"
      : "无法读取 /api/intel/overview" + (data.errors.overview ? "：" + data.errors.overview : "");

    var todayQueue = null, queueStatus = "upstream_error", queueDetail = "读取 /api/intel/tasks 失败";
    if (tasks) {
      var scheduledToday = tasks.filter(function (t) {
        return inRange(t.next_run_at, range[0], range[1]) && ["completed", "cancelled"].indexOf(t.status) < 0;
      });
      todayQueue = scheduledToday.length;
      queueStatus = "ok";
      queueDetail = "来源 /api/intel/tasks · 计划下次运行时间(next_run_at)落在今日且未完成/未取消的任务；不是全部任务数";
    }

    var aiRunning = null, runningStatus = "upstream_error", runningDetail = "读取 /api/intel/task-runs 失败";
    if (runs) {
      var running = runs.filter(function (r) { return r.status === "running" && inRange(r.started_at || r.created_at, range[0], range[1]); });
      aiRunning = running.length;
      runningStatus = "ok";
      runningDetail = "来源 /api/intel/task-runs · 今日 started_at 且 status=running 的任务执行记录；不混入模型历史调用数";
    }

    var done = null, doneStatus = "upstream_error", doneDetail = "读取 /api/intel/task-runs 失败";
    if (runs) {
      var todayDone = runs.filter(function (r) {
        return ["completed", "success", "partial"].indexOf(r.status) >= 0 && inRange(r.finished_at || r.started_at || r.created_at, range[0], range[1]);
      });
      done = todayDone.length;
      doneStatus = "ok";
      doneDetail = "来源 /api/intel/task-runs · 今日完成时间/开始时间落在今日的 completed/success/partial 执行记录";
    }

    var anomalies = null, anomStatus = "upstream_error", anomDetail = "读取 /api/intel/findings 失败";
    if (findings) {
      var badFindings = findings.filter(function (f) {
        return ["warning", "critical", "risk"].indexOf(String(f.result || "")) >= 0 && inRange(f.checked_at || f.created_at, range[0], range[1]);
      });
      anomalies = badFindings.length;
      anomStatus = "ok";
      anomDetail = "来源 /api/intel/findings · 今日 warning/critical 巡检发现数（不把 pending/insufficient 算作异常）";
    }

    var keyTasks = "";
    if (tasks) {
      var active = tasks.filter(function (t) { return ["completed", "cancelled"].indexOf(t.status) < 0; }).slice(0, 6);
      keyTasks = active.length
        ? '<div class="table-wrap" style="overflow:auto"><table class="table"><thead><tr><th>任务</th><th>类型</th><th>状态</th><th>下次运行</th></tr></thead><tbody>' +
          active.map(function (t) { return "<tr><td>" + esc(t.name || t.id) + "</td><td>" + esc(t.task_type || "") + "</td><td>" + esc(t.status || "") + "</td><td>" + esc(t.next_run_at || "—") + "</td></tr>"; }).join("") + "</tbody></table></div>"
        : '<p class="hint">暂无未完成任务。</p>';
    } else keyTasks = '<p class="hint">接口异常：' + esc(data.errors.tasks || "任务接口不可用") + "</p>";

    var feed = "";
    if (runs) {
      var recent = runs.slice().sort(function (a, b) { return String(b.started_at || b.created_at || "").localeCompare(String(a.started_at || a.created_at || "")); }).slice(0, 6);
      feed = recent.length ? '<div class="table-wrap" style="overflow:auto"><table class="table"><thead><tr><th>时间</th><th>任务</th><th>状态</th><th>来源</th></tr></thead><tbody>' +
        recent.map(function (r) { return "<tr><td>" + esc(String(r.started_at || r.created_at || "").replace("T", " ").slice(0, 16)) + "</td><td>" + esc(r.task_name || r.task_id || "—") + "</td><td>" + esc(r.status || "") + "</td><td>" + esc(r.source || "") + "</td></tr>"; }).join("") + "</tbody></table></div>"
        : '<p class="hint">暂无任务执行记录。</p>';
    } else feed = '<p class="hint">接口异常：' + esc(data.errors.runs || "执行记录接口不可用") + "</p>";

    var planList = "";
    if (plans) {
      var openPlans = plans.filter(function (p) { return ["draft", "partial"].indexOf(p.status) >= 0; }).slice(0, 5);
      planList = openPlans.length ? '<div class="table-wrap" style="overflow:auto"><table class="table"><thead><tr><th>计划</th><th>产品</th><th>状态</th><th>更新时间</th></tr></thead><tbody>' +
        openPlans.map(function (p) { return "<tr><td>" + esc(p.title || p.id) + "</td><td>" + esc(p.product_id || "—") + "</td><td>" + esc(p.status || "") + "</td><td>" + esc(String(p.updated_at || p.created_at || "").replace("T", " ").slice(0, 16)) + "</td></tr>"; }).join("") + "</tbody></table></div>"
        : '<p class="hint">暂无待人工处理计划。</p>';
    } else planList = '<p class="hint">接口异常：' + esc(data.errors.plans || "计划接口不可用") + "</p>";

    panel.innerHTML =
      '<div class="section-title"><h3>运营工作台 · ' + esc(day) + '（北京时间）</h3></div>' +
      '<p class="hint">数据来源：/api/intel/overview、/api/intel/tasks、/api/intel/task-runs、/api/intel/findings、/api/intel/plans。真实数据与未接入状态严格区分；系统技术概览保留在页面下方系统管理区域。</p>' +
      '<div class="grid cols-4">' +
        card("待人工处理", pendingValue, pendingStatus, pendingDetail) +
        card("今日待执行", todayQueue, queueStatus, queueDetail) +
        card("AI执行中", aiRunning, runningStatus, runningDetail) +
        card("今日已完成", done, doneStatus, doneDetail) +
      "</div>" +
      '<div class="grid cols-4" style="margin-top:10px">' +
        card("经营异常", anomalies, anomStatus, anomDetail) +
        card("重点运营产品", null, "not_connected", "未接入：尚无所属客户/店铺授权范围内的重点产品经营汇总接口；不以演示数据或 0 填充") +
      "</div>" +
      '<div class="card" style="margin-top:10px"><div class="label">待人工处理 · 计划列表</div>' + planList + "</div>" +
      '<div class="card" style="margin-top:10px"><div class="label">重点运营任务</div>' + keyTasks + "</div>" +
      '<div class="card" style="margin-top:10px"><div class="label">AI工作动态（任务执行记录）</div>' + feed + "</div>";
    view.insertBefore(panel, view.firstChild);
    var oldChildren = Array.from(view.children).filter(function (n) { return n !== panel && !n.classList.contains("ps-page-head"); });
    if (oldChildren.length) {
      var marker = document.getElementById("ps-system-overview-label");
      if (!marker) {
        marker = document.createElement("div");
        marker.id = "ps-system-overview-label";
        marker.className = "section-title";
        marker.style.marginTop = "18px";
        marker.innerHTML = "<h3>系统管理概览（运行状态 · 技术日志 · 连接诊断）</h3>";
        panel.insertAdjacentElement("afterend", marker);
      }
    }
  }

  function refresh(view) {
    if (!isOverview()) { removePanel(); return; }
    Promise.all([
      get("/api/intel/overview").catch(function (e) { return { __error: e.message }; }),
      get("/api/intel/tasks").catch(function (e) { return { __error: e.message }; }),
      get("/api/intel/task-runs?limit=100").catch(function (e) { return { __error: e.message }; }),
      get("/api/intel/findings?limit=100").catch(function (e) { return { __error: e.message }; }),
      get("/api/intel/plans").catch(function (e) { return { __error: e.message }; })
    ]).then(function (res) {
      function val(x) { return x && !x.__error ? x : null; }
      render(view, {
        overview: val(res[0]), tasks: val(res[1]), runs: val(res[2]), findings: val(res[3]), plans: val(res[4]),
        errors: { overview: res[0].__error, tasks: res[1].__error, runs: res[2].__error, findings: res[3].__error, plans: res[4].__error }
      });
    }).catch(function (e) {
      render(view, { overview: null, tasks: null, runs: null, findings: null, plans: null, errors: { overview: e.message } });
    });
  }

  var view = document.getElementById("view");
  if (!view) return;
  var scheduled = false;
  var observer = new MutationObserver(function () {
    if (scheduled) return;
    scheduled = true;
    Promise.resolve().then(function () {
      scheduled = false;
      if (isOverview() && view.textContent.includes("运营工作台") && !document.getElementById(PANEL_ID)) refresh(view);
      else if (!isOverview() && document.getElementById(PANEL_ID)) removePanel();
    });
  });
  observer.observe(view, { childList: true });
  window.addEventListener("hashchange", function () { refresh(view); });
  refresh(view);
})();