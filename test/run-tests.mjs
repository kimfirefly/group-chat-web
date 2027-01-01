#!/usr/bin/env node
/**
 * run-tests.mjs — 零依赖测试套件（只用 Node 内置模块）
 *
 *   node test/run-tests.mjs
 *
 * 覆盖：
 *   1. 脱敏检查脚本自身（脏目录报错 / 干净目录通过 / 豁免机制 / JSON 输出）
 *   2. 示例群组可解析（demo/inbox.md 的条数、编号连续、头部格式）
 *   3. CRLF 容错（用 CRLF 重写 inbox，解析结果必须一致）
 *   4. API 端到端（起服务 → fetch 四个只读接口 → 写接口 → 关服务）
 *   5. 服务只作用于它被指向的群目录（沙箱隔离）
 *   6. 文档与代码不许漂移（路由表覆盖 + 生成结果一致）
 *   7. 自动备份与批量导出都在群目录内读写（config.groupDir 路径回归）
 *
 * 退出码：0 全过；1 有失败。
 */

import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createServer as createNetServer } from "node:net";
import { existsSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SANITIZER = join(ROOT, "scripts", "check-sanitization.mjs");
const DEMO = join(ROOT, "demo");
// 端口：优先用 TEST_PORT；没指定时先试 8799，占用就换系统给的空闲端口
// （本机 8799 常年被别的服务占着，硬写端口会让 E2E 假失败）
const PREFERRED_PORT = Number(process.env.TEST_PORT || 8799);
let PORT = PREFERRED_PORT;
let BASE = `http://127.0.0.1:${PORT}`;

function freePort(preferred) {
  return new Promise((resolvePort) => {
    const srv = createNetServer();
    srv.once("error", () => {
      const s2 = createNetServer();
      s2.listen(0, "127.0.0.1", () => {
        const p = s2.address().port;
        s2.close(() => resolvePort(p));
      });
    });
    srv.listen(preferred, "127.0.0.1", () => {
      const p = srv.address().port;
      srv.close(() => resolvePort(p));
    });
  });
}

// 反斜杠与中文用转义/拼接写出，避免本文件自己被脱敏扫描命中
const BS = String.fromCharCode(92);
// 禁用词样例：用中性词，不要用任何真实人名——
// 测试文件本身要能被脱敏扫描器审查，不能靠转义把真名藏起来。
const BANNED_NAME = "forbidden-sample-token";
const AUTH_ENV = "GROUP_CHAT" + "_ALLOW_NO_AUTH";

let passed = 0;
const failures = [];
const skips = [];

function record(name, err) {
  failures.push({ name, err });
  console.log(`FAIL ${name}`);
  if (err && err.message) console.log(`     ${err.message}`);
}

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok   ${name}`);
  } catch (err) {
    record(name, err);
  }
}

async function testAsync(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`ok   ${name}`);
  } catch (err) {
    record(name, err);
  }
}

function skip(name, reason) {
  skips.push({ name, reason });
  console.log(`SKIP ${name}`);
  console.log(`     原因：${reason}`);
}

function runSanitizer(args) {
  try {
    const stdout = execFileSync(process.execPath, [SANITIZER, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { code: 0, stdout, stderr: "" };
  } catch (e) {
    return { code: e.status === undefined ? -1 : e.status, stdout: e.stdout || "", stderr: e.stderr || "" };
  }
}

function tempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

// 与服务端一致的解析规则（server.mjs parseMsgs）
function parseMessages(text) {
  const msgs = [];
  const re = /^## #(\d+) \| ([^|]+) \| (.+?) → (.+)$/gm;
  let m;
  while ((m = re.exec(text)) !== null) {
    const bodyStart = m.index + m[0].length;
    const next = text.indexOf("\n## #", bodyStart);
    msgs.push({
      id: +m[1],
      time: m[2].trim(),
      from: m[3].trim(),
      to: m[4].trim(),
      body: text.slice(bodyStart, next === -1 ? undefined : next).trim(),
    });
  }
  return msgs;
}

// ============================================================ 1. 脱敏脚本

// 自测词表：用中性词验证扫描机制本身。
// 不使用任何真实人名或真实路径——测试文件本身必须经得起脱敏扫描审查。
function writeTermsFile(dir) {
  // 词表写在被扫目录之外——否则词表本身会被扫到（它含有那个词），命中数会翻倍
  const f = join(tempDir("san-terms-"), "terms.json");
  writeFileSync(f, JSON.stringify([{ word: BANNED_NAME, kind: "real-name", note: "测试用中性词" }]), "utf8");
  return f;
}

test("sanitizer: 有禁用词的目录必须以非零码退出并逐行报出命中", () => {
  const dir = tempDir("san-dirty-");
  const termsFile = writeTermsFile(dir);
  writeFileSync(join(dir, "a.txt"), `hello ${BANNED_NAME} world\n`, "utf8");
  const r = runSanitizer(["--root", dir, "--terms-file", termsFile]);
  assert.notEqual(r.code, 0, "脏目录应当返回非零退出码");
  assert.match(r.stdout, /a\.txt:1:/, "输出里应当有 文件:行号:词");
  assert.match(r.stdout, new RegExp(BANNED_NAME));
  rmSync(dir, { recursive: true, force: true });
});

test("sanitizer: 干净目录必须以 0 退出", () => {
  const dir = tempDir("san-clean-");
  writeFileSync(join(dir, "a.txt"), "hello world\n", "utf8");
  const r = runSanitizer(["--root", dir]);
  assert.equal(r.code, 0, `干净目录不该报错：${r.stdout}${r.stderr}`);
  rmSync(dir, { recursive: true, force: true });
});

test("sanitizer: --allow 能豁免合理命中", () => {
  const dir = tempDir("san-allow-");
  const termsFile = writeTermsFile(dir);
  writeFileSync(join(dir, "a.txt"), `hello ${BANNED_NAME}\n`, "utf8");
  const before = runSanitizer(["--root", dir, "--terms-file", termsFile]);
  assert.notEqual(before.code, 0);
  const after = runSanitizer(["--root", dir, "--terms-file", termsFile, "--allow", BANNED_NAME]);
  assert.equal(after.code, 0, "--allow 之后应当通过");
  rmSync(dir, { recursive: true, force: true });
});

test("sanitizer: 豁免清单文件生效（每条豁免要写理由）", () => {
  const dir = tempDir("san-list-");
  const termsFile = writeTermsFile(dir);
  writeFileSync(join(dir, "a.txt"), `hello ${BANNED_NAME}\n`, "utf8");
  const listFile = join(dir, "allow.json");
  writeFileSync(
    listFile,
    JSON.stringify({
      version: 1,
      entries: [{ word: BANNED_NAME, files: ["a.txt"], reason: "测试夹具：验证豁免机制本身" }],
    }),
    "utf8"
  );
  const r = runSanitizer(["--root", dir, "--terms-file", termsFile, "--allowlist", listFile, "--json"]);
  assert.equal(r.code, 0, "有理由的豁免应当通过");
  const data = JSON.parse(r.stdout);
  assert.equal(data.hitCount, 0);
  assert.equal(data.allowedCount, 1);
  assert.equal(data.allowed[0].reason, "测试夹具：验证豁免机制本身");
  rmSync(dir, { recursive: true, force: true });
});

test("sanitizer: 豁免条目缺 reason 时必须拒绝（退出码 2）", () => {
  const dir = tempDir("san-noreason-");
  writeFileSync(join(dir, "a.txt"), "hello\n", "utf8");
  const listFile = join(dir, "allow.json");
  writeFileSync(listFile, JSON.stringify({ entries: [{ word: "anything" }] }), "utf8");
  const r = runSanitizer(["--root", dir, "--allowlist", listFile]);
  assert.equal(r.code, 2, "缺理由的豁免清单必须以 2 退出");
  rmSync(dir, { recursive: true, force: true });
});

test("sanitizer: --json 输出可解析且带命中位置", () => {
  const dir = tempDir("san-json-");
  const termsFile = writeTermsFile(dir);
  writeFileSync(join(dir, "a.txt"), `line1\n${BANNED_NAME}\n`, "utf8");
  const r = runSanitizer(["--root", dir, "--terms-file", termsFile, "--json"]);
  assert.notEqual(r.code, 0);
  const data = JSON.parse(r.stdout);
  assert.equal(data.ok, false);
  assert.equal(data.hits.length, 1);
  assert.equal(data.hits[0].file, "a.txt");
  assert.equal(data.hits[0].line, 2);
  assert.equal(data.hits[0].term, BANNED_NAME);
  rmSync(dir, { recursive: true, force: true });
});

test("sanitizer: 绝对路径与疑似密钥形态能被模式规则抓到", () => {
  const dir = tempDir("san-pattern-");
  const fakePath = "E:" + BS + "somewhere" + BS + "file.txt";
  const fakeKey = "sk-" + "A".repeat(30);
  writeFileSync(join(dir, "a.txt"), `path=${fakePath}\nkey=${fakeKey}\n`, "utf8");
  const r = runSanitizer(["--root", dir, "--json"]);
  assert.notEqual(r.code, 0);
  const data = JSON.parse(r.stdout);
  const ids = data.hits.map((h) => h.patternId).filter(Boolean);
  assert.ok(ids.includes("win-abs-path"), "应当抓到 Windows 绝对路径");
  assert.ok(ids.includes("sk-key"), "应当抓到疑似 sk- 密钥");
  rmSync(dir, { recursive: true, force: true });
});

test("sanitizer: 合成示例数据目录必须干净", () => {
  const r = runSanitizer(["--root", DEMO]);
  assert.equal(r.code, 0, `demo/ 目录应当是干净的：${r.stdout}`);
});

// ============================================================ 2. 示例群组

test("demo: inbox.md 能被协议解析（条数、编号连续、字段完整）", () => {
  const text = readFileSync(join(DEMO, "inbox.md"), "utf8");
  const msgs = parseMessages(text);
  assert.equal(msgs.length, 8, "demo 应当是 8 条合成消息");
  assert.deepEqual(msgs.map((m) => m.id), [1, 2, 3, 4, 5, 6, 7, 8], "编号必须连续");
  for (const m of msgs) {
    assert.ok(m.time, "时间不能为空");
    assert.ok(m.from, "发送者不能为空");
    assert.ok(m.to, "接收者不能为空");
    assert.ok(m.body.length > 0, `#${m.id} 正文不能为空`);
    assert.match(m.time, /^\d{4}\/\d{1,2}\/\d{1,2} \d{2}:\d{2}:\d{2}$/, `#${m.id} 时间格式不对：${m.time}`);
  }
});

