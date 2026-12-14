# templates

对接配置模板。示例：

```json
{
  "key": "custom-example",
  "name": "示例服务",
  "base_url": "https://api.example.com",
  "auth_type": "bearer",
  "adapter": "generic"
}
```

新增域名需同步登记到 `src/config.ts` 的 `DEFAULT_ALLOWED_HOSTS`。
