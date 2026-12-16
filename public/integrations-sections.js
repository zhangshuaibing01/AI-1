/* 第12页 软件对接中心：软件接入之外的五个独立二级工作区（各读对应接口，不共用同一内容）。 */
(function () {
  "use strict";
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function dt(v) { return v ? String(v).replace("T", " ").slice(0, 16) : "—"; }
  function tag(text, cls) { return '<span class="badge ' + (cls || "") + '">' + esc(text) + "</span>"; }
  function api(path) {
    return fetch(path, { credentials: "same-origin", cache: "no-store" }).then(function (r) {
      if (r.status === 401) { location.href = "/login"; throw new Error("未登录"); }
      return r.json().then(function (d) {
        if (!r.ok || d.success === false) throw new Error(d.message || "请求失败");
        return d;
      });
    });
  }
  function wrap(section, title, subtitle, inner) {
    return '<div class="card" data-page12-section="' + section + '">' +
      '<div class="section-title" style="margin-top:0"><h3>' + esc(title) + '</h3></div>' +
      '<p class="note">' + esc(subtitle) + '</p>' + inner + '</div>';
  }
  function gap(title, code, detail) {
    return '<div class="card" data-gap="' + esc(code) + '" style="border-style:dashed"><h3>' + esc(title) + '</h3>' +
      '<p class="note">真实缺口（planned / defined，未实现）：' + esc(detail) + '</p>' +
      '<div class="mono note">' + esc(code) + '</div></div>';
  }
  function renderCustomers(view) {
    view.innerHTML = '<div class="empty"><div class="big">加载中…</div></div>';
    api("/api/models/identity/audit").then(function (a) {
      var mapped = Array.isArray(a.mapped) ? a.mapped : [];
      var unmapped = Array.isArray(a.unmapped) ? a.unmapped : (Array.isArray(a.unmapped_stores) ? a.unmapped_stores : []);
      var entities = {};
      mapped.forEach(function (m) { (m.entity_ids || []).forEach(function (id) { entities[id] = true; }); });
      var html = '<div class="grid cols-4" style="margin-bottom:12px">' +
        '<div class="card stat"><div class="label">已映射店铺</div><div class="value">' + mapped.length + '</div></div>' +
        '<div class="card stat"><div class="label">未映射店铺</div><div class="value">' + unmapped.length + '</div></div>' +
        '<div class="card stat"><div class="label">关联业务主体</div><div class="value">' + Object.keys(entities).length + '</div></div>' +
        '<div class="card stat"><div class="label">多主体冲突店铺</div><div class="value">' + mapped.filter(function (m) { return (m.entity_ids || []).length > 1; }).length + '</div></div>' +
        '</div>';
      html += '<div class="card" style="padding:6px 14px;margin-bottom:12px"><h3 style="padding:10px 0 4px">已映射店铺（只读审计）</h3>';
      if (!mapped.length) html += '<div class="empty">暂无已映射店铺</div>';
      else {
        html += '<table><thead><tr><th>连接</th><th>店铺</th><th>业务主体 / 客户</th><th>状态</th></tr></thead><tbody>';
        mapped.forEach(function (m) {
          var ids = m.entity_ids || [];
          html += '<tr><td class="mono">' + esc(m.integration_key || "—") + '</td><td class="mono">' + esc(m.store_id || "—") +
            '</td><td>' + esc(ids.join("、") || "—") + '</td><td>' +
            (ids.length > 1 ? tag("身份冲突：需明确选择主体", "error") : ids.length === 1 ? tag("唯一有效映射", "ok") : tag("未授权", "error")) + '</td></tr>';
        });
        html += '</tbody></table>';
      }
      html += '</div>';
      html += '<div class="card" style="padding:6px 14px;margin-bottom:12px"><h3 style="padding:10px 0 4px">未映射店铺（未授权）</h3>';
      if (!unmapped.length) html += '<div class="empty">暂无未映射店铺</div>';
      else {
        html += '<table><thead><tr><th>连接</th><th>店铺</th><th>引用来源</th><th>商品数</th><th>状态</th></tr></thead><tbody>';
        unmapped.forEach(function (u) {
          html += '<tr><td class="mono">' + esc(u.integration_key || "—") + '</td><td class="mono">' + esc(u.store_id || "—") +
            '</td><td>' + esc((u.referenced_by || []).join("、") || "—") + '</td><td>' + esc(u.product_count == null ? "—" : u.product_count) +
            '</td><td>' + tag("未授权：不默认归属", "error") + '</td></tr>';
        });
        html += '</tbody></table>';
      }
      html += '</div>';
      html += gap("客户与店铺绑定管理（写接口未实现）", "planned: business_entity_bindings API",
        "当前仅能通过 /api/models/identity/audit 只读查看已映射/未映射店铺；客户名称维护、绑定创建/解绑写入 API 尚未实现。");
      view.innerHTML = '<div data-page12-section="customers">' + html + '</div>';
    }).catch(function (e) { view.innerHTML = wrap("customers", "客户与店铺", "读取授权审计失败", '<div class="empty">' + esc(e.message) + '</div>'); });
  }
  function renderCapabilities(view) {
    view.innerHTML = '<div class="empty"><div class="big">加载中…</div></div>';
    api("/api/intel/sources").then(function (d) {
      var rows = d.items || [];
      var table = '<div class="card" style="padding:6px 14px"><table><thead><tr><th>数据源</th><th>工具</th><th>返回字段</th><th>更新频率</th><th>分页 / 限流</th><th>状态</th><th>说明</th></tr></thead><tbody>';
      table += rows.length ? rows.map(function (x) {
        var st = x.status === "connected" ? ["已接入", "connected"] : x.status === "partial" ? ["部分接入", "pending_verify"] : ["待接入", "unconfigured"];
        return '<tr><td>' + esc(x.name) + '</td><td class="mono">' + esc(x.tool_name || "—") + '</td><td class="muted">' + esc(x.return_fields || "—") +
          '</td><td>' + esc(x.update_frequency || "—") + '</td><td>' + (x.pagination ? "分页" : "不支持") + ' · ' + esc(x.rate_limit || "—") +
          '</td><td>' + tag(st[0], st[1]) + '</td><td class="muted">' + esc(x.notes || "") + '</td></tr>';
      }).join("") : '<tr><td colspan="7" class="muted">暂无数据源能力映射</td></tr>';
      table += '</tbody></table></div>';
      view.innerHTML = wrap("capabilities", "数据能力与映射", "读取真实数据源能力表（/api/intel/sources）；缺失字段如实标注。", table);
    }).catch(function (e) { view.innerHTML = wrap("capabilities", "数据能力与映射", "读取数据源能力失败", '<div class="empty">' + esc(e.message) + '</div>'); });
  }
  function renderPermissions(view) {
    view.innerHTML = '<div class="empty"><div class="big">加载中…</div></div>';
    api("/api/integrations").then(function (d) {
      var rows = d.integrations || [];
      var table = '<div class="card" style="padding:6px 14px"><table><thead><tr><th>对接模块</th><th>适配器</th><th>启用</th><th>连接状态</th><th>当前凭证</th><th>最近检测</th></tr></thead><tbody>';
      table += rows.length ? rows.map(function (i) {
        return '<tr><td><b>' + esc(i.name) + '</b><div class="note mono">' + esc(i.key) + '</div></td><td>' + esc(i.adapter_label || i.adapter || "—") +
          '</td><td>' + (i.enabled ? "启用" : "停用") + '</td><td>' + tag(i.status_label || i.status || "—", i.status === "connected" ? "connected" : "pending_verify") +
          '</td><td class="mono">' + esc(i.active_credential ? i.active_credential.mask : "未配置") + '</td><td>' + dt(i.last_checked_at) + '</td></tr>';
      }).join("") : '<tr><td colspan="6" class="muted">暂无对接模块</td></tr>';
      table += '</tbody></table></div>';
      view.innerHTML = wrap("permissions", "接口权限", "读取对接模块的启用状态、连接状态与凭证掩码（不展示明文密钥）。", table +
        gap("接口级权限矩阵（未实现）", "planned: api_permissions / field_scope 配置", "读写范围、字段级授权与 MCP 工具权限策略 API 尚未实现；当前只显示模块启用与连接状态。"));
    }).catch(function (e) { view.innerHTML = wrap("permissions", "接口权限", "读取对接模块失败", '<div class="empty">' + esc(e.message) + '</div>'); });
  }
  function renderTests(view) {
    view.innerHTML = '<div class="empty"><div class="big">加载中…</div></div>';
    api("/api/logs?category=check&limit=50").then(function (d) {
      var rows = d.logs || [];
      var table = '<div class="card" style="padding:6px 14px"><table><thead><tr><th>时间</th><th>动作</th><th>对象</th><th>详情</th></tr></thead><tbody>';
      table += rows.length ? rows.map(function (l) {
        var detail = l.detail;
        if (typeof detail === "string") { try { detail = JSON.parse(detail); } catch (e) {} }
        var text = detail && typeof detail === "object" ? JSON.stringify(detail) : (detail || "—");
        return '<tr><td>' + dt(l.created_at) + '</td><td class="mono">' + esc(l.action || "—") + '</td><td>' + esc(l.target || "—") + '</td><td class="muted">' + esc(String(text).slice(0, 220)) + '</td></tr>';
      }).join("") : '<tr><td colspan="4" class="muted">暂无连接检测记录</td></tr>';
      table += '</tbody></table></div>';
      view.innerHTML = wrap("tests", "测试与运行记录", "读取系统检测类审计日志（/api/logs?category=check）作为连接测试记录。", table +
        gap("独立对接运行流水（未实现）", "planned: integration_run_history", "独立的对接运行流水表与查询 API 尚未实现；当前仅展示检测审计日志，不伪造运行记录。"));
    }).catch(function (e) { view.innerHTML = wrap("tests", "测试与运行记录", "读取检测日志失败", '<div class="empty">' + esc(e.message) + '</div>'); });
  }
  window.AI1IntegrationsSections = {
    render: function (section, view) {
      if (section === "customers") { renderCustomers(view); return true; }
      if (section === "capabilities") { renderCapabilities(view); return true; }
      if (section === "permissions") { renderPermissions(view); return true; }
      if (section === "tests") { renderTests(view); return true; }
      return false;
    }
  };
})();
