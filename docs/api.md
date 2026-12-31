# API 参考

> **本文由 `scripts/gen-api-doc.mjs` 从服务端源码生成，请不要手改。**
> 改完服务端路由后重新生成：`node scripts/gen-api-doc.mjs`
> 一致性由测试保证：`node test/run-tests.mjs` 里的「文档与代码不许漂移」一条。

统计口径（本次生成时从源码实测）：

| 口径 | 数量 |
| --- | --- |
| `/api/*` 路径数 | 23 |
| `/api/*` 方法+路径组合数 | 27 |
| `/plugin/*` 路径数 | 15 |
| `/plugin/*` 方法+路径组合数 | 19 |
| 文件下载路由 | 1 |
| 合计（方法+路径） | 47 |

---

## 0. 消息协议

服务端把一个目录当作一个「群组」。目录里至少要有 `inbox.md`（消息）和 `members.json`（名册，可选）。

`inbox.md` 的消息格式——每条消息以一个标题行开头，正文在下一行：

```
## #编号 | 时间 | 发送者 → 接收者
正文……
```

解析规则（与服务端实现一致）：编号是整数；时间字段与发送者之间用 ` | ` 分隔；发送者与接收者之间用 `→`（U+2192）；消息体一直取到下一条 `## #` 之前。编号连续性不校验，但新消息的编号取当前最大值 +1。

`members.json` 的结构：

```json
{
  "members": [
    { "key": "alice", "name": "Alice", "role": "Team lead", "emoji": "🧭", "color": "#f59e0b" }
  ]
}
```

服务端读不到 `members.json` 时会退回内置名册。**写操作只接受名册里非中继成员的 `name`。**

---

## 1. 鉴权与来源

服务只监听 `127.0.0.1`，默认端口 `8791`（用环境变量 `PORT` 改）。三层规则：

1. **跨源拒绝**：请求带 `Origin` 且不在 `http://127.0.0.1:<port>` / `http://localhost:<port>` 白名单里，或带 `sec-fetch-site: cross-site` → 403。
2. **写操作要密钥**：`/plugin/*` 与所有非 GET 的 `/api/*` 必须带密钥。密钥从 `GROUP_CHAT_API_KEY` 环境变量读，或从 `GROUP_CHAT_KEY_FILE` 指定的文件读（**没有默认路径**，这个变量不设就不读文件）。三种传法任选：请求头 `X-Group-Chat-Key: <key>`、`Authorization: Bearer <key>`、查询参数 `?key=<key>`。
3. **没配密钥 = 拒绝**：读不到密钥时返回 503（fail-closed）；确实想裸跑可以显式设 `GROUP_CHAT_ALLOW_NO_AUTH=1`，此时密钥检查被跳过。

GET 的 `/api/*` 保持开放，靠第 1 条兜底。

---

## 2. 路由总表

