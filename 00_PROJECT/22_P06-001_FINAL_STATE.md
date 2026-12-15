# P06-001 最终交付状态

- 生产地址：<https://ai-1.sorilo-uk.com/>
- Worker：`ai-1`，版本 `0.6.0`
- 最终生产 Version ID：`18d12a4a-dd63-420e-a6b6-cf0363bd144c`
- 最终代码与文档提交：本文件所在提交（`main` HEAD）
- 前置代码提交：`dce12d1082ea568e774ff7c736b37e631286aa66`
- 前置 CI：<https://github.com/zhangshuaibing01/AI-1/actions/runs/49445157052>（CI #36，成功）
- 最终清理提交：`97dd30e8ca28851c6e070efdc407f9ad94384d26`，CI #38 成功
- Cron：`*/15 * * * *`、`15 1 * * *`
- 生产探针：`/api/health` 200（database ok）；`/intel` `/products` `/calendar` 302；`/bootstrap-p06.tar.gz` 已移除（302）；`/mcp` GET 405；`1122.sorilo-uk.com` 200
- 临时入库前缀与安装包已清理，未进入公开 GitHub

详细验收见 `00_PROJECT/21_P06-001_EXECUTION_REPORT.md`。