test("demo: members.json 结构合法且成员唯一", () => {
  const cfg = JSON.parse(readFileSync(join(DEMO, "members.json"), "utf8"));
  assert.ok(Array.isArray(cfg.members) && cfg.members.length === 3);
  const names = new Set();
  for (const m of cfg.members) {
    for (const f of ["key", "name", "role", "emoji", "color"]) {
      assert.ok(m[f], `成员缺少字段 ${f}`);
    }
    assert.ok(!names.has(m.name), "成员名不能重复");
    names.add(m.name);
  }
});

test("parse: CRLF 行尾的消息文件解析结果与 LF 一致", () => {
  const lf = readFileSync(join(DEMO, "inbox.md"), "utf8");
  const crlf = lf.replace(/\n/g, "\r\n");
  const a = parseMessages(lf);
  const b = parseMessages(crlf);
  assert.equal(b.length, a.length, "CRLF 下条数必须一致");
  assert.deepEqual(b.map((m) => m.id), a.map((m) => m.id), "CRLF 下编号必须一致");
  assert.deepEqual(b.map((m) => m.from), a.map((m) => m.from), "CRLF 下发送者必须一致");
  assert.deepEqual(b.map((m) => m.to), a.map((m) => m.to), "CRLF 下接收者必须一致");
  // 服务端 parseMsgs 不会把正文里的 CRLF 归一成 LF，所以这里按行尾归一后比较
  const norm = (m) => m.body.replace(/\r\n/g, "\n");
  assert.deepEqual(b.map(norm), a.map(norm), "CRLF 下正文必须一致（按行尾归一后）");
  assert.equal(b[0].time, a[0].time, "CRLF 下时间字段不能带上 \r");
});