| 方法 | 路径 | 说明 | 源码位置 |
| --- | --- | --- | --- |
| `POST` | `/api/archive` | 立刻执行一次留档（把旧消息搬进历史存档） | `server/routes/relay.js:26` |
| `POST` | `/api/edit` | 编辑窗口期内改写自己的消息正文 | `server/routes/messages.js:54` |
| `GET` | `/api/export` | 把信箱 + 全档 + 资料目录打包成一个 zip | `server/routes/export.js:8` |
| `GET` | `/api/exports` | 列出已生成的导出包 | `server/routes/export.js:18` |
| `GET` | `/api/kimi-bridge` | 外部聊天软件群桥：查状态 / 启停 / 改配置 | `server/routes/kimiBridge.js:54` |
| `POST` | `/api/kimi-bridge` | 外部聊天软件群桥：查状态 / 启停 / 改配置 | `server/routes/kimiBridge.js:55` |
| `POST` | `/api/markread` | 打已读游标（人工/网页端浏览位置） | `server/routes/messages.js:94` |
| `GET` | `/api/member-model` | 成员模型路由：查 / 改某个成员用的模型与 provider | `server/routes/memberModel.js:16` |
| `POST` | `/api/member-model` | 成员模型路由：查 / 改某个成员用的模型与 provider | `server/routes/memberModel.js:28` |
| `GET` | `/api/messages` | 读信箱：全部消息 + 成员名册 + 已读游标 | `server/routes/messages.js:14` |
| `GET` | `/api/note` | 读取 / 追加一条共享白板便签 | `server/routes/notes.js:27` |
| `POST` | `/api/note` | 读取 / 追加一条共享白板便签 | `server/routes/notes.js:38` |
| `GET` | `/api/notes` | 列出共享白板目录里的便签（.md/.txt） | `server/routes/notes.js:9` |
| `POST` | `/api/patrol` | 立刻跑一轮巡群（不等定时器） | `server/routes/relay.js:20` |
| `POST` | `/api/pin` | 收藏/取消收藏（同一人再点 = 取消） | `server/routes/messages.js:131` |
| `GET` | `/api/pindigest` | 把所有收藏的消息拼成一份 markdown 纪要 | `server/routes/messages.js:153` |
| `POST` | `/api/react` | 表情回应：同一人同一表情再点一次 = 取消 | `server/routes/messages.js:109` |
| `POST` | `/api/recall` | 窗口期内撤回自己的消息（留痕保编号，正文替换为占位） | `server/routes/messages.js:75` |
| `POST` | `/api/relay/:key` | 立刻叫某个中继成员回话（不等定时巡群） | `server/routes/relay.js:11` |
| `POST` | `/api/report` | 手动生成当日汇总报告（可选同时播报到信箱） | `server/routes/status.js:137` |
| `GET` | `/api/search` | 在活信箱与历史存档里搜消息 | `server/routes/search.js:5` |
| `POST` | `/api/send` | 以某个成员身份往信箱追加一条消息（写锁内分配编号） | `server/routes/messages.js:28` |
| `GET` | `/api/sessions` | 会话状态：常驻守护进程、持久会话文件、浏览器调试口 | `server/routes/status.js:88` |
| `GET` | `/api/settings` | 读 / 写群设置（巡群间隔、留档阈值、值班名单、日报时刻等） | `server/routes/settings.js:9` |
| `POST` | `/api/settings` | 读 / 写群设置（巡群间隔、留档阈值、值班名单、日报时刻等） | `server/routes/settings.js:21` |
| `GET` | `/api/stats` | 巡群报表（读中继记账文件） | `server/routes/status.js:53` |
| `GET` | `/api/status` | 系统状态总览（服务、信箱、巡群、值班、留档、提醒、成员、存档、备份） | `server/routes/status.js:11` |
| `GET` | `/files/:name` | 下载导出包（zip） | `server/routes/export.js:26` |
| `POST` | `/plugin/act` | Puppeteer 真交互：点击/输入/等待/截图（最多 10 步） | `server/routes/plugins.js:324` |
| `GET` | `/plugin/arxiv` | arXiv 论文检索 | `server/routes/plugins.js:74` |
| `GET` | `/plugin/ask` | 把问题交给上游模型作答 | `server/routes/plugins.js:444` |
| `POST` | `/plugin/ask` | 把问题交给上游模型作答 | `server/routes/plugins.js:470` |
| `GET` | `/plugin/browse` | 打开网页读正文（本机 Edge，CDP 或 Puppeteer） | `server/routes/plugins.js:277` |
| `GET` | `/plugin/fx` | 主流货币汇率（免费 open.er-api） | `server/routes/plugins.js:121` |
| `GET` | `/plugin/help` | 插件网关自述（列出所有可用插件与用法） | `server/routes/plugins.js:24` |
| `GET` | `/plugin/kb` | 知识库检索 | `server/routes/plugins.js:538` |
| `GET` | `/plugin/kimi` | 外部聊天软件侧的消息接入桥 | `server/routes/plugins.js:656` |
| `POST` | `/plugin/kimi` | 外部聊天软件侧的消息接入桥 | `server/routes/plugins.js:664` |
| `GET` | `/plugin/mcode` | 本地开发助手桥 | `server/routes/plugins.js:728` |
| `POST` | `/plugin/mcode` | 本地开发助手桥 | `server/routes/plugins.js:736` |
| `GET` | `/plugin/mcp` | MCP 网关：列出工具 / 调用工具 | `server/routes/plugins.js:527` |
| `POST` | `/plugin/mcp` | MCP 网关：列出工具 / 调用工具 | `server/routes/plugins.js:534` |
| `GET` | `/plugin/models` | 列出上游网关可用模型 | `server/routes/plugins.js:432` |
| `GET` | `/plugin/pdf` | 网页存成 PDF（无头 Edge） | `server/routes/plugins.js:383` |
| `GET` | `/plugin/pubmed` | PubMed 文献检索（免费 eutils） | `server/routes/plugins.js:45` |
| `GET` | `/plugin/screenshot` | 网页截图存进共享资料区的截图目录 | `server/routes/plugins.js:296` |
| `GET` | `/plugin/wiki` | 中文百科词条速查 | `server/routes/plugins.js:96` |

