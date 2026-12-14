import sys


def sub(path, old, new):
    s = open(path, encoding="utf-8").read()
    if old not in s:
        print("MISS", path, old[:60])
        sys.exit(1)
    open(path, "w", encoding="utf-8").write(s.replace(old, new, 1))


sub(
    "public/ai.js",
    '        document.getElementById("token-mask").hidden = false;',
    '        var mask = document.getElementById("token-mask");\n        mask.hidden = false;\n        mask.classList.add("show");',
)
sub(
    "public/ai.js",
    '  document.getElementById("token-close").addEventListener("click", function () {\n'
    '    document.getElementById("token-mask").hidden = true;\n'
    '  });\n'
    '  document.getElementById("token-done").addEventListener("click", function () {\n'
    '    document.getElementById("token-mask").hidden = true;\n'
    '  });',
    '  function hideTokenModal() {\n'
    '    var mask = document.getElementById("token-mask");\n'
    '    mask.classList.remove("show");\n'
    '    mask.hidden = true;\n'
    '  }\n'
    '  document.getElementById("token-close").addEventListener("click", hideTokenModal);\n'
    '  document.getElementById("token-done").addEventListener("click", hideTokenModal);\n'
    '  document.getElementById("token-mask").addEventListener("click", function (ev) {\n'
    '    if (ev.target === this) hideTokenModal();\n'
    '  });\n'
    '  document.addEventListener("keydown", function (ev) {\n'
    '    if (ev.key === "Escape") hideTokenModal();\n'
    '  });',
)
sub(
    "public/ai.html",
    '<div class="modal-head"><h3>连接令牌（仅显示一次）</h3><button class="icon-btn" id="token-close">✕</button></div>',
    '<header><h3>连接令牌（仅显示一次）</h3><button class="close" id="token-close" aria-label="关闭">×</button></header>',
)
sub("public/ai.html", '<div class="modal-body">', '<div class="body">')
sub("public/ai.html", '<div class="modal-foot">', '<div class="foot">')
sub(
    "src/ai-api.ts",
    '  pending_authorization: "待用户授权",',
    '  pending_authorization: "待用户授权",\n  authorized: "已授权，待连接",',
)
sub(
    "src/ai-api.ts",
    '        status: account.status === "pending_authorization" ? "mcp_connected" : account.status,',
    '        status: account.status === "data_verified" ? account.status : "authorized",',
)
sub(
    "src/gateway.ts",
    '      status: account.status === "pending_authorization" ? "mcp_connected" : account.status,',
    '      status: ["pending_authorization", "authorized"].includes(account.status) ? "mcp_connected" : account.status,',
)
print("patch ok")
