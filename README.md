# group-chat-web

> 中文主档 · [English](README.en.md)

把「一个 markdown 信箱」变成网页群聊：**React 19 前端 + 零依赖 Node 服务端**，
一个目录就是一个群。

## 这是什么

一个群组就是一个目录：

| 文件 | 作用 |
| --- | --- |
| `inbox.md` | 只追加的消息日志：每条消息一个标题行 + 正文 |
| `members.json` | 成员名册（可选，缺省用内置名册） |

服务端把目录读成一个 JSON API，前端把它显示成聊天界面。
**没有数据库、没有账号系统、服务端没有任何第三方依赖。**

仓库自带一份**合成示例群组** `demo/`：8 条消息、3 个虚构成员（Alice / Bob / Carol）。
人名、群组、项目全部虚构，不含任何真实数据。

## 功能

- **消息流**：发送、编辑、撤回（时间窗内）、表情回应、收藏置顶、@提及标注、已读游标
- **搜索**：在活信箱与历史存档里找消息
- **共享白板**：群目录里的 `.md` / `.txt` 便签，网页端可读可追加
- **批量导出**：信箱 + 历史存档 + 资料目录打成一个 zip，浏览器直接下载
- **收藏纪要**：把所有收藏的消息拼成一份 markdown
- **系统面板**：服务状态、巡群报表、会话状态、日报生成
- **插件网关**：`/plugin/*` 共 15 条路由（文献检索、汇率、网页正文/截图/PDF、本机浏览器交互等）

## 快速开始

**Node 版本要求：≥ 20.19**（Vite 7 的硬性要求；Node 18 装得上但**跑不了构建**）。
服务端本身零依赖，Node 18 也能跑，只是前端构建要 20.19+。

```bash
git clone https://github.com/kimfirefly/group-chat-web.git
cd group-chat-web
npm install

# 演示模式：显式放行写操作，发送/编辑/回应都能直接用
GROUP_CHAT_ALLOW_NO_AUTH=1 npm start -- --group ./demo
```

浏览器打开 **http://127.0.0.1:8791/** 。

换端口：`PORT=8899 npm start -- --group ./demo`，或加 `--port 8899`。

> **为什么演示模式要显式设 `GROUP_CHAT_ALLOW_NO_AUTH=1`？**
> 服务端默认是 **fail-closed**：不配接口密钥时，所有写操作一律拒绝（HTTP 503），
> 只有只读接口开放。这是刻意的安全默认值——省掉这一步，新人第一次点「发送」只会看到报错。
>
> 正式使用请配密钥：
> ```bash
> GROUP_CHAT_API_KEY=你的密钥 npm start -- --group ./demo
> ```
> 同源页面由服务端自动注入密钥，前端无需改代码。

### 用自己的群组

```bash
mkdir mygroup
cp demo/members.json mygroup/          # 可选，改成你自己的名册
# 写一份 mygroup/inbox.md，格式见 docs/api.md 第 0 节
node server.mjs --group ./mygroup
```

群目录的取法：**`--group <dir>` > `GROUP_CHAT_GROUP_DIR` > 默认仓库内的 `demo/`**。
默认指向仓库自带的合成示例，**绝不会指向任何真实群目录**。

### 与真实群目录对接（注意事项）

服务端可以指向**任意**群目录，不限于本仓的 `demo/`：

```bash
node server.mjs --group /path/to/your-group
```

但接一个**真实**群目录之前，先知道这几件事：

| 事项 | 说明 |
| --- | --- |
| **成员名册** | 前端身份按钮只取名册前 3 位（外加群主优先）。真实群若超过 3 人，后面的成员在界面上没有切换入口——但 API 层仍完整支持。 |
| **服务端会写文件** | 启动即在群目录内建 `.chat-meta.json`、`服务器日志`、定时留档 `archive/`。请先确认这个目录可写。 |
| **定时任务默认开着** | 自动巡群、自动留档、日报定时器会跑。它们只在本群目录内读写，不会碰目录外的任何东西。 |
| **外部脚本靠约定** | 巡群/中继/留档/群桥会去群目录里找同名脚本（`中继-pi.mjs` 等）。**找不到就跳过并打日志**，不会因此报错。 |
| **鉴权照旧生效** | 指向真实目录同样 fail-closed：不配 `GROUP_CHAT_API_KEY` 就只有只读接口可用。 |