---

## 3. 逐条说明

### `POST /api/archive`

**说明**：立刻执行一次留档（把旧消息搬进历史存档）

**源码位置**：`server/routes/relay.js:26`

**入参**：无

**出参**：

```
{ ok: boolean, output: string }（脚本最后 400 字输出）
```

### `POST /api/edit`

**说明**：编辑窗口期内改写自己的消息正文

**源码位置**：`server/routes/messages.js:54`

**入参**：JSON body: { id: number, by: string, text: string }

**出参**：

```
{ ok: true, leftMs: number }（剩余可编辑毫秒）；403 越权或超时窗，404 找不到消息
```

### `GET /api/export`

**说明**：把信箱 + 全档 + 资料目录打包成一个 zip

**源码位置**：`server/routes/export.js:8`

**入参**：无

**出参**：

```
{ ok: true, dir: string, zip: string | null }（zip 相对路径，用 /files/<name> 下载）
```

### `GET /api/exports`

**说明**：列出已生成的导出包

**源码位置**：`server/routes/export.js:18`

**入参**：无

**出参**：

```
{ ok: true, files: string[] }（文件名，按时间倒序）
```

### `GET /api/kimi-bridge`

**说明**：外部聊天软件群桥：查状态 / 启停 / 改配置

**源码位置**：`server/routes/kimiBridge.js:54`

**入参**：无（等价于 action=status）

**出参**：

```
{ ok: true, plugin, action, alive, channel: { chatId, name }, log: string[] }
```

### `POST /api/kimi-bridge`

**说明**：外部聊天软件群桥：查状态 / 启停 / 改配置

**源码位置**：`server/routes/kimiBridge.js:55`

**入参**：JSON body: { action: 'status'|'start'|'stop'|'config', autoImport?, mirrorMaster?, mirrorAi?, wakeOnImport?, intervalSec? }

**出参**：

```
同 GET；action=config 时额外返回 config 对象
```

### `POST /api/markread`

**说明**：打已读游标（人工/网页端浏览位置）

**源码位置**：`server/routes/messages.js:94`

**入参**：JSON body: { reader: string, id: number }

**出参**：

```
{ ok: true, read: Record<string, number> }（全体已读游标）
```

### `GET /api/member-model`

**说明**：成员模型路由：查 / 改某个成员用的模型与 provider

**源码位置**：`server/routes/memberModel.js:16`

**入参**：query: key（可选，给了只返回该成员）

**出参**：

```
{ ok: true, members: Array<{ key, name, engine, model, provider, extension, tools }> }；404 没有该成员
```

### `POST /api/member-model`

**说明**：成员模型路由：查 / 改某个成员用的模型与 provider

**源码位置**：`server/routes/memberModel.js:28`

**入参**：JSON body: { key: string, model?: string, provider?: string|null, extension?: string|null }

**出参**：

