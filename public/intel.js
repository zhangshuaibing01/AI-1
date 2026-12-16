/* P06-001 运营智能中心：任务中心 / 巡检中心 / AI 助手 / 知识库 */
(function () {
  "use strict";
  var csrf = null, state = { tab: "tasks", tasks: [], inspections: [], findings: [], plans: [], docs: [], modalSave: null, currentPlan: null };
  var TASK_TYPES = [["business_analysis","经营分析"],["inventory_risk","库存风险分析"],["competitor_analysis","竞品分析"],["inspection","执行巡检"],["sync_store","同步店铺产品"],["sync_product","更新产品预测"]];
  var STATUS = { pending:["待执行","mute"], running:["执行中","warn"], completed:["已完成","ok"], failed:["执行失败","bad"], cancelled:["已取消","mute"], paused:["已暂停","mute"], insufficient:["数据不足","warn"] };
  var RESULTS = { normal:["正常","ok"], warning:["预警","warn"], critical:["严重异常","bad"], insufficient:["数据不足","mute"], pending:["待接入","mute"] };
  var CATS = { price:"价格策略", activity:"活动策略", advertising:"广告运营", inventory:"库存供应链", sop:"产品运营 SOP", experience:"历史经验", platform:"站点平台规则" };
  var KSTATUS = { draft:"草稿", pending:"待审核", published:"已发布", disabled:"已停用" };

  function esc(v){return String(v==null?"":v).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
  function api(path,opt){
    var o=opt||{},m=(o.method||"GET").toUpperCase(),h={"content-type":"application/json"};
    if(m!=="GET"&&csrf)h["x-csrf-token"]=csrf;
    return fetch(path,{method:m,headers:h,credentials:"same-origin",body:o.body?JSON.stringify(o.body):undefined}).then(function(r){
      if(r.status===401){location.href="/login";throw new Error("未登录");}
      return r.json().then(function(d){if(!r.ok||d.success===false)throw new Error(d.message||"请求失败");return d;});
    });
  }
  function banner(t,k){var e=document.getElementById("banner");e.className="banner "+(k||"info");e.textContent=t;if(k!=="error")setTimeout(function(){e.className="banner";},3500);}
  function tag(txt,cls){return '<span class="tag '+(cls||"")+'">'+esc(txt)+"</span>";}
  function dt(v){return v?String(v).replace("T"," ").slice(0,16):"—";}
  function closeModal(){document.getElementById("modal").classList.remove("show");}
  function openModal(title,html,save){
    document.getElementById("modal-title").textContent=title;document.getElementById("modal-body").innerHTML=html;
    document.getElementById("modal").classList.add("show");state.modalSave=save;
  }
  function fval(id){var e=document.getElementById(id);return e?e.value.trim():"";}
  function setv(id,v){var e=document.getElementById(id);if(e)e.value=v==null?"":v;}
  function opts(list,sel){return list.map(function(x){return '<option value="'+esc(x[0])+'"'+(x[0]===sel?" selected":"")+">"+esc(x[1])+"</option>";}).join("");}

  var SECTION_MAP = {
    "": "09-queue", "tasks": "09-queue", "tasks/config": "09-task-config", "workflows": "09-task-config",
    "inspections": "09-inspections", "strategy": "09-strategy", "exceptions": "09-exceptions", "runs": "09-runs",
    "knowledge": "10-knowledge", "knowledge/rules": "10-rules", "knowledge/organize": "10-organize",
    "knowledge/review": "10-review", "knowledge/calls": "10-calls",
    "assistant": "11-chat", "assistant/capability": "11-capability", "assistant/strategy": "11-strategy",
    "assistant/budget": "11-budget", "assistant/logs": "11-logs"
  };
  function resolveSection() {
    var raw = (location.hash || "").replace(/^#/, "").split("?")[0] || "";
    if (SECTION_MAP[raw]) return SECTION_MAP[raw];
    if (raw.indexOf("knowledge") === 0) return "10-knowledge";
    if (raw.indexOf("assistant") === 0) return "11-chat";
    return "09-queue";
  }
  function showSection(key) {
    state.section = key;
    Array.prototype.forEach.call(document.querySelectorAll("[data-intel-section]"), function (p) {
      p.classList.toggle("active", p.dataset.intelSection === key);
    });
    window.dispatchEvent(new Event("workspacechange"));
    if (key === "09-queue") loadQueue();
    if (key === "09-task-config") { loadTasks(); loadWorkflowsSummary(); }
    if (key === "09-inspections") loadInspections();
    if (key === "09-strategy") renderAiStrategyGap();
    if (key === "09-exceptions") loadFindings();
    if (key === "09-runs") loadRuns();
    if (key === "10-knowledge") loadDocs();
    if (key === "10-rules") { loadRules(); loadConflicts(); }
    if (key === "10-organize") loadOrganize();
    if (key === "10-review") loadReview();
    if (key === "10-calls") renderKnowledgeCallsGap();
    if (key === "11-chat") { loadPlans(); loadSessions(); }
    if (key === "11-capability") loadCapability();
    if (key === "11-strategy") loadAssistantStrategy();
    if (key === "11-budget") loadBudget();
    if (key === "11-logs") loadCallLogs();
  }

  /* ---------------- 任务中心 ---------------- */
  function loadTasks(){
    api("/api/intel/tasks").then(function(d){
      state.tasks=d.tasks||[];
      var t=state.tasks, stat={total:t.length,running:0,scheduled:0,paused:0};
      t.forEach(function(x){if(x.status==="running")stat.running++;if(x.trigger_mode&&x.trigger_mode!=="manual")stat.scheduled++;if(x.status==="paused"||!x.enabled)stat.paused++;});
      document.getElementById("task-stats").innerHTML=[["任务总数",stat.total],["定时 / 混合",stat.scheduled],["执行中",stat.running],["暂停 / 停用",stat.paused],["今日巡检发现",state.findings.length]].map(function(x){return '<div class="stat"><b>'+x[1]+"</b><span>"+x[0]+"</span></div>";}).join("");
      var tb=document.querySelector("#task-table tbody");
      tb.innerHTML=t.length?t.map(function(x){
        var st=STATUS[x.status]||[x.status,"mute"];
        return "<tr><td><b>"+esc(x.name)+"</b><div class=\"muted\">"+esc(x.description||"")+"</div></td><td>"+esc((TASK_TYPES.filter(function(y){return y[0]===x.task_type;})[0]||[x.task_type,x.task_type])[1])+"</td><td>"+esc(({schedule:"定时",manual:"手动",hybrid:"混合"})[x.trigger_mode]||x.trigger_mode||"手动")+"<div class=\"muted\">"+esc(x.frequency||"")+" "+esc(x.schedule_time||"")+"</div></td><td>"+tag(st[0],st[1])+"</td><td>"+dt(x.last_run_at)+"<div class=\"muted\">"+dt(x.next_run_at)+"</div></td><td class=\"muted\">"+esc((x.last_result||x.last_error||"—")).slice(0,120)+"</td><td><button class=\"btn btn-ghost btn-sm\" data-run=\""+esc(x.id)+"\">执行</button> <button class=\"btn btn-ghost btn-sm\" data-edit=\""+esc(x.id)+"\">编辑</button> <button class=\"btn btn-ghost btn-sm\" data-toggle=\""+esc(x.id)+"\">"+(x.enabled?"暂停":"启用")+"</button></td></tr>";
      }).join(""):'<tr><td colspan="7" class="muted">暂无任务</td></tr>';
      tb.querySelectorAll("[data-run]").forEach(function(b){b.onclick=function(){runTask(b.dataset.run);};});
      tb.querySelectorAll("[data-edit]").forEach(function(b){b.onclick=function(){taskModal(state.tasks.filter(function(x){return x.id===b.dataset.edit;})[0]);};});
      tb.querySelectorAll("[data-toggle]").forEach(function(b){b.onclick=function(){var x=state.tasks.filter(function(y){return y.id===b.dataset.toggle;})[0];api("/api/intel/tasks/"+x.id,{method:"PATCH",body:{enabled:!x.enabled,status:x.enabled?"paused":"pending"}}).then(function(){banner("任务状态已更新");loadTasks();}).catch(function(e){banner(e.message,"error");});};});
    }).catch(function(e){banner(e.message,"error");});
  }
  function runTask(id){api("/api/intel/tasks/"+id+"/run",{method:"POST",body:{}}).then(function(d){banner("任务执行完成："+(d.run&&d.run.status||"ok"));loadTasks();loadRuns();}).catch(function(e){banner(e.message,"error");});}
  function loadRuns(){
    api("/api/intel/task-runs?limit=40").then(function(d){
      var tb=document.querySelector("#run-table tbody"),rows=d.runs||[];
      tb.innerHTML=rows.length?rows.map(function(r){var st=STATUS[r.status]||[r.status,"mute"];return "<tr><td>"+dt(r.started_at)+"</td><td>"+esc(r.task_name||r.task_id)+"</td><td>"+esc(r.trigger_source||"manual")+"</td><td>"+tag(st[0],st[1])+"</td><td>"+esc(r.data_completeness||"—")+"</td><td>"+esc((r.ai_conclusion||r.summary||r.error||"—")).slice(0,200)+"</td></tr>";}).join(""):'<tr><td colspan="6" class="muted">暂无执行记录</td></tr>';
    }).catch(function(){});
  }
  function taskModal(x){
    x=x||{};
    var html='<div class="form-grid">'+
      '<div class="full"><label class="f">任务名称 *</label><input id="t-name" value="'+esc(x.name||"")+'" /></div>'+
      '<div><label class="f">任务类型</label><select id="t-type">'+opts(TASK_TYPES,x.task_type||"business_analysis")+'</select></div>'+
      '<div><label class="f">触发模式</label><select id="t-trigger">'+opts([["manual","手动"],["schedule","定时"],["hybrid","混合"]],x.trigger_mode||"manual")+'</select></div>'+
      '<div><label class="f">频率</label><select id="t-freq">'+opts([["daily","每日"],["weekly","每周"],["monthly","每月"],["once","指定日期"]],x.frequency||"daily")+'</select></div>'+
      '<div><label class="f">执行时间 (HH:MM)</label><input id="t-time" value="'+esc(x.schedule_time||"09:00")+'" /></div>'+
      '<div><label class="f">指定日期（一次性）</label><input type="date" id="t-date" value="'+esc(x.run_date||"")+'" /></div>'+
      '<div><label class="f">业务时区</label><select id="t-tz">'+opts([["Asia/Shanghai","Asia/Shanghai"],["UTC","UTC"],["Europe/London","Europe/London"],["America/New_York","America/New_York"]],x.timezone||"Asia/Shanghai")+'</select></div>'+
      '<div><label class="f">数据来源</label><input id="t-source" value="'+esc(x.data_source||"AI-1")+'" /></div>'+
      '<div class="full"><label class="f">任务说明</label><textarea id="t-desc" rows="2">'+esc(x.description||"")+"</textarea></div>"+
      '<div class="full"><label class="f">巡检项 key（任务类型=执行巡检时）</label><input id="t-key" value="'+esc((x.config_json&&x.config_json.item_key)||"")+'" placeholder="例如 ins_inventory" /></div>'+
      '</div>';
    openModal(x.id?"编辑任务":"新建任务",html,function(){
      if(!fval("t-name"))throw new Error("请填写任务名称");
      var body={name:fval("t-name"),task_type:fval("t-type"),trigger_mode:fval("t-trigger"),frequency:fval("t-freq"),schedule_time:fval("t-time"),run_date:fval("t-date"),timezone:fval("t-tz"),data_source:fval("t-source"),description:fval("t-desc"),config_json:{item_key:fval("t-key")},enabled:x.enabled!==false};
      return api("/api/intel/tasks"+(x.id?"/"+x.id:""),{method:x.id?"PATCH":"POST",body:body}).then(function(){banner("任务已保存");closeModal();loadTasks();});
    });
  }

  /* ---------------- 巡检中心 ---------------- */
  function loadInspections(){
    api("/api/intel/inspections").then(function(d){
      state.inspections=d.items||[];
      var active=state.inspections.filter(function(x){return x.status==="active";}).length;
      document.getElementById("insp-summary").textContent="共 "+state.inspections.length+" 项，可基于现有数据运行 "+active+" 项，其余待接入数据源";
      var tb=document.querySelector("#insp-table tbody");
      tb.innerHTML=state.inspections.map(function(x){
        var rs=RESULTS[x.status==="active"?"normal":"pending"]||[x.status,"mute"];
        return "<tr><td><b>"+esc(x.name)+"</b><div class=\"muted\">"+esc(x.key)+"</div></td><td>"+esc(CATS[x.category]||x.category||"—")+"</td><td>"+esc(x.data_source||"—")+"</td><td>"+tag(rs[0],rs[1])+"</td><td>"+esc(x.risk_level||"—")+"</td><td>"+(x.enabled?"启用":"停用")+"</td><td><button class=\"btn btn-ghost btn-sm\" data-irun=\""+esc(x.key)+"\" "+(x.status!=="active"?"disabled":"")+">巡检</button> <button class=\"btn btn-ghost btn-sm\" data-iedit=\""+esc(x.id)+"\">规则</button></td></tr>";
      }).join("");
      tb.querySelectorAll("[data-irun]").forEach(function(b){b.onclick=function(){runInspection(b.dataset.irun);};});
      tb.querySelectorAll("[data-iedit]").forEach(function(b){b.onclick=function(){inspModal(state.inspections.filter(function(x){return x.id===b.dataset.iedit;})[0]);};});
    }).catch(function(e){banner(e.message,"error");});
  }
  function runInspection(key){
    api("/api/intel/inspections/run",{method:"POST",body:{item_key:key}}).then(function(d){banner("巡检完成："+((d.result&&d.result.findings&&d.result.findings.length)||0)+" 条结果");loadFindings();}).catch(function(e){banner(e.message,"error");});
  }
  function loadFindings(){
    api("/api/intel/findings?limit=60").then(function(d){
      state.findings=d.findings||[];
      var tb=document.querySelector("#finding-table tbody");
      if (tb) tb.innerHTML=state.findings.length?state.findings.map(function(f){var rs=RESULTS[f.result]||[f.result,"mute"];var ad=f.actual_data?JSON.stringify(f.actual_data):"—";return "<tr><td>"+dt(f.checked_at)+"</td><td>"+esc(f.item_name||f.item_id)+"</td><td>"+esc(f.product_name||f.product_id||f.store_id||"—")+"</td><td>"+tag(rs[0],rs[1])+"</td><td class=\"muted\">"+esc(ad).slice(0,160)+"</td><td>"+esc(f.reason||"")+(f.suggestion?"<div class=\"muted\">"+esc(f.suggestion)+"</div>":"")+"</td></tr>";}).join(""):'<tr><td colspan="6" class="muted">暂无巡检结果</td></tr>';
      var sbox=document.getElementById("exception-stats");
      if (sbox) {
        var counts={critical:0,warning:0,insufficient:0,normal:0,pending:0};
        state.findings.forEach(function(f){ if (counts[f.result] != null) counts[f.result]++; });
        sbox.innerHTML=[["严重异常",counts.critical],["预警",counts.warning],["数据不足",counts.insufficient],["正常",counts.normal],["待接入/待处理",counts.pending]].map(function(x){return '<div class="stat"><b>'+x[1]+'</b><span>'+x[0]+'</span></div>';}).join("");
      }
    }).catch(function(e){ if (document.getElementById("exception-stats")) banner(e.message,"error"); });
  }
  function inspModal(x){
    x=x||{};
    var html='<div class="form-grid">'+
      '<div class="full"><label class="f">巡检名称 *</label><input id="i-name" value="'+esc(x.name||"")+'" /></div>'+
      '<div><label class="f">分类</label><input id="i-cat" value="'+esc(x.category||"custom")+'" /></div>'+
      '<div><label class="f">数据源</label><input id="i-source" value="'+esc(x.data_source||"AI-1")+'" /></div>'+
      '<div><label class="f">正常范围</label><input id="i-normal" value="'+esc(x.normal_range||"")+'" /></div>'+
      '<div><label class="f">预警阈值</label><input id="i-warn" value="'+esc(x.warn_threshold||"")+'" /></div>'+
      '<div><label class="f">严重阈值</label><input id="i-critical" value="'+esc(x.critical_threshold||"")+'" /></div>'+
      '<div><label class="f">风险等级</label><select id="i-risk">'+opts([["low","低"],["medium","中"],["high","高"]],x.risk_level||"medium")+'</select></div>'+
      '<div class="full"><label class="f">检查条件 / 分析规则</label><textarea id="i-rule" rows="3">'+esc(x.analysis_rule||"")+"</textarea></div>"+
      '<div class="full"><label class="f">巡检说明</label><textarea id="i-desc" rows="2">'+esc(x.description||"")+"</textarea></div>"+
      '</div>';
    openModal(x.id?"编辑巡检规则":"自定义巡检",html,function(){
      if(!fval("i-name"))throw new Error("请填写巡检名称");
      var body={name:fval("i-name"),category:fval("i-cat"),data_source:fval("i-source"),normal_range:fval("i-normal"),warn_threshold:fval("i-warn"),critical_threshold:fval("i-critical"),risk_level:fval("i-risk"),analysis_rule:fval("i-rule"),description:fval("i-desc")};
      return api("/api/intel/inspections"+(x.id?"/"+x.id:""),{method:x.id?"PATCH":"POST",body:body}).then(function(){banner("巡检项已保存");closeModal();loadInspections();});
    });
  }

  /* ---------------- AI 助手（P06-002 对话式） ---------------- */
  state.chat = { sessionId: null, productId: "", productName: "", messages: [], busy: false };

  function chatContext(text) {
    var e = document.getElementById("a-context");
    if (e) e.textContent = text || (state.chat.productId ? "当前产品上下文：" + (state.chat.productName || state.chat.productId) : "未选择产品；可直接输入 ASIN / SKU / 人工品名");
  }
  function scrollChat() { var e = document.getElementById("a-messages"); if (e) e.scrollTop = e.scrollHeight; }
  function md(text) {
    return esc(text).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
  }
  function parseMaybe(v) {
    if (!v) return null;
    if (typeof v === "object") return v;
    try { return JSON.parse(String(v)); } catch (e) { return null; }
  }
  function toolChips(calls) {
    if (!calls || !calls.length) return "";
    return '<div class="msg-tools">' + calls.map(function (c) {
      var name = c.tool || c.name || "tool";
      var st = c.status || "ok";
      return '<span class="tool-chip ' + (st === "failed" ? "failed" : "ok") + '">' + esc(name) + (st === "failed" ? " · 失败" : "") + "</span>";
    }).join("") + "</div>";
  }
  function citationsHtml(cites) {
    if (!cites || !cites.length) return "";
    return '<div class="msg-cites">知识依据：' + cites.map(function (c) { return esc(c.title || c.document_title || c.id || "未命名文档") + (c.version ? " v" + esc(c.version) : ""); }).join("；") + "</div>";
  }
  function appendMessage(role, content, extra) {
    var box = document.getElementById("a-messages");
    if (!box) return null;
    var d = document.createElement("div");
    d.className = "msg " + role;
    d.innerHTML = '<div class="msg-body">' + md(content || "") + "</div>" + (extra || "");
    box.appendChild(d);
    scrollChat();
    return d;
  }
  function renderMessages() {
    var box = document.getElementById("a-messages");
    if (!box) return;
    if (!state.chat.messages.length) {
      box.innerHTML = '<div class="msg assistant"><div class="msg-body">直接输入运营需求，例如：<br>“帮我查询英国站 B09MVT8LXQ 目前的经营情况。”<br>“看看它的库存和小类排名。”<br>“根据知识库给它制定黑五运营计划。”<br>“每周一上午9点分析一次英国站所有主推款。”</div></div>';
      return;
    }
    box.innerHTML = state.chat.messages.map(function (m) {
      var cites = parseMaybe(m.citations_json) || [];
      var calls = parseMaybe(m.tool_calls_json) || [];
      return '<div class="msg ' + esc(m.role === "user" ? "user" : "assistant") + '"><div class="msg-body">' + md(m.content || "") + (m.role === "assistant" ? toolChips(calls) + citationsHtml(cites) : "") + "</div></div>";
    }).join("");
    scrollChat();
  }
  function renderCandidates(candidates) {
    if (!candidates || !candidates.length) return "";
    return '<div class="candidate-list">' + candidates.map(function (c) {
      return '<div class="candidate"><span><b>' + esc(c.display_name || c.sku || c.asin) + '</b> · ' + esc(c.store_name || c.store_id || "") + ' · ' + esc(c.asin || "") + '</span><button class="btn btn-ghost btn-sm" data-pick="' + esc(c.id) + '" data-name="' + esc(c.display_name || c.sku || c.asin || "") + '">选择</button></div>';
    }).join("") + "</div>";
  }
  function renderTaskPreview(p) {
    if (!p) return "";
    return '<div class="task-preview"><b>任务预览（尚未写入）</b>' +
      '名称：' + esc(p.name) + '<br>范围：' + esc(p.scope_type === "product" ? "单个产品" : "店铺产品") + ' · 店铺 ' + esc(p.store_id) + '<br>' +
      '频率：' + esc(p.frequency) + ' · 时间：' + esc(p.schedule_time) + ' · 时区：' + esc(p.timezone) + '<br>' +
      '数据方式：执行时现场调用领星 MCP，不保存原始报文<br>' +
      '<button class="btn btn-sm" id="a-confirm-task" style="margin-top:6px">确认创建任务</button></div>';
  }
  function renderLiveCard(snap) {
    if (!snap) return "";
    var calls = [];
    if (snap.listing) calls.push({ tool: "lingxing-mcp.erp_listing", status: "ok" });
    if (snap.performance) calls.push({ tool: "lingxing-mcp.query_product_performance", status: "ok" });
    if (snap.profit) calls.push({ tool: "lingxing-mcp.query_order_profit_list", status: "ok" });
    if (snap.ads) calls.push({ tool: "lingxing-mcp.ad_campaign_report", status: "ok" });
    if (snap.competitor) calls.push({ tool: "lingxing-mcp.query_erp_competitive_monitor", status: "ok" });
    if (snap.errors && snap.errors.length) calls.push({ tool: "lingxing-mcp.partial", status: "failed" });
    return toolChips(calls);
  }
  function selectProduct(id, name) {
    state.chat.productId = id; state.chat.productName = name || id;
    chatContext();
    appendMessage("assistant", "已选择产品上下文：" + (name || id) + "。后续“它 / 这个产品”都会指向该产品；不同店铺、站点会按产品档案隔离。");
  }
  function newChat() {
    state.chat = { sessionId: null, productId: "", productName: "", messages: [], busy: false };
    document.getElementById("a-plan").innerHTML = "";
    chatContext(); renderMessages(); loadSessions();
  }
  function loadSessions() {
    api("/api/intel/assistant/sessions").then(function (d) {
      var rows = d.sessions || [], box = document.getElementById("a-sessions");
      box.innerHTML = rows.length ? rows.map(function (x) {
        return '<button data-session="' + esc(x.id) + '" class="' + (state.chat.sessionId === x.id ? "active" : "") + '">' + esc(x.title || "未命名对话") + '<div class="muted" style="font-size:10px">' + dt(x.updated_at) + "</div></button>";
      }).join("") : '<div class="muted" style="padding:6px">暂无历史对话</div>';
      box.querySelectorAll("[data-session]").forEach(function (b) { b.onclick = function () { openSession(b.dataset.session); }; });
    }).catch(function () {});
  }
  function openSession(id) {
    api("/api/intel/assistant/sessions/" + id).then(function (d) {
      var sess = d.session || {};
      state.chat.sessionId = id;
      state.chat.productId = sess.product_id || "";
      state.chat.productName = "";
      state.chat.messages = d.messages || [];
      document.getElementById("a-title").textContent = sess.title || "AI 助手";
      chatContext(sess.product_id ? "当前产品：" + sess.product_id + "（可继续用“它”指代）" : "");
      renderMessages(); loadSessions();
    }).catch(function (e) { banner(e.message, "error"); });
  }
  function sendMessage() {
    var input = document.getElementById("a-input"), text = (input.value || "").trim();
    if (!text || state.chat.busy) return;
    state.chat.busy = true;
    appendMessage("user", text);
    state.chat.messages.push({ role: "user", content: text });
    input.value = "";
    var typing = appendMessage("assistant", "正在读取实时数据并分析…");
    var body = {
      session_id: state.chat.sessionId || undefined,
      product_id: state.chat.productId || undefined,
      message: text,
      goal: text,
      activity_type: fval("a-type") || undefined,
      discount_pct: Number(fval("a-discount") || 15),
      start_date: fval("a-start") || undefined,
      end_date: fval("a-end") || undefined
    };
    api("/api/intel/assistant/chat", { method: "POST", body: body }).then(function (d) {
      var r = d.result || {};
      state.chat.sessionId = r.session_id || state.chat.sessionId;
      if (typing) typing.remove();
      var extra = renderLiveCard(r.live_summary) + citationsHtml(r.citations) + renderCandidates(r.candidates) + renderTaskPreview(r.task_preview);
      appendMessage("assistant", r.reply || "已处理", extra);
      state.chat.messages.push({ role: "assistant", content: r.reply || "已处理", citations_json: JSON.stringify(r.citations || []), tool_calls_json: JSON.stringify((r.live_summary ? [{ tool: "lingxing-mcp.live", status: "ok" }] : [])) });
      if (r.product) { state.chat.productId = r.product.id; state.chat.productName = r.product.display_name || r.product.asin || r.product.id; }
      chatContext();
      if (r.plan) renderPlan(r.plan);
      if (r.task_preview) bindTaskConfirm();
      if (r.action === "task_created") { loadTasks(); }
      if (r.candidates) bindCandidatePicks();
      loadSessions();
      document.getElementById("a-title").textContent = (r.reply || "AI 助手").slice(0, 24);
    }).catch(function (e) {
      if (typing) typing.remove();
      appendMessage("assistant", "请求失败：" + e.message + "。如果为 MCP 超时或权限不足，不会用旧数据代替实时数据。");
    }).then(function () { state.chat.busy = false; });
  }
  function bindCandidatePicks() {
    document.querySelectorAll("#a-messages [data-pick]").forEach(function (b) {
      b.onclick = function () { selectProduct(b.dataset.pick, b.dataset.name); };
    });
  }
  function bindTaskConfirm() {
    var b = document.getElementById("a-confirm-task");
    if (!b) return;
    b.onclick = function () {
      if (!confirm("确认把该任务写入 AI-1 任务中心？不会同步全部店铺数据，也不会修改亚马逊业务。")) return;
      b.disabled = true;
      api("/api/intel/assistant/task/confirm", { method: "POST", body: { session_id: state.chat.sessionId } }).then(function (d) {
        var t = (d.result || {}).task || {};
        banner("任务已创建：" + (t.name || t.id || ""));
        appendMessage("assistant", "任务已创建：" + (t.name || t.id) + "。可在任务中心查看、修改、暂停、恢复和追踪执行记录。");
        loadTasks();
      }).catch(function (e) { b.disabled = false; banner(e.message, "error"); });
    };
  }
  function renderPlan(p) {
    if (!p) { document.getElementById("a-plan").innerHTML = ""; return; }
    state.currentPlan = p;
    var items = p.items || [], phases = {};
    items.forEach(function (i) { (phases[i.phase] = phases[i.phase] || []).push(i); });
    var blocked = p.status === "blocked";
    var html = '<div class="plan-box"><div class="bar"><b>计划草案 v' + esc(p.version_no) + "</b>" + tag(blocked ? "规则冲突" : p.status === "confirmed" ? "已确认" : "待确认", blocked ? "bad" : p.status === "confirmed" ? "ok" : "warn") + '<span class="grow"></span><button class="btn btn-sm" id="p-confirm" ' + (blocked ? "disabled" : "") + '>确认写入日历</button> <button class="btn btn-ghost btn-sm" id="p-recalc">参考价变化重算</button></div><pre>' + esc(p.summary || "") + "</pre>";
    Object.keys(phases).forEach(function (ph) { html += '<div class="phase">' + esc(ph) + "</div>" + phases[ph].map(function (i) { return '<div class="item"><b>' + esc(i.title) + "</b> · " + esc(i.start_date) + " → " + esc(i.end_date) + "<div>" + esc(i.details || "") + "</div></div>"; }).join(""); });
    html += "</div>";
    document.getElementById("a-plan").innerHTML = html;
    var c = document.getElementById("p-confirm"); if (c && !blocked) c.onclick = function () { confirmPlan(p.id); };
    var r = document.getElementById("p-recalc"); if (r) r.onclick = function () { recalcPlan(p.id); };
  }
  function confirmPlan(id) {
    if (!confirm("确认将该计划写入 AI-1 运营日历与价格计划？不会修改亚马逊实际价格。")) return;
    api("/api/intel/plans/" + id + "/confirm", { method: "POST", body: {} }).then(function (d) {
      var r = d.result || {};
      banner("写入完成：成功 " + (r.success || 0) + " 项，失败 " + (r.failed || 0) + " 项" + (r.failed ? "（请查看明细）" : ""), r.failed ? "error" : "info");
      appendMessage("assistant", "计划写入结果：成功 " + (r.success || 0) + " 项，失败 " + (r.failed || 0) + " 项。失败项不会被宣称成功。");
      loadPlans();
    }).catch(function (e) { banner(e.message, "error"); });
  }
  function recalcPlan(id) {
    var v = prompt("输入新的参考价（将生成新版本，不覆盖历史）："); if (!v) return;
    api("/api/intel/plans/" + id + "/recalc", { method: "POST", body: { new_reference_price: Number(v), reason: "参考价变化" } }).then(function (d) { banner("已生成重算版本 v" + d.result.version_no); loadPlans(); }).catch(function (e) { banner(e.message, "error"); });
  }
  function loadPlans() {
    api("/api/intel/plans").then(function (d) {
      state.plans = d.plans || [];
      var tb = document.querySelector("#plan-table tbody");
      tb.innerHTML = state.plans.length ? state.plans.map(function (p) { return "<tr><td>" + esc(p.title) + "</td><td>" + esc(p.activity_type || "") + "</td><td>v" + esc(p.version_no) + "</td><td>" + esc(p.reference_price) + " " + esc(p.currency || "") + "</td><td>" + esc(p.status) + "</td><td>" + dt(p.created_at) + "</td><td><button class=\"btn btn-ghost btn-sm\" data-view=\"" + esc(p.id) + "\">查看</button></td></tr>"; }).join("") : '<tr><td colspan="7" class="muted">暂无计划</td></tr>';
      tb.querySelectorAll("[data-view]").forEach(function (b) { b.onclick = function () { api("/api/intel/plans/" + b.dataset.view).then(function (x) { renderPlan(x.plan); window.scrollTo({ top: 0, behavior: "smooth" }); }); }; });
    }).catch(function () {});
  }

  /* ---------------- 知识库 ---------------- */
  function loadSources(){
    api("/api/intel/sources").then(function(d){
      var tb=document.querySelector("#source-table tbody"),rows=d.items||[];
      tb.innerHTML=rows.length?rows.map(function(x){return "<tr><td>"+esc(x.name)+"</td><td>"+esc(x.tool_name||"—")+"</td><td class=\"muted\">"+esc(x.return_fields||"—")+"</td><td>"+esc(x.update_frequency||"—")+"</td><td>"+(x.pagination?"分页":"不支持")+" · "+esc(x.rate_limit||"—")+"</td><td>"+tag(x.status==="connected"?"已接入":x.status==="partial"?"部分接入":"待接入",x.status==="connected"?"ok":x.status==="partial"?"warn":"mute")+"</td><td class=\"muted\">"+esc(x.notes||"")+"</td></tr>";}).join(""):'<tr><td colspan="7" class="muted">暂无数据源映射</td></tr>';
    }).catch(function(){});
  }
  function loadConflicts(){
    api("/api/intel/knowledge/conflicts").then(function(d){
      var el=document.getElementById("k-conflict"),rows=d.conflicts||[];
      if(!rows.length){el.style.display="none";return;}
      el.className="banner error";el.style.display="block";el.textContent="知识规则冲突："+rows.map(function(x){return x.scope;}).join("；")+"，请人工确认后使用。";
    }).catch(function(){});
  }
  function loadDocs(){
    var cat=fval("k-cat"),q=fval("k-q"),url="/api/intel/knowledge?"+[cat?"category="+encodeURIComponent(cat):"",q?"q="+encodeURIComponent(q):""].filter(Boolean).join("&");
    api(url).then(function(d){
      state.docs=d.documents||[];
      var tb=document.querySelector("#k-table tbody");
      tb.innerHTML=state.docs.length?state.docs.map(function(x){return "<tr><td><b>"+esc(x.title)+"</b><div class=\"muted\">"+esc((x.summary||"").slice(0,80))+"</div></td><td>"+esc(CATS[x.category]||x.category)+"</td><td>"+esc(x.scope_site||"全站点")+"</td><td>"+tag(KSTATUS[x.status]||x.status,x.status==="published"?"ok":"mute")+"</td><td>v"+esc(x.version)+"</td><td>"+esc(x.effective_from||"—")+" ~ "+esc(x.effective_to||"长期")+"</td><td>"+dt(x.updated_at)+"</td><td><button class=\"btn btn-ghost btn-sm\" data-kedit=\""+esc(x.id)+"\">编辑</button> "+(x.status!=="published"?"<button class=\"btn btn-ghost btn-sm\" data-kpub=\""+esc(x.id)+"\">发布</button>":"")+"</td></tr>";}).join(""):'<tr><td colspan="8" class="muted">暂无知识文档</td></tr>';
      tb.querySelectorAll("[data-kedit]").forEach(function(b){b.onclick=function(){api("/api/intel/knowledge/"+b.dataset.kedit).then(function(d){docModal(d.document);});};});
      tb.querySelectorAll("[data-kpub]").forEach(function(b){b.onclick=function(){api("/api/intel/knowledge/"+b.dataset.kpub+"/publish",{method:"POST",body:{}}).then(function(){banner("已发布，AI 检索将使用该版本");loadDocs();}).catch(function(e){banner(e.message,"error");});};});
    }).catch(function(e){banner(e.message,"error");});
  }
  function docModal(x){
    x=x||{};
    var html='<div class="form-grid">'+
      '<div class="full"><label class="f">标题 *</label><input id="d-title" value="'+esc(x.title||"")+'" /></div>'+
      '<div><label class="f">分类</label><select id="d-cat">'+opts(Object.keys(CATS).map(function(k){return [k,CATS[k]];}),x.category||"sop")+'</select></div>'+
      '<div><label class="f">适用站点（留空=通用）</label><input id="d-site" value="'+esc(x.scope_site||"")+'" placeholder="UK / US" /></div>'+
      '<div><label class="f">生效日期</label><input type="date" id="d-from" value="'+esc(x.effective_from||"")+'" /></div>'+
      '<div><label class="f">失效日期</label><input type="date" id="d-to" value="'+esc(x.effective_to||"")+'" /></div>'+
      '<div class="full"><label class="f">标签（逗号分隔）</label><input id="d-tags" value="'+esc(x.tags||"")+'" /></div>'+
      '<div class="full"><label class="f">正文 *（支持纯文本 / Markdown 粘贴；当前不解析 docx / pdf）</label><textarea id="d-body" rows="9">'+esc(x.body||"")+"</textarea></div>"+
      '</div>';
    openModal(x.id?"编辑知识":"新建知识",html,function(){
      if(!fval("d-title")||!fval("d-body"))throw new Error("标题和正文必填");
      var body={title:fval("d-title"),category:fval("d-cat"),scope_site:fval("d-site"),effective_from:fval("d-from"),effective_to:fval("d-to"),tags:fval("d-tags"),body:fval("d-body")};
      return api("/api/intel/knowledge"+(x.id?"/"+x.id:""),{method:x.id?"PATCH":"POST",body:body}).then(function(d){banner("知识已保存"+(x.id?"":"，当前为草稿；发布后 AI 才可引用"));closeModal();loadDocs();});
    });
  }
  function loadRules(){
    api("/api/intel/knowledge/rules").then(function(d){
      var rows=d.rules||[],tb=document.querySelector("#rule-table tbody");
      tb.innerHTML=rows.length?rows.map(function(r){return "<tr><td>"+esc(r.name)+"</td><td>"+esc(r.rule_type)+"</td><td>"+esc(r.site||"—")+"</td><td>"+esc(r.activity_type||"—")+"</td><td>"+esc(r.priority)+"</td><td>"+esc(r.effective_from||"—")+" ~ "+esc(r.effective_to||"长期")+"</td></tr>";}).join(""):'<tr><td colspan="6" class="muted">暂无结构化规则</td></tr>';
    }).catch(function(){});
  }
  function ruleModal(){
    var html='<div class="form-grid">'+
      '<div class="full"><label class="f">规则名称 *</label><input id="r-name" /></div>'+
      '<div><label class="f">规则类型</label><select id="r-type">'+opts([["price","价格规则"],["activity","活动规则"],["advertising","广告规则"],["inventory","库存规则"]],"price")+'</select></div>'+
      '<div><label class="f">站点</label><input id="r-site" placeholder="UK" /></div>'+
      '<div><label class="f">活动类型</label><input id="r-act" placeholder="黑五 / Prime Day" /></div>'+
      '<div><label class="f">优先级</label><input id="r-pri" type="number" value="100" /></div>'+
      '<div class="full"><label class="f">条件 JSON</label><textarea id="r-cond" rows="4" placeholder=\'{"min_margin":0.15}\'></textarea></div>'+
      '<div class="full"><label class="f">动作 JSON</label><textarea id="r-actj" rows="4" placeholder=\'{"max_discount":0.3}\'></textarea></div>'+
      '</div>';
    openModal("新增结构化规则",html,function(){
      var cond,act;try{cond=JSON.parse(fval("r-cond")||"{}");act=JSON.parse(fval("r-actj")||"{}");}catch(e){throw new Error("JSON 格式错误");}
      return api("/api/intel/knowledge/rules",{method:"POST",body:{name:fval("r-name"),rule_type:fval("r-type"),site:fval("r-site"),activity_type:fval("r-act"),priority:Number(fval("r-pri")||100),condition_json:cond,action_json:act}}).then(function(){banner("规则已保存");closeModal();loadRules();});
    });
  }

  /* ---------------- 09–11 分区专用工作区 ---------------- */
  function loadQueue(){
    Promise.all([api("/api/intel/tasks"), api("/api/intel/task-runs?limit=40")]).then(function(res){
      var tasks=res[0].tasks||[], runs=res[1].runs||[];
      var queued=tasks.filter(function(x){return x.status==="pending"||x.status==="running"||x.status==="paused"||x.enabled;});
      var running=queued.filter(function(x){return x.status==="running";}).length;
      var pending=queued.filter(function(x){return x.status==="pending";}).length;
      var paused=queued.filter(function(x){return x.status==="paused"||!x.enabled;}).length;
      var failedRuns=runs.filter(function(r){return r.status==="failed";}).length;
      document.getElementById("queue-stats").innerHTML=[["队列任务",queued.length],["待执行",pending],["执行中",running],["暂停/停用",paused],["近期失败",failedRuns]].map(function(x){return '<div class="stat"><b>'+x[1]+'</b><span>'+x[0]+'</span></div>';}).join("");
      var tb=document.querySelector("#queue-table tbody");
      tb.innerHTML=queued.length?queued.map(function(x){
        var st=STATUS[x.status]||[x.status,"mute"];
        return "<tr><td><b>"+esc(x.name)+"</b><div class=\"muted\">"+esc(x.id||"")+"</div></td><td>"+esc((TASK_TYPES.filter(function(y){return y[0]===x.task_type;})[0]||[x.task_type,x.task_type])[1])+"</td><td>"+esc(({schedule:"定时",manual:"手动",hybrid:"混合"})[x.trigger_mode]||x.trigger_mode||"手动")+"</td><td>"+tag(st[0],st[1])+"</td><td>"+dt(x.next_run_at)+"</td><td><button class=\"btn btn-ghost btn-sm\" data-qrun=\""+esc(x.id)+"\">执行</button></td></tr>";
      }).join(""):'<tr><td colspan="6" class="muted">当前队列为空</td></tr>';
      tb.querySelectorAll("[data-qrun]").forEach(function(b){b.onclick=function(){runTask(b.dataset.qrun);};});
    }).catch(function(e){banner(e.message,"error");});
  }
  function loadWorkflowsSummary(){
    var box=document.getElementById("workflows-summary");
    if (!box) return;
    api("/api/workflows").then(function(d){
      box.innerHTML="定义 "+(d.total_definitions||0)+" 个 · 累计运行 "+(d.total_runs||0)+" 次 · 引擎 "+(d.engine_ready?"已就绪":"未启用")+"<br>"+esc(d.message||"");
    }).catch(function(e){ box.textContent="加载失败："+e.message; });
  }
  function renderAiStrategyGap(){
    var box=document.getElementById("ai-strategy-gap");
    if (!box) return;
    box.innerHTML='<h3>AI处理策略（未实现真实缺口）</h3>'+
      '<p class="muted">状态：not_connected / defined。当前没有独立的 AI 处理策略配置表与 API，无法在此保存阈值、自动处置动作或审批策略；不伪造配置项、不跳转到其他页面冒充完成。</p>'+
      '<div class="gap-code">planned: ai_processing_strategies · API not implemented</div>'+
      '<p class="muted" style="margin-top:8px">当前系统真实执行依据来自「任务配置」（任务类型/调度）与「巡检配置」（阈值/规则）；它们各自在对应分区维护。</p>';
  }
  function renderKnowledgeCallsGap(){
    var box=document.getElementById("knowledge-calls-gap");
    if (!box) return;
    box.innerHTML='<h3>知识调用记录（未实现真实缺口）</h3>'+
      '<p class="muted">状态：not_connected / defined。知识检索/引用调用尚未建立独立流水表与查询 API，无法展示调用记录；不伪造记录，也不以其他页面内容代替。</p>'+
      '<div class="gap-code">planned: knowledge_call_logs · API not implemented</div>';
  }
  function loadOrganize(){
    var tb=document.querySelector("#organize-table tbody");
    if (!tb) return;
    Promise.all([api("/api/intel/knowledge?status=draft"),api("/api/intel/knowledge?status=pending")]).then(function(res){
      var rows=(res[0].documents||[]).concat(res[1].documents||[]);
      tb.innerHTML=rows.length?rows.map(function(x){return "<tr><td><b>"+esc(x.title)+"</b></td><td>"+esc(CATS[x.category]||x.category)+"</td><td>"+tag(KSTATUS[x.status]||x.status,"mute")+"</td><td>v"+esc(x.version)+"</td><td>"+dt(x.updated_at)+"</td></tr>";}).join(""):'<tr><td colspan="5" class="muted">暂无草稿或待审核文档；AI 自动整理接口尚未实现</td></tr>';
    }).catch(function(e){ tb.innerHTML='<tr><td colspan="5" class="muted">加载失败：'+esc(e.message)+"</td></tr>"; });
  }
  function loadReview(){
    var tb=document.querySelector("#review-table tbody");
    if (!tb) return;
    api("/api/intel/knowledge").then(function(d){
      var rows=d.documents||[];
      tb.innerHTML=rows.length?rows.map(function(x){return "<tr><td><b>"+esc(x.title)+"</b></td><td>"+tag(KSTATUS[x.status]||x.status,x.status==="published"?"ok":"mute")+"</td><td>v"+esc(x.version)+"</td><td>"+dt(x.published_at)+"</td><td>"+dt(x.updated_at)+"</td><td><button class=\"btn btn-ghost btn-sm\" data-review-ver=\""+esc(x.id)+"\">查看版本</button>"+(x.status!=="published"?" <button class=\"btn btn-ghost btn-sm\" data-review-pub=\""+esc(x.id)+"\">发布</button>":"")+"</td></tr>";}).join(""):'<tr><td colspan="6" class="muted">暂无知识文档</td></tr>';
      tb.querySelectorAll("[data-review-ver]").forEach(function(b){b.onclick=function(){api("/api/intel/knowledge/"+b.dataset.reviewVer).then(function(d){var doc=d.document||{};var vs=doc.versions||[];openModal("版本历史 · "+(doc.title||""),'<div class="table-wrap"><table class="table"><thead><tr><th>版本</th><th>状态</th><th>变更说明</th><th>时间</th></tr></thead><tbody>'+vs.map(function(v){return "<tr><td>v"+esc(v.version)+"</td><td>"+esc(v.status)+"</td><td>"+esc(v.change_note||"—")+"</td><td>"+dt(v.created_at)+"</td></tr>";}).join("")+"</tbody></table></div>",null);});};});
      tb.querySelectorAll("[data-review-pub]").forEach(function(b){b.onclick=function(){api("/api/intel/knowledge/"+b.dataset.reviewPub+"/publish",{method:"POST",body:{}}).then(function(){banner("已发布，AI 检索将使用该版本");loadReview();}).catch(function(e){banner(e.message,"error");});};});
    }).catch(function(e){ tb.innerHTML='<tr><td colspan="6" class="muted">加载失败：'+esc(e.message)+"</td></tr>"; });
  }
  function configStatusLabel(c){
    if (c.status==="connected" && c.enabled) return tag("可用 / 已启用","ok");
    if (c.status==="connected") return tag("已验证未启用","warn");
    if (c.status==="pending_verify") return tag("待验证","warn");
    return tag(c.status||"未配置","bad");
  }
  function loadCapability(){
    var box=document.getElementById("capability-root");
    if (!box) return;
    Promise.all([api("/api/models/status"),api("/api/models/configs")]).then(function(res){
      var st=res[0]||{}, cfgs=res[1].configs||[];
      var builtin=st.builtin_model||{}; var rule=st.rule_assistant||{};
      var html='<div class="stats">'+
        '<div class="stat"><b>'+esc(({ok:"可用",model_unconfigured:"未配置",model_connection_failed:"连接失败",model_service_unavailable:"服务不可用"})[builtin.state]||builtin.state||"未知")+'</b><span>内置模型助手状态</span></div>'+
        '<div class="stat"><b>'+esc(({ok:"可用"})[rule.state]||rule.state||"未知")+'</b><span>规则助手状态</span></div>'+
        '<div class="stat"><b>'+cfgs.length+'</b><span>模型连接对象</span></div>'+
        '<div class="stat"><b>'+cfgs.filter(function(c){return c.status==="connected"&&c.enabled;}).length+'</b><span>可用模型连接</span></div></div>';
      html+='<div class="table-wrap"><table class="table"><thead><tr><th>连接对象</th><th>供应商 / 协议</th><th>模型 ID</th><th>能力状态</th><th>默认</th><th>操作</th></tr></thead><tbody>'+
        (cfgs.length?cfgs.map(function(c){return "<tr><td><b>"+esc(c.name)+"</b></td><td>"+esc(c.provider_label||c.provider)+" / "+esc(c.protocol)+"</td><td>"+esc(c.model)+"</td><td>"+configStatusLabel(c)+"</td><td>"+(c.is_default?"是":"否")+"</td><td><a class=\"btn btn-ghost btn-sm\" href=\"/model-config.html\">去第12页设置</a></td></tr>";}).join(""):'<tr><td colspan="6" class="muted">尚未配置模型连接对象；请前往第12页模型配置完成供应商、API 地址、API Key、模型ID与连接测试。</td></tr>')+
        '</tbody></table></div>';
      box.innerHTML=html;
    }).catch(function(e){ box.innerHTML='<div class="gap-panel">加载失败：'+esc(e.message)+"</div>"; });
  }
  function loadAssistantStrategy(){
    var box=document.getElementById("assistant-strategy-root");
    if (!box) return;
    api("/api/models/configs").then(function(d){
      var cfgs=d.configs||[];
      var html='<div class="table-wrap"><table class="table"><thead><tr><th>连接对象</th><th>超时</th><th>输出上限</th><th>并发上限</th><th>每日请求上限</th><th>状态</th><th>设置入口</th></tr></thead><tbody>'+
        (cfgs.length?cfgs.map(function(c){return "<tr><td><b>"+esc(c.name)+"</b><div class=\"muted\">"+esc(c.model)+"</div></td><td>"+esc(c.timeout_ms)+" ms</td><td>"+esc(c.max_output_tokens)+" tokens</td><td>"+esc(c.max_concurrency)+"</td><td>"+(c.max_requests_per_day==null?"未配置":esc(c.max_requests_per_day))+"</td><td>"+configStatusLabel(c)+"</td><td><a class=\"btn btn-ghost btn-sm\" href=\"/model-config.html\">去第12页设置</a></td></tr>";}).join(""):'<tr><td colspan="7" class="muted">暂无模型连接对象可引用</td></tr>')+
        '</tbody></table></div>';
      html+='<div class="gap-panel" style="margin-top:10px"><b>真实缺口（planned）：</b>按业务场景的独立策略分配表、重试策略与人工审批策略 API 尚未实现；当前只读取第 12 页模型连接对象已有的超时、输出上限、并发与请求上限参数，不伪造执行策略。</div>';
      box.innerHTML=html;
    }).catch(function(e){ box.innerHTML='<div class="gap-panel">加载失败：'+esc(e.message)+"</div>"; });
  }
  function loadBudget(){
    var box=document.getElementById("budget-root");
    if (!box) return;
    Promise.all([api("/api/models/usage?days=30"),api("/api/models/configs")]).then(function(res){
      var u=res[0]||{}, cfgs=res[1].configs||[];
      var s=u.summary||{}, recent=u.recent||u.records||[];
      var byCurrency={};
      recent.forEach(function(r){ if (r.cost_amount!=null) { var cur=r.currency||"未知"; byCurrency[cur]=(byCurrency[cur]||0)+Number(r.cost_amount||0); } });
      var curHtml=Object.keys(byCurrency).length?Object.keys(byCurrency).map(function(k){return esc(k)+" "+byCurrency[k].toFixed(6);}).join("；"):"无可估算费用记录";
      var html='<div class="stats">'+
        '<div class="stat"><b>'+esc(s.requests==null?0:s.requests)+'</b><span>近30天请求</span></div>'+
        '<div class="stat"><b>'+esc(s.succeeded==null?0:s.succeeded)+' / '+esc(s.failed==null?0:s.failed)+'</b><span>成功 / 失败</span></div>'+
        '<div class="stat"><b>'+esc(s.total_tokens==null?0:s.total_tokens)+'</b><span>Token 合计</span></div>'+
        '<div class="stat"><b>'+esc(s.unknown_cost_requests==null?0:s.unknown_cost_requests)+'</b><span>费用未知请求</span></div>'+
        '<div class="stat"><b style="font-size:13px">'+curHtml+'</b><span>最近记录按币种费用（不跨币种合并）</span></div></div>';
      html+='<h3 class="intel-section-head">模型预算配置（只读引用第12页对象）</h3><div class="table-wrap"><table class="table"><thead><tr><th>连接对象</th><th>币种</th><th>每日预算</th><th>每月预算</th><th>每日请求上限</th><th>状态</th></tr></thead><tbody>'+
        (cfgs.length?cfgs.map(function(c){return "<tr><td><b>"+esc(c.name)+"</b><div class=\"muted\">"+esc(c.model)+"</div></td><td>"+esc(c.currency||"—")+"</td><td>"+(c.daily_budget==null?"未配置":esc(c.daily_budget))+"</td><td>"+(c.monthly_budget==null?"未配置":esc(c.monthly_budget))+"</td><td>"+(c.max_requests_per_day==null?"未配置":esc(c.max_requests_per_day))+"</td><td>"+configStatusLabel(c)+"</td></tr>";}).join(""):'<tr><td colspan="6" class="muted">暂无模型预算配置</td></tr>')+
        '</tbody></table></div>';
      html+='<div class="muted" style="margin-top:8px">预算与凭证管理归第 12 页模型配置；修改预算请前往 <a href="/model-config.html">第 12 页模型配置</a>。费用统计最近 50 条记录按币种分别列示，不进行跨币种直接合计。</div>';
      box.innerHTML=html;
    }).catch(function(e){ box.innerHTML='<div class="gap-panel">加载失败：'+esc(e.message)+"</div>"; });
  }
  function loadCallLogs(){
    var box=document.getElementById("call-logs-root");
    if (!box) return;
    api("/api/models/usage?days=30").then(function(u){
      var recent=(u.recent||u.records||[]);
      var html='<div class="table-wrap"><table class="table"><thead><tr><th>时间</th><th>连接对象 / 模型</th><th>来源</th><th>状态</th><th>Prompt / Completion / Total</th><th>耗时</th><th>费用口径</th><th>错误码</th></tr></thead><tbody>'+
        (recent.length?recent.map(function(r){return "<tr><td>"+dt(r.created_at)+"</td><td>"+esc(r.provider||"")+" / "+esc(r.model||"")+"</td><td>"+esc(r.source||"—")+"</td><td>"+tag(r.status||"—",r.status==="success"?"ok":r.status==="error"?"bad":"mute")+"</td><td>"+esc(r.prompt_tokens==null?"—":r.prompt_tokens)+" / "+esc(r.completion_tokens==null?"—":r.completion_tokens)+" / "+esc(r.total_tokens==null?"—":r.total_tokens)+"</td><td>"+(r.duration_ms==null?"—":esc(r.duration_ms)+" ms")+"</td><td>"+(r.cost_amount==null?esc(r.cost_status||"unknown"):esc(r.cost_amount)+" "+esc(r.currency||""))+"</td><td>"+esc(r.error_code||"—")+"</td></tr>";}).join(""):'<tr><td colspan="8" class="muted">最近 30 天暂无模型调用记录</td></tr>')+
        '</tbody></table></div>';
      html+='<div class="gap-panel" style="margin-top:10px"><b>说明：</b>此处展示内置模型调用流水（/api/models/usage）；规则助手当前没有独立调用记录表，外部 MCP 调用审计在 <a href="/ai">AI接入管理</a> 查看，不在此重复展示。</div>';
      box.innerHTML=html;
    }).catch(function(e){ box.innerHTML='<div class="gap-panel">加载失败：'+esc(e.message)+"</div>"; });
  }

  document.addEventListener("DOMContentLoaded",function(){
    fetch("/api/session",{credentials:"same-origin"}).then(function(r){return r.json();}).then(function(d){csrf=d.csrf_token||null;}).catch(function(){});
    var bind=function(id,fn){var e=document.getElementById(id);if(e)e.onclick=fn;};
    bind("task-new",function(){taskModal(null);});
    bind("insp-new",function(){inspModal(null);});
    bind("insp-run-all",function(){var active=state.inspections.filter(function(x){return x.status==="active";});if(!active.length){banner("无可运行巡检项","error");return;}var i=0;(function next(){if(i>=active.length){banner("已执行 "+active.length+" 项巡检");loadFindings();return;}runInspection(active[i++].key);setTimeout(next,600);})();});
    bind("a-new",newChat);
    bind("a-clear",function(){state.chat.productId="";state.chat.productName="";chatContext();});
    var aform=document.getElementById("a-form"); if(aform) aform.onsubmit=function(ev){ev.preventDefault();sendMessage();};
    var ainput=document.getElementById("a-input"); if(ainput) ainput.onkeydown=function(ev){if(ev.key==="Enter"&&!ev.shiftKey){ev.preventDefault();sendMessage();}};
    bind("k-new",function(){docModal(null);});
    bind("k-search",loadDocs);
    var kcat=document.getElementById("k-cat"); if(kcat) kcat.onchange=loadDocs;
    bind("k-rule-new",ruleModal);
    bind("queue-refresh",loadQueue);
    bind("exceptions-refresh",loadFindings);
    bind("runs-refresh",loadRuns);
    bind("review-refresh",loadReview);
    bind("modal-close",closeModal);
    bind("modal-cancel",closeModal);
    bind("modal-save",function(){if(!state.modalSave)return;try{var p=state.modalSave();if(p&&p.catch)p.catch(function(e){banner(e.message,"error");});}catch(e){banner(e.message,"error");}});
    window.addEventListener("hashchange",function(){showSection(resolveSection());});
    window.addEventListener("workspacechange",function(){});
    showSection(resolveSection());
  });
})();
