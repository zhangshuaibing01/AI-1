/* P08-UI-001 统一工作台引导脚本：旧页面仍引用 /workspace.js，但旧版导航已彻底移除，
   由此处按顺序载入公共外壳、共享产品目录与页面工作区模块，避免双导航并存。 */
(function () {
  "use strict";
  if (window.__AI1WorkspaceBootstrap) return;
  window.__AI1WorkspaceBootstrap = true;
  document.write('<link rel="stylesheet" href="/page-shell.css" />');
  document.write('<script src="/page-shell.js"><\/script>');
  document.write('<script type="module" src="/product-catalog.js"><\/script>');
  document.write('<script type="module" src="/page-workspaces.js"><\/script>');
  document.write('<script src="/integrations-sections.js"><\/script>');
})();