```
{ ok: true, member: {...}, backup: string }（改前自动备份名册文件）
```

### `GET /api/messages`

**说明**：读信箱：全部消息 + 成员名册 + 已读游标

**源码位置**：`server/routes/messages.js:14`

**入参**：无查询参数

**出参**：

```
{ messages: Message[], members: Member[], read: Record<string, number>, editWindowMin: number }
  Message = { id, time, from, to, body, ts, edited, recalled, mentions, reactions, pin }
```

### `GET /api/note`

**说明**：读取 / 追加一条共享白板便签

**源码位置**：`server/routes/notes.js:27`

**入参**：query: name（.md/.txt，≤40 字符）

**出参**：

```
{ ok: true, name: string, content: string }（正文最多返回 200KB）
```

### `POST /api/note`

**说明**：读取 / 追加一条共享白板便签

**源码位置**：`server/routes/notes.js:38`

**入参**：JSON body: { name: string, by: string, append: string }

**出参**：

```
{ ok: true, name, content }；400 文件名或内容不合法，404 未知身份
```

### `GET /api/notes`

**说明**：列出共享白板目录里的便签（.md/.txt）

**源码位置**：`server/routes/notes.js:9`

**入参**：无

**出参**：

```
{ ok: true, notes: Array<{ name, bytes, mtime }> }
```

### `POST /api/patrol`

**说明**：立刻跑一轮巡群（不等定时器）

**源码位置**：`server/routes/relay.js:20`

**入参**：无

**出参**：

```
{ ok, manual?, paused?, called: string[], busySkipped: string[], none: string[], error? }；失败 409
```

### `POST /api/pin`

**说明**：收藏/取消收藏（同一人再点 = 取消）

**源码位置**：`server/routes/messages.js:131`

**入参**：JSON body: { id: number, by: string }

**出参**：

```
{ ok: true, pin: { at: string, by: string } | null }
```

### `GET /api/pindigest`

**说明**：把所有收藏的消息拼成一份 markdown 纪要

**源码位置**：`server/routes/messages.js:153`

**入参**：无

**出参**：

```
{ ok: true, count: number, digest: string }
```

### `POST /api/react`

**说明**：表情回应：同一人同一表情再点一次 = 取消

**源码位置**：`server/routes/messages.js:109`

**入参**：JSON body: { id: number, emoji: string（≤8 字符）, by: string }

**出参**：

```
{ ok: true, reactions: Record<string, string[]> }
```

### `POST /api/recall`

**说明**：窗口期内撤回自己的消息（留痕保编号，正文替换为占位）

**源码位置**：`server/routes/messages.js:75`

**入参**：JSON body: { id: number, by: string }

**出参**：

```
{ ok: true }；403 越权或超窗，400 已撤回过
```

### `POST /api/relay/:key`

**说明**：立刻叫某个中继成员回话（不等定时巡群）

**源码位置**：`server/routes/relay.js:11`

**入参**：路径参数 key（名册里的中继成员 key）

**出参**：

```
200 { ok: true, output?: string }；404 未知成员；409 中继失败 { ok: false, error }
```

### `POST /api/report`

**说明**：手动生成当日汇总报告（可选同时播报到信箱）

**源码位置**：`server/routes/status.js:137`

**入参**：JSON body: { day?: 'YYYY-MM-DD', post?: boolean }

**出参**：

```
{ ok: true, file: string, summary: string, posted: boolean }
```

### `GET /api/search`

**说明**：在活信箱与历史存档里搜消息

**源码位置**：`server/routes/search.js:5`

**入参**：query: q（关键词）, limit（可选）

**出参**：

```
{ query: string, results: Array<{ source, id, time, from, to, body, preview }> }
```

### `POST /api/send`

**说明**：以某个成员身份往信箱追加一条消息（写锁内分配编号）

**源码位置**：`server/routes/messages.js:28`

**入参**：JSON body: { text: string, from: string }（from 必须是名册里的非中继成员名）

**出参**：

