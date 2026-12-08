/**
 * noir-dsh-workbench —— 浏览器半（合并版）
 *
 * 职责：一个客户端分片同时提供工作台面板与余额 / 笔记 / Skill 三个浮窗。
 * 边界：只读宿主路由；不写文件、不碰会话；正文渲染走 Shadow DOM。
 *
 * 分片由 tools/build.mjs 按文件名顺序拼接 src/client/ 下的片段，并注入
 * marked / DOMPurify；段与段之间只通过 ui 对象通信。
 */
window.__ModuleLoader__.load({
  id: 'noir-dsh-workbench',
  factory: function (require) {
    // @markdown-renderer
    // @html-sanitizer
