/* AI-1 登录页脚本：仅负责表单交互，不做任何凭证存储 */
(function () {
  "use strict";

  var form = document.getElementById("login-form");
  var pwd = document.getElementById("password");
  var btn = document.getElementById("submit-btn");
  var alertBox = document.getElementById("alert");
  var toggle = document.getElementById("toggle-eye");

  function showAlert(message, kind) {
    alertBox.textContent = message;
    alertBox.className = "alert show" + (kind === "info" ? " info" : "");
  }

  function hideAlert() {
    alertBox.className = "alert";
    alertBox.textContent = "";
  }

  toggle.addEventListener("click", function () {
    var isPwd = pwd.type === "password";
    pwd.type = isPwd ? "text" : "password";
    toggle.textContent = isPwd ? "隐藏" : "显示";
    toggle.setAttribute("aria-label", isPwd ? "隐藏密码" : "显示密码");
    pwd.focus();
  });

  // 已登录则直接进入后台
  fetch("/api/session", { credentials: "same-origin", cache: "no-store" })
    .then(function (r) { if (r.ok) location.replace("/"); })
    .catch(function () {});

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    hideAlert();

    var value = pwd.value;
    if (!value) {
      showAlert("请输入管理员密码");
      pwd.focus();
      return;
    }

    btn.disabled = true;
    btn.textContent = "验证中…";

    fetch("/api/auth/login", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: value })
    })
      .then(function (resp) {
        return resp.json().catch(function () { return {}; }).then(function (data) {
          return { status: resp.status, data: data };
        });
      })
      .then(function (res) {
        if (res.status === 200 && res.data && res.data.success) {
          btn.textContent = "登录成功，正在进入…";
          location.replace("/");
          return;
        }
        var message = (res.data && res.data.message) || "登录失败";
        if (res.status === 429) {
          var wait = res.data && res.data.retry_after ? res.data.retry_after : 60;
          message = "登录尝试过于频繁，请在 " + Math.ceil(wait / 60) + " 分钟后重试";
        }
        showAlert(message);
        pwd.value = "";
        pwd.focus();
      })
      .catch(function () {
        showAlert("网络异常，请稍后重试");
      })
      .then(function () {
        btn.disabled = false;
        if (btn.textContent.indexOf("登录成功") === -1) btn.textContent = "登录";
      });
  });

  pwd.focus();
})();