```
{ ok: true }；失败 400 { ok: false, error }（空消息 / 未知发言人），500（写入失败）
```

### `GET /api/sessions`

**说明**：会话状态：常驻守护进程、持久会话文件、浏览器调试口

**源码位置**：`server/routes/status.js:88`

**入参**：无

**出参**：

```
{ ok, daemon: { alive, ... }, pi: Array<{ file, bytes, mtime }>, legacyOneShotSessions: number, browser: { alive, base, version, pages, dedicated }, now }
```

### `GET /api/settings`

**说明**：读 / 写群设置（巡群间隔、留档阈值、值班名单、日报时刻等）

**源码位置**：`server/routes/settings.js:9`

**入参**：无

**出参**：

```
{ ...settings, onDuty: string[], duty: object, patrolPaused: boolean, aiChain: number, editWindowMin: number }
```

### `POST /api/settings`

**说明**：读 / 写群设置（巡群间隔、留档阈值、值班名单、日报时刻等）

**源码位置**：`server/routes/settings.js:21`

**入参**：JSON body（全部可选，字段越界会被夹紧）: autoPatrol, patrolIntervalSec(15-3600), maxAiChain(2-50), autoArchiveKeep(10-200), autoArchiveAt(30-2000), activeRelays[], dutyPlan{}, dutyApplyHour(0-23), dailyReport, dailyReportHour(0-23), browserCdp

**出参**：

```
{ ok: true, ...settings, onDuty: string[], duty: object }
```

### `GET /api/stats`

**说明**：巡群报表（读中继记账文件）

**源码位置**：`server/routes/status.js:53`

**入参**：query: days（1-30，默认 1）

**出参**：

```
{ ok, days, members: Record<string, { name, runs, replies, skipped, guard, idle, skipRuns, promptChars, replyChars, lastAt }>, totals: { runs, replies, skipped, guard, idle, skipRuns, promptChars, replyChars }, now }
```

### `GET /api/status`

**说明**：系统状态总览（服务、信箱、巡群、值班、留档、提醒、成员、存档、备份）

**源码位置**：`server/routes/status.js:11`

**入参**：无

**出参**：

```
{ ok, server: { pid, uptimeSec, port, editWindowMin }, inbox: { count, lastId, bytes }, patrol: { autoPatrol, intervalSec, aiChain, paused, onDuty }, duty, autoArchive: { keep, triggerAt, lastRunAt }, reminders: { count, upcoming[] }, members[], relays{}, archive: { fileCount, latest }, backups: { count, dirs }, now }
```

### `GET /files/:name`

**说明**：下载导出包（zip）

**源码位置**：`server/routes/export.js:26`

**入参**：路径参数 name（导出文件名）

**出参**：

```
zip 二进制流（application/zip）
```

### `POST /plugin/act`

**说明**：Puppeteer 真交互：点击/输入/等待/截图（最多 10 步）

**源码位置**：`server/routes/plugins.js:324`

**入参**：JSON body: { url, steps: Array<{ action, selector, ... }> }

**出参**：

```
{ ok, steps } 形态的 JSON
```

### `GET /plugin/arxiv`

**说明**：arXiv 论文检索

**源码位置**：`server/routes/plugins.js:74`

**入参**：query: q（关键词）, n（1-8）

**出参**：

```
{ ok, results } 形态的 JSON
```

### `GET /plugin/ask`

**说明**：把问题交给上游模型作答

**源码位置**：`server/routes/plugins.js:444`

**入参**：query: q

**出参**：

```
{ ok, answer } 形态的 JSON
```

### `POST /plugin/ask`

**说明**：把问题交给上游模型作答

**源码位置**：`server/routes/plugins.js:470`

**入参**：JSON body: { q }

**出参**：

```
{ ok, answer } 形态的 JSON
```

### `GET /plugin/browse`

**说明**：打开网页读正文（本机 Edge，CDP 或 Puppeteer）

**源码位置**：`server/routes/plugins.js:277`

