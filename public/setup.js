/* AI-1 安全初始化页面脚本：不在浏览器持久化任何内容 */
(function () {
  "use strict";

  var form = document.getElementById("setup-form");
  var token = document.getElementById("token");
  var pwd1 = document.getElementById("pwd1");
  var pwd2 = document.getElementById("pwd2");
  var btn = document.getElementById("setup-btn");
  var alertBox = document.getElementById("setup-alert");

  function show(message, kind) {
    alertBox.textContent = message;
    alertBox.className = "alert show" + (kind === "info" ? " info" : "");
  }

  Array.prototype.forEach.call(document.querySelectorAll("[data-eye]"), function (b) {
    b.addEventListener("click", function () {
      var input = document.getElementById(b.getAttribute("data-eye"));
      var toText = input.type === "password";
      input.type = toText ? "text" : "password";
      b.textContent = toText ? "隐藏" : "显示";
    });
  });

  fetch("/api/setup/status", { cache: "no-store" })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (d.initialized) {
        show("系统已完成初始化，正在跳转登录页…", "info");
        setTimeout(function () { location.replace("/login"); }, 1200);
        return;
      }
      if (!d.token_configured) {
        show("尚未在 Cloudflare 配置 SETUP_TOKEN，系统保持锁定状态。请先由管理员在 Cloudflare Dashboard 设置该加密变量。");
        btn.disabled = true;
        btn.textContent = "等待管理员配置令牌";
      }
    })
    .catch(function () {});

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (pwd1.value !== pwd2.value) { show("两次输入的密码不一致"); return; }
    if (pwd1.value.length < 16) { show("密码长度不得少于 16 位"); return; }
    if (!/[A-Za-z]/.test(pwd1.value) || !/[0-9]/.test(pwd1.value)) { show("密码需同时包含字母与数字"); return; }
    if (!token.value) { show("请填写初始化令牌"); return; }

    btn.disabled = true;
    btn.textContent = "初始化中…";

    fetch("/api/setup/init", {
      method: "POST",
      cache: "no-store",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: token.value, password: pwd1.value })
    })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) { return { status: r.status, data: d }; });
      })
      .then(function (res) {
        if (res.status === 200 && res.data.success) {
          pwd1.value = "";
          pwd2.value = "";
          token.value = "";
          btn.textContent = "初始化成功";
          show("管理员密码已设置完成，正在跳转登录页…", "info");
          setTimeout(function () { location.replace("/login"); }, 1400);
          return;
        }
        show((res.data && res.data.message) || "初始化失败");
        btn.disabled = false;
        btn.textContent = "完成初始化";
      })
      .catch(function () {
        show("网络异常，请稍后重试");
        btn.disabled = false;
        btn.textContent = "完成初始化";
      });
  });
})();