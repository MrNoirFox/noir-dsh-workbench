# noir-dsh-workbench

一个插件承载全部界面：工作台面板 + 余额 / 笔记 / Skill 三个浮窗。原来是六个独立包（工作台、两个浮窗、界面库、笔记契约库、余额），现在合并到一份宿主与一份客户端分片，profile 里只保留这一条接入。

## 结构

```
src/client/00-head.js     # 分片开头：模块包装与 vendor 占位符
src/client/10-ui.js       # 共享外壳与骨架（原 dsh-plugin-ui）
src/client/20-balance.js  # 余额浮窗（原 dsh-balance-plugin）
src/client/30-notes.js    # 笔记浮窗（原 dsh-notes-panel）
src/client/40-skill.js    # Skill 浮窗（原 dsh-skill-panel）
src/client/50-workbench.js# 工作台面板（原 dsh-skill-workbench）
src/client/90-apply.js    # 装配：一次 apply 挂全部槽位
src/host.js               # 宿主：四个 IIFE，合并四条接入
src/host/notes.mjs        # 笔记契约（原 agent-notes）
src/host/records.mjs      # 提示词摘要与 skill 加载判定
src/host/stats.js         # 调用统计
src/host/util.mjs         # 四段共用：JSON 响应、错误文本与字符串归一
tools/build.mjs           # 拼接片段 + 注入 marked / DOMPurify
```

`build.mjs` 按文件名顺序拼接 `src/client/*.js`，把 `vendor/` 里的 marked 与 DOMPurify 注入占位符，输出 `lib/client.js`；`src/host.js` 与 `src/host/` 原样复制到 `lib/`。

## 路由

| 路由 | 用途 |
|---|---|
| `/noir-dsh-workbench/state` | 工作台一次取全量：技能、笔记、AGENTS |
| `/noir-dsh-workbench/note` | 单篇笔记正文 |
| `/noir-dsh-workbench/agents-body` | 单份 AGENTS.md 正文 |
| `/noir-dsh-workbench/stats` | 技能 / 笔记调用统计 |
| `/noir-dsh-workbench/notes/reads` | 本会话读过的笔记（投影） |
| `/noir-dsh-workbench/skills/reads` | 本会话加载过的 skill（投影） |
| `/noir-dsh-workbench/balance` | 余额与今日已用 |
| `/noir-dsh-workbench/balance/refresh` | 强制刷新余额 |

## 会话投影

| 投影键 | 版本 | 内容 |
|---|---|---|
| `dsh-notes-panel-reads` | 2 | 本会话对笔记文件的读取记录 |
| `dsh-skill-panel-reads` | 1 | 本会话的 skill 加载记录 |

投影键沿用旧名：升级时不丢历史，重启后从会话日志重建。

## 本地存储

- `noir-dsh-workbench:settings`：`{ balance, notes, skill }` 三个开关；首次读取时从旧的 `dsh-plugin-ui:settings` 迁移一次。
- `noir-dsh-workbench:position:balance|notes|skill`：三个浮窗位置；首次读取时从各自旧键迁移。
- `noir-dsh-workbench:position`：`FloatingPanel` 的默认位置键（兜底）。

## 边界

- 只读 DSH 状态与笔记目录；唯一的写入是余额账本（`~/.dsh-balance-plugin-state.json`）与后端余额缓存。
- 三个浮窗共用一份客户端分片：分片本身仍是单点，损坏时工作台与浮窗一起不可用；这是「只接入一个插件」的代价。
- 设置开关由工作台设置页写入并广播，浮窗订阅；关掉后浮窗消失、位置保留。

## 构建与验证

```bash
node tools/build.mjs
node --check lib/client.js && node --check lib/host.js
```

改完 `src/` 后必须重建；`lib/` 是产物，不手改。
