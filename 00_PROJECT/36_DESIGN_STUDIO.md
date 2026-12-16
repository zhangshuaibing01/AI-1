# 十二页设计预览

从 3d7dff4 的 01_DASHBOARD/design 逐页提取 HTML 与脚本到 public/studio/1.html 至 12.html 和同编号 JS。review.js 负责导航，入口为登录后首页的十二页设计预览。原型数据仅作演示，未连接写入服务。使用 1440 和 390 两种窗口宽度检查导航加载。无数据库、API 或权限变化。上线范围仅为设计预览。

## 0.8.0 统一业务入口

本节替代此前的线上入口说明。旧演示目录已撤出 public，仅在 studio-archive 保留设计参考。旧地址由 Worker 跳转至正式业务路由。