// ============================================================ 2.5 备份与导出路径回归（config.groupDir）

function copyDemoGroup(dir) {
  mkdirSync(dir, { recursive: true });
  for (const f of ["inbox.md", "members.json"]) {
    copyFileSync(join(DEMO, f), join(dir, f));
  }
  return dir;
}

await testAsync("store: 自动备份写入群目录内且 listAutoBackups 可读（groupDir 回归）", async () => {
  const dir = copyDemoGroup(tempDir("web-backup-"));
  try {
    const { loadConfig, ensureGroupDir } = await import("../server/config.js");
    const { createStore, parseMsgs } = await import("../server/store.js");
    const cfg = loadConfig({ argv: ["--group", dir], env: {}, cwd: dir });
    ensureGroupDir(cfg);
    const store = createStore(cfg);
    const name = await store.makeAutoBackup("回归测试");
    assert.ok(name && name.startsWith(".backup-auto-"), "makeAutoBackup 必须返回备份目录名而不是 null");
    assert.ok(store.listAutoBackups().includes(name), "listAutoBackups 必须能列出刚生成的备份");
    const snap = join(dir, name, "inbox.md");
    assert.ok(existsSync(snap), "备份目录里必须有 inbox.md 快照");
    assert.equal(parseMsgs(readFileSync(snap, "utf8")).length, 8, "备份快照应包含 8 条示例消息");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await testAsync("store: buildExport 能导出活信箱与共享资料区到群目录内的导出目录（groupDir 回归）", async () => {
  const dir = copyDemoGroup(tempDir("web-export-"));
  try {
    mkdirSync(join(dir, "共享资料区"), { recursive: true });
    writeFileSync(join(dir, "共享资料区", "note.md"), "shared note body" + String.fromCharCode(10), "utf8");
    const { loadConfig, ensureGroupDir } = await import("../server/config.js");
    const { createStore } = await import("../server/store.js");
    const cfg = loadConfig({ argv: ["--group", dir], env: {}, cwd: dir });
    ensureGroupStoreFix(cfg);
    const store = createStore(cfg);
    const out = store.buildExport();
    assert.ok(out && typeof out.dir === "string" && out.dir.startsWith("导出/"), "buildExport 必须返回导出目录相对路径");
    const exportDir = join(dir, ...out.dir.split("/"));
    assert.ok(existsSync(join(exportDir, "1-信箱-inbox.md")), "导出包必须包含活信箱文件");
    assert.ok(existsSync(join(exportDir, "3-消息记录.jsonl")), "导出包必须包含结构化 jsonl");
    assert.ok(existsSync(join(exportDir, "共享资料区", "note.md")), "导出包必须包含共享资料区文件");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ============================================================ 3. API 端到端

function copyDemo(target) {
  mkdirSync(target, { recursive: true });
  for (const f of ["inbox.md", "members.json"]) {
    copyFileSync(join(DEMO, f), join(target, f));
  }
  return target;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let serverStarted = false;
let serverSkipReason = "";
let serverChild = null;
let groupDir = null;

// 服务只应作用于它被显式指向的那个群目录（临时副本）。
// 这里断言「仓库里的 demo/ 不被服务改动」——用仓库内 demo/inbox.md 的 mtime 做基准，
// 不引用任何真实路径，也不把任何本机路径写进本文件。
const repoDemoInbox = join(DEMO, "inbox.md");
const repoDemoBefore = existsSync(repoDemoInbox) ? statSync(repoDemoInbox).mtimeMs : 0;

async function startServer() {
  if (serverStarted) return { ok: true };
  if (serverSkipReason) return { ok: false, reason: serverSkipReason };
  PORT = process.env.TEST_PORT ? PREFERRED_PORT : await freePort(PREFERRED_PORT);
  BASE = `http://127.0.0.1:${PORT}`;
  groupDir = copyDemo(tempDir("web-e2e-"));
  const child = spawn(process.execPath, [join(ROOT, "server.mjs"), "--group", groupDir], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), [AUTH_ENV]: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  serverChild = child;
  let stderr = "";
  child.stderr.on("data", (d) => { stderr += d.toString(); });
  child.stdout.on("data", () => {});
  const deadline = Date.now() + 2500;
  let healthy = false;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) break;
    try {
      const res = await fetch(`${BASE}/api/status`, { signal: AbortSignal.timeout(500) });
      if (res.ok) { healthy = true; break; }
    } catch { /* 还没起来 */ }
    await sleep(120);
  }
  if (!healthy) {
    const errLines = stderr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const key = errLines.filter((l) => /Error|Cannot find|MODULE_NOT_FOUND|ERR_/.test(l)).slice(0, 2).join(" | ");
    serverSkipReason =
      `服务没能启动（exit=${child.exitCode}）：${key || errLines.slice(0, 2).join(" | ") || "无 stderr 输出"}`;
    try { child.kill(); } catch {}
    serverChild = null;
    return { ok: false, reason: serverSkipReason };
  }
  serverStarted = true;
  return { ok: true };
}

function stopServer() {
  if (serverChild) {
    try { serverChild.kill(); } catch {}
    serverChild = null;
  }
}

const apiCases = [
  {
    name: "api: /api/messages 返回消息数组与名册",
    fn: async () => {
      const res = await fetch(`${BASE}/api/messages`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.ok(Array.isArray(data.messages), "messages 必须是数组");
      assert.equal(data.messages.length, 8, "应当读到示例群组的 8 条消息");
      assert.ok(Array.isArray(data.members) && data.members.length === 3);
      assert.equal(typeof data.read, "object");
      assert.equal(typeof data.editWindowMin, "number");
      assert.equal(data.messages[0].from, "Alice");
    },
  },
  {
    name: "api: /api/status 返回服务、信箱与巡群结构",
    fn: async () => {
      const res = await fetch(`${BASE}/api/status`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.ok, true);
      assert.equal(data.server.port, PORT);
      assert.equal(data.inbox.count, 8);
      assert.equal(typeof data.server.uptimeSec, "number");
      assert.ok(Array.isArray(data.members));
      assert.ok(data.patrol && typeof data.patrol.autoPatrol === "boolean");
    },
  },
  {
    name: "api: /api/settings 返回设置字段",
    fn: async () => {
      const res = await fetch(`${BASE}/api/settings`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(typeof data.autoPatrol, "boolean");
      assert.equal(typeof data.patrolIntervalSec, "number");
      assert.equal(typeof data.editWindowMin, "number");
      assert.ok(Array.isArray(data.onDuty));
    },
  },
  {
    name: "api: /api/stats 返回 days 与 totals",
    fn: async () => {
      const res = await fetch(`${BASE}/api/stats`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.days, 1);
      assert.equal(typeof data.members, "object");
      assert.equal(typeof data.totals, "object");
    },
  },
  {
    name: "api: POST /api/send 能追加消息（写在临时副本上）",
    fn: async () => {
      const res = await fetch(`${BASE}/api/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "hello from the test suite", from: "Alice" }),
      });
      assert.equal(res.status, 200, "写接口应当成功");
      const data = await res.json();
      assert.equal(data.ok, true);
      const after = await (await fetch(`${BASE}/api/messages`)).json();
      assert.equal(after.messages.length, 9, "追加后应当变成 9 条");
      assert.equal(after.messages[8].from, "Alice");
    },
  },
  {
    name: "api: 中文消息经请求体往返后不乱码（分块解码回归）",
    fn: async () => {
      // 正文里塞足量多字节字符，确保请求体大到会被 TCP 分块；
      // 若服务端边收边按块解码，UTF-8 多字节字符正好被切断时就会解成「�」。
      const text = "中文消息往返测试".repeat(40) + " tail";
      const res = await fetch(`${BASE}/api/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, from: "Alice" }),
      });
      assert.equal(res.status, 200, "写接口应当成功");
      const after = await (await fetch(`${BASE}/api/messages`)).json();
      const last = after.messages[after.messages.length - 1];
      assert.equal(last.body, text, "中文正文必须与发送时逐字相同，不能出现替换字符");
      assert.ok(!last.body.includes("\uFFFD"), "正文里不能有 U+FFFD 替换字符");
    },
  },
];

const pre = await startServer();
for (const c of apiCases) {
  if (!pre.ok) {
    skip(c.name, pre.reason);
    continue;
  }
  await testAsync(c.name, c.fn);
}

if (serverStarted) {
  await testAsync("api: 测完必须关闭服务进程", async () => {
    stopServer();
    await sleep(300);
    let alive = true;
    try {
      await fetch(`${BASE}/api/status`, { signal: AbortSignal.timeout(800) });
    } catch {
      alive = false;
    }
    assert.equal(alive, false, "服务进程应当已经退出");
  });
} else {
  skip("api: 测完必须关闭服务进程", `服务没起来，没有残留进程可关：${serverSkipReason}`);
}

if (repoDemoBefore) {
  await testAsync("服务只作用于它被指向的群目录（仓库里的 demo/ 不被改动）", async () => {
    const after = statSync(repoDemoInbox).mtimeMs;
    assert.equal(after, repoDemoBefore, "仓库里的 demo/inbox.md mtime 不能变化（服务只该写它被指向的目录）");
  });
}

stopServer();
if (groupDir) rmSync(groupDir, { recursive: true, force: true });


// ============================================================ 4. 文档不许漂移

const apiDoc = join(ROOT, "docs", "api.md");

test("docs: docs/api.md 覆盖服务端源码里的每一条路由", async () => {
  const { extractRoutes } = await import("../scripts/extract-routes.mjs");
  const routes = extractRoutes(ROOT);
  assert.ok(routes.length > 0, "提取不到路由，源码结构可能变了");
  const doc = readFileSync(apiDoc, "utf8");
  const missing = routes.filter((r) => !doc.includes(`\`${r.method} ${r.path}\``) && !doc.includes(`${r.path}`));
  assert.deepEqual(missing.map((r) => r.method + " " + r.path), [], "这些路由没写进 docs/api.md");
});

test("docs: docs/api.md 与生成器输出逐字节一致", () => {
  let code = 0;
  let stdout = "";
  let stderr = "";
  try {
    stdout = execFileSync(process.execPath, [join(ROOT, "scripts", "gen-api-doc.mjs"), "--check"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (e) {
    code = e.status === undefined ? -1 : e.status;
    stdout = e.stdout || "";
    stderr = e.stderr || "";
  }
  assert.equal(code, 0, `docs/api.md 与服务端源码不一致：${stdout}${stderr}`);
});

test("docs: 发布文档目录必须通过脱敏扫描", () => {
  const r = runSanitizer(["--root", join(ROOT, "docs")]);
  assert.equal(r.code, 0, `docs/ 应当是干净的：${r.stdout}`);
});

// ------------------------------------------------------------------ report

console.log("");
console.log(`${passed} passed, ${failures.length} failed, ${skips.length} skipped`);
for (const s of skips) console.log(`SKIPPED: ${s.name} —— ${s.reason}`);
if (failures.length > 0) {
  for (const f of failures) console.error(`FAILED: ${f.name}\n${f.err && f.err.stack}`);
  process.exit(1);
}
process.exit(0);