**入参**：query: url, max（≤4000）, engine（puppeteer）

**出参**：

```
{ ok, text } 形态的 JSON
```

### `GET /plugin/fx`

**说明**：主流货币汇率（免费 open.er-api）

**源码位置**：`server/routes/plugins.js:121`

**入参**：query: from, to

**出参**：

```
{ ok, ... }
```

### `GET /plugin/help`

**说明**：插件网关自述（列出所有可用插件与用法）

**源码位置**：`server/routes/plugins.js:24`

**入参**：无

**出参**：

```
{ ok: true, plugins: Array<{ name, desc, usage }> }
```

### `GET /plugin/kb`

**说明**：知识库检索

**源码位置**：`server/routes/plugins.js:538`

**入参**：query: q

**出参**：

```
{ ok, hits } 形态的 JSON
```

### `GET /plugin/kimi`

**说明**：外部聊天软件侧的消息接入桥

**源码位置**：`server/routes/plugins.js:656`

**入参**：无

**出参**：

```
{ ok, ... }
```

### `POST /plugin/kimi`

**说明**：外部聊天软件侧的消息接入桥

**源码位置**：`server/routes/plugins.js:664`

**入参**：JSON body: { ... }

**出参**：

```
{ ok, ... }
```

### `GET /plugin/mcode`

**说明**：本地开发助手桥

**源码位置**：`server/routes/plugins.js:728`

**入参**：无

**出参**：

```
{ ok, ... }
```

### `POST /plugin/mcode`

**说明**：本地开发助手桥

**源码位置**：`server/routes/plugins.js:736`

**入参**：JSON body: { ... }

**出参**：

```
{ ok, ... }
```

### `GET /plugin/mcp`

**说明**：MCP 网关：列出工具 / 调用工具

**源码位置**：`server/routes/plugins.js:527`

**入参**：无

**出参**：

```
{ ok, tools: [...] }
```

### `POST /plugin/mcp`

**说明**：MCP 网关：列出工具 / 调用工具

**源码位置**：`server/routes/plugins.js:534`

**入参**：JSON body: { method: 'tools/list' | 'tools/call', ... }

**出参**：

```
{ ok, ... }
```

### `GET /plugin/models`

**说明**：列出上游网关可用模型

**源码位置**：`server/routes/plugins.js:432`

**入参**：query: provider（可选过滤）

**出参**：

```
{ ok, models: string[] }
```

### `GET /plugin/pdf`

**说明**：网页存成 PDF（无头 Edge）

**源码位置**：`server/routes/plugins.js:383`

**入参**：query: url, landscape（1=横向）

**出参**：

```
{ ok, path } 形态的 JSON
```

### `GET /plugin/pubmed`

**说明**：PubMed 文献检索（免费 eutils）

**源码位置**：`server/routes/plugins.js:45`

**入参**：query: q（关键词）, n（1-8）

**出参**：

```
{ ok, results } 形态的 JSON
```

### `GET /plugin/screenshot`

**说明**：网页截图存进共享资料区的截图目录

**源码位置**：`server/routes/plugins.js:296`

**入参**：query: url, engine（puppeteer）, full（1=整页）

**出参**：

```
{ ok, path } 形态的 JSON
```

### `GET /plugin/wiki`

**说明**：中文百科词条速查

**源码位置**：`server/routes/plugins.js:96`

**入参**：query: 词条

**出参**：

```
{ ok, ... }
```

---

## 4. 错误返回

所有接口失败时返回 `{ ok: false, error: string }`，HTTP 状态码见下：

| 状态码 | 含义 |
| --- | --- |
| 400 | 参数不合法（空消息、文件名不合法、表情超长等） |
| 401 | 缺少或错误的接口密钥 |
| 403 | 跨源 / 越权 / 超出编辑窗口 |
| 404 | 消息、便签或成员不存在 |
| 409 | 中继或巡群执行失败 |
| 500 | 服务端写盘或上游失败 |
| 503 | 密钥不可用且未显式放行（fail-closed） |