> **建议**：第一次对接先复制一份目录做试验，确认读写行为符合预期再指向正式群。

### 开发模式

```bash
npm run dev      # vite(3000) + API(8791)，/api 走 vite 代理
npm run build    # tsc -b && vite build → dist/
npm start        # 生产模式：服务端直接托管 dist/ 静态资源
```

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | React 19 + TypeScript 5.9 + Vite 7 + Tailwind CSS 3；运行时依赖只有 5 个（react、react-dom、clsx、tailwind-merge、puppeteer-core） |
| 后端 | 核心只用 Node 内置模块（`node:http` / `node:fs` / `node:path`），**零第三方依赖**；只有 `/plugin/*` 的 Puppeteer 引擎会按需 `import("puppeteer-core")` |
| 存储 | 纯 markdown 文件（append-only） |
| 测试 | 零依赖脚本 `test/run-tests.mjs` |

实测环境：Node **v24.24.0**（`node --version`）。构建需要 >= 20.19（见快速开始）。

## 架构

```
index.html ── vite ──▶ src/                 前端（React）
                      │  fetch /api/*
                      ▼
server.mjs ──▶ server/                      后端（零依赖）
                ├ config.js   群目录 / 端口 / 密钥来源（命令行 > 环境变量 > 默认）
                ├ store.js    信箱读写、元数据（编辑/撤回/已读/表情/收藏）
                ├ auth.js     跨源拒绝 + 写操作密钥（fail-closed）
                ├ runtime.js  留档 / 备份 / 巡群 / 提醒等运行时动作
                └ routes/     各功能路由（messages / notes / export / settings / status / plugins …）
```

## API 一览

下表是**从服务端源码里抽出来的真实路由表**（来源：`node scripts/gen-api-doc.mjs`）：

| 口径 | 数量 |
| --- | --- |
| `/api/*` 路径数 | 23 |
| `/api/*` 方法 + 路径组合数 | 27 |
| `/plugin/*` 路径数 | 15 |
| `/plugin/*` 方法 + 路径组合数 | 19 |
| 文件下载路由 | 1 |
| **合计（方法 + 路径）** | **47** |

逐条的路径、方法、入参、出参见 **[docs/api.md](docs/api.md)**。
该文件由脚本从源码生成，改了路由忘了重生成，测试会直接失败。

鉴权分三层：

1. **跨源一律拒**：`Origin` 不在 `http://127.0.0.1:<port>` / `http://localhost:<port>` 白名单，或带 `sec-fetch-site: cross-site` → 403。
2. **写操作要密钥**：`/plugin/*` 与所有非 GET 的 `/api/*` 必须带密钥（`X-Group-Chat-Key` 头、`Authorization: Bearer`、`?key=` 三选一）。
3. **没配密钥 = 拒绝**：读不到密钥时写操作 fail-closed 返回 503；确实要裸跑，显式设 `GROUP_CHAT_ALLOW_NO_AUTH=1`。

GET 的 `/api/*` 保持开放，靠第 1 条兜底。

## 测试与发布检查

```bash
node test/run-tests.mjs              # 零依赖测试套件
node scripts/check-sanitization.mjs   # 脱敏自检，有命中则退出码 1
node scripts/gen-api-doc.mjs --check  # 校验 docs/api.md 与源码一致
```

实测（2026-12-31，Node v24.24.0）：

```
22 passed, 0 failed, 0 skipped
```

0 条跳过。22 条用例全部实跑通过，其中 7 条是 API 端到端：起服务 → 打四个只读接口 → 打写接口 → 关进程 → 比对真实群目录 mtime。

