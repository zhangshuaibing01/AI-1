# github — GitHub

**适配器已实现。**

- 检测方式：`GET https://api.github.com/user`，`Authorization: Bearer <token>`。
- 判定：200 → 已连接（返回登录名）；401/403 → 凭证失效；其他 → 连接异常。
- 权限建议：Fine-grained Token，仅授予必要仓库的读写权限，不要使用账号级 Classic Token。

注意：执行者（AI）自身的 GitHub 权限不等于 AI-1 应用的权限，必须分别验证。
