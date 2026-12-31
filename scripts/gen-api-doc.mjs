#!/usr/bin/env node
/**
 * gen-api-doc.mjs — 从服务端源码生成 docs/api.md（零依赖）
 *
 *   node scripts/gen-api-doc.mjs            # 写入 docs/api.md
 *   node scripts/gen-api-doc.mjs --check    # 只比对，不写；不一致则退出码 1
 *
 * 路由表来自 scripts/extract-routes.mjs（直接读服务端源码），
 * 每条路由的入参/出参说明来自 scripts/api-notes.json（人工维护）。
 * 源码里没有的路由不会出现在文档里；文档里的路由必须真实存在。
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { extractRoutes, REPO_ROOT } from "./extract-routes.mjs";

const SCRIPT_DIR = resolve(fileURLToPath(import.meta.url), "..");
const NOTES_FILE = join(SCRIPT_DIR, "api-notes.json");
const OUT_FILE = join(REPO_ROOT, "docs", "api.md");

function loadNotes() {
  const data = JSON.parse(readFileSync(NOTES_FILE, "utf8"));
  return data.routes || {};
}

function buildDoc() {
  const routes = extractRoutes();
  const notes = loadNotes();
  const byPath = new Map();
  for (const r of routes) {
    if (!byPath.has(r.path)) byPath.set(r.path, []);
    byPath.get(r.path).push(r);
  }
  for (const list of byPath.values()) list.sort((a, b) => a.method.localeCompare(b.method));

  const apiRoutes = routes.filter((r) => r.path.startsWith("/api/"));
  const pluginRoutes = routes.filter((r) => r.path.startsWith("/plugin/"));
  const fileRoutes = routes.filter((r) => r.path.startsWith("/files/"));
  const apiPaths = new Set(apiRoutes.map((r) => r.path)).size;
  const pluginPaths = new Set(pluginRoutes.map((r) => r.path)).size;

  const missingNotes = [];
  const out = [];
  const push = (s = "") => out.push(s);

  push(`# API 参考`);
  push();
  push(`> **本文由 \`scripts/gen-api-doc.mjs\` 从服务端源码生成，请不要手改。**`);
  push(`> 改完服务端路由后重新生成：\`node scripts/gen-api-doc.mjs\``);
  push(`> 一致性由测试保证：\`node test/run-tests.mjs\` 里的「文档与代码不许漂移」一条。`);
  push();
  push(`统计口径（本次生成时从源码实测）：`);
  push();
  push(`| 口径 | 数量 |`);
  push(`| --- | --- |`);
  push(`| \`/api/*\` 路径数 | ${apiPaths} |`);
  push(`| \`/api/*\` 方法+路径组合数 | ${apiRoutes.length} |`);
  push(`| \`/plugin/*\` 路径数 | ${pluginPaths} |`);
  push(`| \`/plugin/*\` 方法+路径组合数 | ${pluginRoutes.length} |`);
  push(`| 文件下载路由 | ${fileRoutes.length} |`);
  push(`| 合计（方法+路径） | ${routes.length} |`);
  push();
  push(`---`);
  push();
  push(`## 0. 消息协议`);
  push();
  push(`服务端把一个目录当作一个「群组」。目录里至少要有 \`inbox.md\`（消息）和 \`members.json\`（名册，可选）。`);
  push();
  push(`\`inbox.md\` 的消息格式——每条消息以一个标题行开头，正文在下一行：`);
  push();
  push(`\`\`\``);
  push(`## #编号 | 时间 | 发送者 → 接收者`);
  push(`正文……`);
  push(`\`\`\``);
  push();
  push(`解析规则（与服务端实现一致）：编号是整数；时间字段与发送者之间用 \` | \` 分隔；发送者与接收者之间用 \`→\`（U+2192）；消息体一直取到下一条 \`## #\` 之前。编号连续性不校验，但新消息的编号取当前最大值 +1。`);
  push();
  push(`\`members.json\` 的结构：`);
  push();
  push(`\`\`\`json`);
  push(`{`);
  push(`  "members": [`);
  push(`    { "key": "alice", "name": "Alice", "role": "Team lead", "emoji": "🧭", "color": "#f59e0b" }`);
  push(`  ]`);
  push(`}`);
  push(`\`\`\``);
  push();
  push(`服务端读不到 \`members.json\` 时会退回内置名册。**写操作只接受名册里非中继成员的 \`name\`。**`);
  push();
  push(`---`);
  push();
  push(`## 1. 鉴权与来源`);
  push();
  push(`服务只监听 \`127.0.0.1\`，默认端口 \`8791\`（用环境变量 \`PORT\` 改）。三层规则：`);
  push();
  push(`1. **跨源拒绝**：请求带 \`Origin\` 且不在 \`http://127.0.0.1:<port>\` / \`http://localhost:<port>\` 白名单里，或带 \`sec-fetch-site: cross-site\` → 403。`);
  push(`2. **写操作要密钥**：\`/plugin/*\` 与所有非 GET 的 \`/api/*\` 必须带密钥。密钥从 \`GROUP_CHAT_API_KEY\` 环境变量读，或从 \`GROUP_CHAT_KEY_FILE\` 指定的文件读（**没有默认路径**，这个变量不设就不读文件）。三种传法任选：请求头 \`X-Group-Chat-Key: <key>\`、\`Authorization: Bearer <key>\`、查询参数 \`?key=<key>\`。`);
  push(`3. **没配密钥 = 拒绝**：读不到密钥时返回 503（fail-closed）；确实想裸跑可以显式设 \`GROUP_CHAT_ALLOW_NO_AUTH=1\`，此时密钥检查被跳过。`);
  push();
  push(`GET 的 \`/api/*\` 保持开放，靠第 1 条兜底。`);
  push();
  push(`---`);
  push();
  push(`## 2. 路由总表`);
  push();
  push(`| 方法 | 路径 | 说明 | 源码位置 |`);
  push(`| --- | --- | --- | --- |`);
  for (const r of routes) {
    const note = notes[r.path];
    push(`| \`${r.method}\` | \`${r.path}\` | ${note ? note.summary : "（待补说明）"} | \`${r.file}:${r.line}\` |`);
  }
  push();
  push(`---`);
  push();
  push(`## 3. 逐条说明`);
  push();
  for (const r of routes) {
    const note = notes[r.path];
    push(`### \`${r.method} ${r.path}\``);
    push();
    if (!note) {
      missingNotes.push(`${r.method} ${r.path}`);
      push(`**说明**：⚠ 尚未补充（源码位置 \`${r.file}:${r.line}\`）`);
      push();
      push(`**入参**：—`);
      push();
      push(`**出参**：—`);
      push();
      continue;
    }
    push(`**说明**：${note.summary}`);
    push();
    push(`**源码位置**：\`${r.file}:${r.line}\``);
    push();
    const m = note.methods[r.method];
    push(`**入参**：${m ? m.params : "（无）"}`);
    push();
    push(`**出参**：`);
    push();
    push(`\`\`\``);
    push(m ? m.returns : "（待补说明）");
    push(`\`\`\``);
    push();
  }
  push(`---`);
  push();
  push(`## 4. 错误返回`);
  push();
  push(`所有接口失败时返回 \`{ ok: false, error: string }\`，HTTP 状态码见下：`);
  push();
  push(`| 状态码 | 含义 |`);
  push(`| --- | --- |`);
  push(`| 400 | 参数不合法（空消息、文件名不合法、表情超长等） |`);
  push(`| 401 | 缺少或错误的接口密钥 |`);
  push(`| 403 | 跨源 / 越权 / 超出编辑窗口 |`);
  push(`| 404 | 消息、便签或成员不存在 |`);
  push(`| 409 | 中继或巡群执行失败 |`);
  push(`| 500 | 服务端写盘或上游失败 |`);
  push(`| 503 | 密钥不可用且未显式放行（fail-closed） |`);
  push();
  return { text: out.join("\n"), missingNotes, routes };
}

const check = process.argv.includes("--check");
const { text, missingNotes, routes } = buildDoc();

if (check) {
  const current = existsSync(OUT_FILE) ? readFileSync(OUT_FILE, "utf8") : null;
  if (current !== text) {
    process.stderr.write("docs/api.md 与当前服务端源码不一致，请重跑：node scripts/gen-api-doc.mjs\n");
    if (missingNotes.length) {
      process.stderr.write(`另有 ${missingNotes.length} 条路由缺说明：${missingNotes.join(", ")}\n`);
    }
    process.exit(1);
  }
  process.stdout.write(`docs/api.md 与源码一致（${routes.length} 条路由）\n`);
} else {
  mkdirSync(join(REPO_ROOT, "docs"), { recursive: true });
  writeFileSync(OUT_FILE, text, "utf8");
  process.stdout.write(`已生成 docs/api.md（${routes.length} 条路由）`);
  if (missingNotes.length) {
    process.stdout.write(`\n注意：${missingNotes.length} 条路由缺说明 → ${missingNotes.join(", ")}\n`);
  }
}