最后一条是编码回归：请求体原先按块解码，TCP 分块会把 UTF-8 多字节字符切断（实测大请求体被切成 19 块），
中文随机损坏成 `�`。现已改为拼完再一次性解码，用例锁住「中文往返逐字相同、不含 U+FFFD」。

两条命令的真实输出：

```
$ node scripts/gen-api-doc.mjs --check
docs/api.md 与源码一致（47 条路由）

$ node scripts/check-sanitization.mjs --root demo
扫描 9 个文件 / 195 行 · 命中 0 处 · 豁免 2 处
```

## 已知限制

1. **自动备份 / 导出 / 中继状态读取这三处是坏的**：`server/store.js` 用了 `P.groupDir`，
   但 `config.paths` 里只有 `inbox`、`metaFile` 这些派生路径，**没有 `groupDir` 字段**
   （它在 `config.groupDir` 上）。结果：启动时的自动备份直接报
   `The "path" argument must be of type string. Received undefined` 并静默返回 null；
   备份列表恒为空；导出共享资料区会失败；`/api/status` 里的中继状态永远读不到。
   一行修复即可：`config.paths` 补上 `groupDir`，或 store.js 改用 `config.groupDir`。
2. **只监听 127.0.0.1**，没有账号体系；所有客户端共用同一个静态密钥，不适合暴露到公网。
3. **没有分页**：`GET /api/messages` 一次返回整箱消息，消息多了会变慢。
4. **消息协议靠 markdown 标题行解析**：正文里形如 `## #12 | … | a → b` 的行会被当成新消息头；
   服务端写入时会自动给 markdown 标题加 `> ` 前缀（`sanitizeBody`），但手写 inbox 时要自己注意。
5. **CRLF 不归一**：正文里的 `\r\n` 会原样保留（姊妹仓 `markdown-inbox-protocol` 已修），
   Windows 下手写 inbox 需注意。测试套件里对这一条有专门的回归用例。
6. **编辑 / 撤回有时间窗**：默认 30 分钟，`EDIT_WINDOW_MIN` 可调。
7. **`/plugin/*` 依赖本机环境**：网页读取、截图、PDF 都要本机 Edge 的 CDP 调试口，公网机器上用不了；
   而且这 15 条路由全部要密钥。
8. **没有 CI、没有测试框架**：测试只有一个零依赖脚本 `node test/run-tests.mjs`。
9. **前端只有一个页面**（`src/pages/Chat.tsx` + 12 个 `src/pages/chat/` 子组件），没有多视图路由。
10. **服务端会往群目录写状态文件**（`.chat-meta.json`、`.chat-settings.json` 等），已在 `.gitignore` 里排除。
11. **生产模式下会自动弹浏览器**：仓库里有 `dist/` 且没有设 `PORT` 时，服务端会调 `cmd /c start`
    打开默认浏览器。不想要这个行为就设 `PORT`（或先删掉 `dist/`）。

## 脱敏声明

- 仓库内**没有**任何真实群消息、真实名册、真实密钥或本机绝对路径；`demo/` 是合成数据。
- 发布前必须跑 `node scripts/check-sanitization.mjs`：它扫描禁用词（内部人名 / 成员路由键 / 内部专名 / 本机路径 / 密钥形态）、
  Windows 绝对路径、疑似密钥串，**有命中就以非零退出码结束**，逐行输出 `文件:行号:命中的词`。
- 豁免写在 `scripts/sanitization-allowlist.json`，**每条都必须写明理由**；
  缺理由时脚本直接以退出码 2 失败，不允许静默放过。
- `node scripts/check-sanitization.mjs --json` 输出机器可读结果，便于接 CI。

## License

待定。姊妹仓 [kimfirefly/markdown-inbox-protocol](https://github.com/kimfirefly/markdown-inbox-protocol) 用 MIT；
本仓发布前需由仓库所有者确认许可证并补上 `LICENSE` 文件。
